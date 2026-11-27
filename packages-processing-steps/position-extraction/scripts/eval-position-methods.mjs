import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { z } from 'zod';
import { extractPositionDescriptions, PROMPT_VERSION } from '../dist/index.js';
import { evalCaseSchema, scoreExtraction } from '../dist/evaluation.js';
import { CostLedger, formatCostLedgerMarkdown } from '@forge/evaluation';

const repoRoot = resolve(new URL('../../../', import.meta.url).pathname);
const outDir = resolve(process.env.POSITION_COMPARE_OUTPUT ?? resolve(repoRoot, 'outputs/position-extraction/comparison'));
await mkdir(outDir, { recursive: true });

async function readJsonIfExists(filePath) {
  if (!existsSync(filePath)) return null;
  return JSON.parse(await readFile(filePath, 'utf8'));
}

async function readJsonlIfExists(filePath) {
  if (!existsSync(filePath)) return null;
  const raw = await readFile(filePath, 'utf8');
  return raw
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

function procurementToExtractionDoc(procurement) {
  const blocks = [{ sourceId: procurement.url || procurement.id, blockId: 'title', text: procurement.title || 'Без названия' }];
  for (const [index, item] of (procurement.items ?? []).entries()) {
    blocks.push({
      sourceId: procurement.url || procurement.id,
      blockId: `item-${index + 1}`,
      text: `${item.name ?? 'Неизвестно'} | кол-во: ${item.quantity ?? 'н/д'} | ед: ${item.unit ?? 'н/д'}`,
    });
  }
  for (const feature of procurement.features ?? []) {
    if (feature.featureId === 'items.source-context' && typeof feature.value === 'string' && feature.value.trim()) {
      blocks.push({ sourceId: procurement.url || procurement.id, blockId: 'source-context', text: feature.value });
    }
  }
  return {
    id: procurement.id,
    revision: createHash('sha256').update(JSON.stringify(blocks)).digest('hex'),
    blocks,
    sourceCoverage: {
      status: 'partial',
      reasons: ['Saved observation snapshot; attachments not independently verified.'],
    },
  };
}

function deterministicFixtureBaseline(evalCase) {
  const positionBlocks = [];
  for (const block of evalCase.input.blocks) {
    const match = block.text.match(/Позиция\s+(\d+)\s*:\s*(.+)/i);
    if (match) {
      positionBlocks.push({
        id: `det-${match[1]}`,
        name: match[2].trim(),
        blocks: [block],
        description: block.text,
      });
    }
  }
  return {
    documentId: evalCase.input.id,
    revision: evalCase.input.revision,
    attribution: 'model-proposed',
    sourceCoverage: evalCase.input.sourceCoverage,
    positions: positionBlocks,
    sharedBlocks: [],
    unresolvedBlocks: [],
    unassignedBlocks: evalCase.input.blocks.filter((b) => !positionBlocks.some((p) => p.blocks.includes(b))),
  };
}

// 1. Load cases: prefer real-annotated-evals if present, else custdev-source-v2 + fixtures/cases.json
const realInputsPath = resolve(repoRoot, 'packages-datasets/real-annotated-evals/inputs.jsonl');
const realGoldPath = resolve(repoRoot, 'packages-datasets/real-annotated-evals/gold.jsonl');
const hasRealAnnotated = existsSync(realInputsPath) && existsSync(realGoldPath);

const fixtureCases = z.array(evalCaseSchema).parse(
  JSON.parse(await readFile(new URL('../fixtures/cases.json', import.meta.url), 'utf8')),
);
const custdevDataset = await readJsonIfExists(resolve(repoRoot, 'outputs/custdev-source-v2/dataset.json'));
const realInputs = hasRealAnnotated ? await readJsonlIfExists(realInputsPath) : null;
const realGold = hasRealAnnotated ? await readJsonlIfExists(realGoldPath) : null;

const limit = process.env.POSITION_EVAL_LIMIT ? Number(process.env.POSITION_EVAL_LIMIT) : null;
const procurements = (custdevDataset?.procurements ?? []).slice(0, limit && limit > 0 ? limit : undefined);
const goldCases = fixtureCases.slice(0, limit && limit > 0 ? limit : undefined);

// 2. Method (a): Deterministic parser items[] from B2B-Center/Bidzaar observations + fixture regex baseline
const methodAProcurements = procurements.map((p) => ({
  id: p.id,
  sourceId: p.sourceId,
  itemCount: (p.items ?? []).length,
  names: (p.items ?? []).map((i) => i.name),
  nonEmptyNames: (p.items ?? []).filter((i) => i.name && i.name !== 'Неизвестно').length,
}));
const methodAFixtures = goldCases.map((c) => {
  const baseline = deterministicFixtureBaseline(c);
  const score = scoreExtraction(c, baseline);
  return { id: c.id, split: c.split, actualPositions: baseline.positions.length, score };
});

// 3. Method (b): extractPositionDescriptions via OpenRouter or local endpoint (if configured)
const openRouterKey = process.env.OPENROUTER_API_KEY?.trim();
const schematronEndpoint = process.env.SCHEMATRON_ENDPOINT?.trim();
const schematronApiKey = process.env.SCHEMATRON_API_KEY?.trim();
const liveConfigured = Boolean(openRouterKey || schematronEndpoint || schematronApiKey);

let methodB;
if (!liveConfigured) {
  methodB = {
    status: 'skipped',
    reason: 'Neither OPENROUTER_API_KEY, SCHEMATRON_API_KEY, nor SCHEMATRON_ENDPOINT is configured; skipped live model calls.',
    provider: null,
    endpoint: null,
    model: null,
    fixtureResults: [],
    procurementResults: [],
  };
} else {
  const useOpenRouter = process.env.POSITION_EVAL_PROVIDER === 'openrouter' || (!schematronEndpoint && Boolean(openRouterKey));
  const endpoint = schematronEndpoint ?? (useOpenRouter ? (process.env.OPENROUTER_ENDPOINT ?? 'https://openrouter.ai/api/v1') : 'http://127.0.0.1:1234/v1');
  const apiKey = schematronApiKey ?? (useOpenRouter ? openRouterKey : undefined);
  const model = process.env.SCHEMATRON_MODEL ?? process.env.OPENROUTER_MODEL ?? (useOpenRouter ? 'inference-net/schematron-v2-turbo' : 'schematron-8b');
  const liveLimit = Number(process.env.POSITION_EVAL_LIVE_LIMIT ?? (limit || 10));
  const usdToRub = Number(process.env.USD_TO_RUB ?? 100);
  const ledger = new CostLedger({ usdToRub });

  const fixtureResults = [];
  for (const testCase of goldCases.slice(0, liveLimit)) {
    const run = await extractPositionDescriptions(testCase.input, { endpoint, model, ...(apiKey ? { apiKey } : {}) });
    const usage = run.trace.response?.usage ?? null;
    ledger.record({
      model,
      operation: 'position-extraction-fixture',
      rawUsage: usage,
      elapsedMs: run.trace.elapsedMs,
      documentId: `fixture:${testCase.id}`,
    });
    const score = run.status === 'ok' ? scoreExtraction(testCase, run.extraction) : null;
    fixtureResults.push({
      id: testCase.id,
      status: run.status,
      error: run.status === 'error' ? run.error : null,
      elapsedMs: run.trace.elapsedMs,
      positionsCount: run.status === 'ok' ? run.extraction.positions.length : null,
      usage,
      score,
    });
  }

  const procurementResults = [];
  for (const p of procurements.slice(0, liveLimit)) {
    const doc = procurementToExtractionDoc(p);
    const run = await extractPositionDescriptions(doc, { endpoint, model, ...(apiKey ? { apiKey } : {}) });
    const usage = run.trace.response?.usage ?? null;
    ledger.record({
      model,
      operation: 'position-extraction-procurement',
      rawUsage: usage,
      elapsedMs: run.trace.elapsedMs,
      documentId: p.id,
    });
    procurementResults.push({
      id: p.id,
      status: run.status,
      error: run.status === 'error' ? run.error : null,
      elapsedMs: run.trace.elapsedMs,
      positionsCount: run.status === 'ok' ? run.extraction.positions.length : null,
      positionNames: run.status === 'ok' ? run.extraction.positions.map((pos) => pos.name) : [],
      usage,
    });
  }

  methodB = {
    status: 'ok',
    provider: useOpenRouter ? 'openrouter' : 'local',
    endpoint,
    model,
    profile: PROMPT_VERSION,
    costSummary: ledger.summarize(fixtureResults.length + procurementResults.length),
    fixtureResults,
    procurementResults,
  };
}

// 4. Method (c): Cached position-count / workflow positions from outputs/custdev-v1/ and outputs/arrival-evals-*-routing/findings.json
const countAblation = await readJsonIfExists(resolve(repoRoot, 'outputs/custdev-v1/count-ablation.json'));
const routingSources = [
  { name: 'qwen4-max-source-v2-routing', path: resolve(repoRoot, 'outputs/arrival-evals-qwen4-max-nothink-source-v2-routing/findings.json') },
  { name: 'qwen3.8-flash-source-v2-routing', path: resolve(repoRoot, 'outputs/arrival-evals-qwen3.8-flash-nothink-source-v2-routing/findings.json') },
  { name: 'qwen4-max-custdev-v1-routing', path: resolve(repoRoot, 'outputs/arrival-evals-qwen4-max-nothink-custdev-v1-routing/findings.json') },
  { name: 'qwen3.8-flash-custdev-v1-routing', path: resolve(repoRoot, 'outputs/arrival-evals-qwen3.8-flash-nothink-custdev-v1-routing/findings.json') },
];

const cachedWorkflowRuns = [];
for (const src of routingSources) {
  const rows = await readJsonIfExists(src.path);
  if (!Array.isArray(rows)) continue;
  const byId = new Map(rows.map((r) => [r.id, r]));
  const matched = procurements.map((p) => {
    const hit = byId.get(p.id);
    if (!hit) return null;
    const positions = hit.result?.positions ?? [];
    return {
      id: p.id,
      status: hit.status,
      deterministicItems: (p.items ?? []).length,
      workflowPositions: positions.length,
      routes: positions.map((pos) => pos.route ?? (pos.category ? 'capability-based' : pos.status ?? 'unknown')),
      ms: hit.ms ?? null,
    };
  }).filter(Boolean);

  const okRows = rows.filter((r) => r.status === 'ok');
  cachedWorkflowRuns.push({
    name: src.name,
    totalRecords: rows.length,
    okRecords: okRows.length,
    errorRecords: rows.length - okRows.length,
    matchedInDataset: matched.length,
    exactCountAgreementWithParser: matched.filter((m) => m.status === 'ok' && m.deterministicItems === m.workflowPositions).length,
    meanWorkflowPositions: okRows.length
      ? Number((okRows.reduce((s, r) => s + (r.result?.positions?.length ?? 0), 0) / okRows.length).toFixed(2))
      : 0,
    sampleComparisons: matched.slice(0, 15),
  });
}

// Per-procurement cross-method matrix for custdev-source-v2
const primaryRoutingRows = await readJsonIfExists(resolve(repoRoot, 'outputs/arrival-evals-qwen4-max-nothink-source-v2-routing/findings.json'));
const primaryById = new Map((Array.isArray(primaryRoutingRows) ? primaryRoutingRows : []).map((r) => [r.id, r]));
const liveById = new Map((methodB.procurementResults ?? []).map((r) => [r.id, r]));

const comparisonRows = procurements.map((p) => {
  const cached = primaryById.get(p.id);
  const live = liveById.get(p.id);
  return {
    id: p.id,
    sourceId: p.sourceId,
    title: p.title,
    methodA_itemsCount: (p.items ?? []).length,
    methodB_schematronCount: live?.positionsCount ?? null,
    methodB_status: live?.status ?? methodB.status,
    methodC_workflowCount: cached?.status === 'ok' ? (cached.result?.positions?.length ?? 0) : null,
    methodC_status: cached?.status ?? 'missing',
  };
});

const summary = {
  generatedAt: new Date().toISOString(),
  datasetSource: hasRealAnnotated ? 'real-annotated-evals' : 'custdev-source-v2 + fixtures/cases.json',
  counts: {
    procurements: procurements.length,
    fixtureCases: goldCases.length,
    realAnnotatedInputs: realInputs?.length ?? 0,
    realAnnotatedGold: realGold?.length ?? 0,
  },
  methodA_deterministic: {
    status: 'ok',
    procurementsWithItems: methodAProcurements.filter((r) => r.itemCount > 0).length,
    procurementsWithZeroItems: methodAProcurements.filter((r) => r.itemCount === 0).length,
    totalItemsExtracted: methodAProcurements.reduce((s, r) => s + r.itemCount, 0),
    fixturesPassed: methodAFixtures.filter((r) => r.score.passed).length,
    fixturesTotal: methodAFixtures.length,
  },
  methodB_extractPositionDescriptions: {
    status: methodB.status,
    reason: methodB.reason ?? null,
    provider: methodB.provider,
    endpoint: methodB.endpoint,
    model: methodB.model,
    fixturesEvaluated: methodB.fixtureResults.length,
    fixturesPassed: methodB.fixtureResults.filter((r) => r.score?.passed).length,
    procurementsEvaluated: methodB.procurementResults.length,
    procurementsOk: methodB.procurementResults.filter((r) => r.status === 'ok').length,
  },
  methodC_cachedWorkflowAndCount: {
    status: cachedWorkflowRuns.length || countAblation ? 'ok' : 'missing',
    countAblation: countAblation
      ? {
          completed: countAblation.completed,
          baselineCorrect: countAblation.baselineCorrect,
          variantCorrect: countAblation.variantCorrect,
          groundedCorrect: countAblation.groundedCorrect,
        }
      : null,
    workflowRuns: cachedWorkflowRuns.map(({ sampleComparisons: _omit, ...rest }) => rest),
  },
};

const report = {
  summary,
  methodA: { procurements: methodAProcurements, fixtures: methodAFixtures },
  methodB,
  methodC: { countAblationSummary: summary.methodC_cachedWorkflowAndCount.countAblation, workflowRuns: cachedWorkflowRuns },
  comparisonRows,
};

const jsonPath = resolve(outDir, 'report.json');
const mdPath = resolve(outDir, 'report.md');
await writeFile(jsonPath, JSON.stringify(report, null, 2));

const mdLines = [
  '# Position Extraction Methods Comparison',
  '',
  `- Generated at: \`${summary.generatedAt}\``,
  `- Dataset source: \`${summary.datasetSource}\` (${procurements.length} procurements, ${goldCases.length} fixture cases)`,
  '',
  '## Method Summary',
  '',
  '| Method | Status | Coverage / Pass | Notes |',
  '| --- | --- | --- | --- |',
  `| (a) Deterministic parser \`items[]\` | ok | ${summary.methodA_deterministic.procurementsWithItems}/${procurements.length} procurements have items (${summary.methodA_deterministic.totalItemsExtracted} total); ${summary.methodA_deterministic.fixturesPassed}/${summary.methodA_deterministic.fixturesTotal} gold fixtures | Zero-cost parser from B2B-Center/Bidzaar observations; does not attribute shared/unresolved blocks |`,
  `| (b) \`extractPositionDescriptions\` | ${methodB.status} | ${methodB.status === 'ok' ? `${summary.methodB_extractPositionDescriptions.fixturesPassed}/${summary.methodB_extractPositionDescriptions.fixturesEvaluated} fixtures, ${summary.methodB_extractPositionDescriptions.procurementsOk}/${summary.methodB_extractPositionDescriptions.procurementsEvaluated} procurements` : 'skipped'} | ${methodB.reason ?? `${methodB.provider} (${methodB.model})`} |`,
  `| (c) Cached workflow / position-count | ${summary.methodC_cachedWorkflowAndCount.status} | ${countAblation ? `count-ablation: ${countAblation.variantCorrect}/${countAblation.completed} (baseline ${countAblation.baselineCorrect}); ` : ''}${cachedWorkflowRuns.map((w) => `${w.name}: ${w.okRecords}/${w.totalRecords} ok, ${w.exactCountAgreementWithParser}/${w.matchedInDataset} match parser count`).join('; ')} | Cached outputs from \`outputs/custdev-v1/\` and \`outputs/arrival-evals-*-routing/\` |`,
  '',
  ...(methodB.costSummary ? [formatCostLedgerMarkdown(methodB.costSummary), ''] : []),
  '## Sample Comparison (first 15 procurements)',
  '',
  '| ID | Source | (a) Parser `items[]` | (b) Schematron | (c) Workflow `positions[]` |',
  '| --- | --- | ---: | ---: | ---: |',
  ...comparisonRows.slice(0, 15).map((r) => `| \`${r.id}\` | ${r.sourceId} | ${r.methodA_itemsCount} | ${r.methodB_schematronCount ?? r.methodB_status} | ${r.methodC_workflowCount ?? r.methodC_status} |`),
  '',
];

await writeFile(mdPath, mdLines.join('\n'));
console.log(JSON.stringify({ jsonPath, mdPath, summary }, null, 2));
