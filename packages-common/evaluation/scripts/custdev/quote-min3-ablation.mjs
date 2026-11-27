import { readFile, writeFile, mkdir } from 'node:fs/promises';
import {
  completeStructuredModel,
  extractionSchema,
  procurementSourceText,
} from '../../../../packages-pipeline/workflows/dist/index.js';
import { contractError, hash } from './diagnostics.mjs';

const root = new URL('../../../../', import.meta.url);
const outDir = new URL('outputs/custdev-v1/', root);
const outFile = new URL('quote-min3-ablation.json', outDir);

const ARMS = [
  { key: 'flash_min2', model: 'qwen3.8-flash', minQuoteLength: 2 },
  { key: 'flash_min3', model: 'qwen3.8-flash', minQuoteLength: 3 },
  { key: 'max_min3', model: 'qwen4-max', minQuoteLength: 3 },
];

async function readOptionalText(relPath) {
  try {
    return await readFile(new URL(relPath, root), 'utf8');
  } catch (error) {
    if (error && error.code === 'ENOENT') return null;
    throw error;
  }
}

async function readOptionalJson(relPath) {
  const raw = await readOptionalText(relPath);
  return raw === null ? null : JSON.parse(raw);
}

async function readOptionalJsonl(relPath) {
  const raw = await readOptionalText(relPath);
  if (raw === null) return [];
  return raw.trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
}

function extractQuotes(request, value) {
  if (!value) return [];
  if (request.operation === 'extraction') return typeof value.quote === 'string' ? [value.quote] : [];
  if (request.operation === 'position') return Array.isArray(value) ? value.map(r => r?.quote).filter(q => typeof q === 'string') : [];
  if (request.operation === 'discover') return value.kind === 'requirement' && typeof value.requirement?.quote === 'string' ? [value.requirement.quote] : [];
  if (request.operation === 'product') return Array.isArray(value.capabilities) ? value.capabilities.map(c => c?.quote).filter(q => typeof q === 'string') : [];
  return [];
}

function hasShortQuote(request, value, maxLen = 2) {
  return extractQuotes(request, value).some(q => q.trim().length > 0 && q.trim().length <= maxLen);
}

function stripQuotes(value) {
  if (value === undefined) return undefined;
  return JSON.parse(JSON.stringify(value, (key, val) => (key === 'quote' ? undefined : val)));
}

function isEmptied(request, before, after) {
  if (!before || !after) return false;
  if (request.operation === 'extraction') return before.value !== null && after.value === null;
  if (request.operation === 'position') return Array.isArray(before) && Array.isArray(after) && before.length > 0 && after.length === 0;
  if (request.operation === 'discover') return before.kind === 'requirement' && after.kind === 'done';
  return false;
}

function evaluateArm(request, value, error, minQuoteLength) {
  if (error) {
    return {
      error,
      contractPass: false,
      quoteValid: false,
      quotesCount: 0,
      minQuoteLenObserved: null,
      hasShortQuoteLt3: false,
    };
  }
  const baseContract =
    request.operation === 'extraction' && !extractionSchema.safeParse(value).success
      ? 'Invalid extraction evidence/schema'
      : contractError(request, value);

  const quotes = extractQuotes(request, value);
  const minQuoteLenObserved = quotes.length ? Math.min(...quotes.map(q => q.trim().length)) : null;
  const hasShortQuoteLt3 = quotes.some(q => q.trim().length < 3);
  const allGrounded = quotes.every(q => q.trim().length >= minQuoteLength && request.context.text.includes(q));
  const minViolation = quotes.some(q => q.trim().length < minQuoteLength);
  const finalError = baseContract ?? (minViolation ? `Quote shorter than minQuoteLength=${minQuoteLength}` : null);

  return {
    error: finalError,
    contractPass: finalError === null,
    quoteValid: finalError === null && allGrounded,
    quotesCount: quotes.length,
    minQuoteLenObserved,
    hasShortQuoteLt3,
  };
}

function isTransportError(error) {
  return typeof error === 'string' && /HTTP|timeout|fetch failed|aborted/i.test(error);
}

async function collectCases() {
  const casesById = new Map();
  const addCase = (request, meta) => {
    if (!request || !['extraction', 'position', 'discover', 'product'].includes(request.operation)) return;
    const id = hash(request);
    if (!casesById.has(id)) casesById.set(id, { id, request, ...meta });
  };

  // 1. Saved short-quote and contract-failure cases from observations & evidence-ablation.
  const observations = await readOptionalJsonl('outputs/custdev-v1/observations.jsonl');
  for (const obs of observations) {
    if (!obs?.request) continue;
    const short = hasShortQuote(obs.request, obs.firstAttempt, 2);
    const failed = Boolean(obs.validatorError);
    if (short || failed) {
      addCase(obs.request, {
        source: 'outputs/custdev-v1/observations.jsonl',
        stratum: short ? 'short-quote' : 'observed-failure',
        control: false,
      });
    }
  }

  const evidenceAblation = await readOptionalJson('outputs/custdev-v1/evidence-ablation.json');
  for (const row of evidenceAblation?.rows ?? []) {
    if (!row?.request) continue;
    const short = hasShortQuote(row.request, row.baseline, 2) || hasShortQuote(row.request, row.variant, 2);
    if (short || !row.control) {
      addCase(row.request, {
        source: 'outputs/custdev-v1/evidence-ablation.json',
        stratum: short ? 'short-quote' : 'observed-failure',
        control: Boolean(row.control),
      });
    }
  }

  // 2. Saved qwen-comparison requests & flash baseline rows.
  const qwenRequests = (await readOptionalJson('outputs/qwen-comparison/requests.json')) ?? [];
  const flashBaseline = await readOptionalJson('outputs/qwen-comparison/qwen3.8-flash-nothink.json');
  const flashById = new Map((flashBaseline?.rows ?? []).map(r => [r.id, r]));
  for (const entry of qwenRequests) {
    if (!entry?.request) continue;
    const row = flashById.get(entry.id);
    const err = row ? contractError(entry.request, row.value) : null;
    const short = row ? hasShortQuote(entry.request, row.value, 2) : false;
    if (short || err) {
      addCase(entry.request, {
        source: 'outputs/qwen-comparison/requests.json',
        stratum: short ? 'short-quote' : 'qwen-comparison-failure',
        control: false,
      });
    }
  }
  for (const entry of qwenRequests.slice(0, 12)) {
    if (!entry?.request) continue;
    addCase(entry.request, {
      source: 'outputs/qwen-comparison/requests.json',
      stratum: 'qwen-comparison-control',
      control: true,
    });
  }

  // 3. Expanded report URLs matched against real-annotated-evals (with fallback to custdev-source-v2/dataset.json).
  const expandedReport = (await readOptionalText('outputs/custdev-v1/expanded-report.md')) ?? '';
  const failedUrls = new Set([...expandedReport.matchAll(/https:\/\/[^\s)]+/g)].map(m => m[0]));

  const annotatedJson = await readOptionalJson('packages-datasets/real-annotated-evals/dataset.json');
  const annotatedJsonl = await readOptionalJsonl('packages-datasets/real-annotated-evals/inputs.jsonl');
  let evalSourceName = 'packages-datasets/real-annotated-evals';
  let evalDocs = annotatedJson?.procurements ?? (annotatedJsonl.length ? annotatedJsonl : null);

  if (!evalDocs) {
    const fallback = await readOptionalJson('outputs/custdev-source-v2/dataset.json');
    evalSourceName = 'outputs/custdev-source-v2/dataset.json';
    evalDocs = fallback?.procurements ?? [];
  }

  const prioritizedDocs = [
    ...evalDocs.filter(doc => doc?.url && failedUrls.has(doc.url)),
    ...evalDocs.filter(doc => !doc?.url || !failedUrls.has(doc.url)).slice(0, 6),
  ];

  for (const doc of prioritizedDocs.slice(0, 12)) {
    const text = typeof doc?.text === 'string'
      ? doc.text
      : typeof doc?.document?.text === 'string'
        ? doc.document.text
        : doc?.title
          ? procurementSourceText(doc)
          : null;
    if (!text) continue;
    const isExpandedFailure = Boolean(doc?.url && failedUrls.has(doc.url));
    addCase(
      {
        operation: 'extraction',
        context: { text, revision: doc.id ?? hash(text), profile: 'quote-min3-ablation-v1', position: 1 },
        type: 'text',
        question: 'Извлеки обозначение конкретного ПО, которое требуется приобрести или продлить в этой позиции: название или артикул.',
      },
      {
        source: evalSourceName,
        stratum: isExpandedFailure ? 'expanded-report-failure' : 'dataset-sample',
        control: !isExpandedFailure,
      },
    );
  }

  const priorityOrder = {
    'short-quote': 0,
    'expanded-report-failure': 1,
    'observed-failure': 2,
    'qwen-comparison-failure': 3,
    'dataset-sample': 4,
    'qwen-comparison-control': 5,
  };
  const maxCases = Number(process.env.MAX_CASES ?? 30);
  const sorted = [...casesById.values()].sort(
    (a, b) => (priorityOrder[a.stratum] ?? 9) - (priorityOrder[b.stratum] ?? 9) || a.id.localeCompare(b.id),
  );
  const failures = sorted.filter(c => !c.control);
  const controls = sorted.filter(c => c.control);
  const failureBudget = Math.ceil((maxCases * 2) / 3);
  const pickedFailures = failures.slice(0, failureBudget);
  const pickedControls = controls.slice(0, maxCases - pickedFailures.length);
  const pickedIds = new Set([...pickedFailures, ...pickedControls].map(c => c.id));
  const remaining = sorted.filter(c => !pickedIds.has(c.id)).slice(0, maxCases - pickedIds.size);
  return [...pickedFailures, ...pickedControls, ...remaining];
}

function summarizeResults(rows) {
  const armSummary = Object.fromEntries(
    ARMS.map(arm => {
      const entries = rows.map(r => r.arms[arm.key]).filter(Boolean);
      const nonTransport = entries.filter(e => !isTransportError(e.error));
      const denom = nonTransport.length || 1;
      return [
        arm.key,
        {
          model: arm.model,
          minQuoteLength: arm.minQuoteLength,
          total: entries.length,
          transportErrors: entries.length - nonTransport.length,
          contractPass: nonTransport.filter(e => e.contractPass).length,
          contractPassRate: Number((nonTransport.filter(e => e.contractPass).length / denom).toFixed(4)),
          quoteValid: nonTransport.filter(e => e.quoteValid).length,
          quoteValidRate: Number((nonTransport.filter(e => e.quoteValid).length / denom).toFixed(4)),
          shortQuotesLt3: nonTransport.filter(e => e.hasShortQuoteLt3).length,
        },
      ];
    }),
  );

  const pairedFlash = rows.filter(
    r =>
      r.arms.flash_min2 &&
      r.arms.flash_min3 &&
      !isTransportError(r.arms.flash_min2.error) &&
      !isTransportError(r.arms.flash_min3.error),
  );
  const flashDenom = pairedFlash.length || 1;

  return {
    totalCases: rows.length,
    arms: armSummary,
    pairedFlash2vs3: {
      n: pairedFlash.length,
      samePayloadCount: pairedFlash.filter(r => r.comparison.samePayloadFlash2vs3).length,
      payloadStabilityRate: Number((pairedFlash.filter(r => r.comparison.samePayloadFlash2vs3).length / flashDenom).toFixed(4)),
      emptiedCount: pairedFlash.filter(r => r.comparison.emptiedFlash2to3).length,
      flash3Recovered: pairedFlash.filter(r => !r.arms.flash_min2.contractPass && r.arms.flash_min3.contractPass).length,
      flash3Regressed: pairedFlash.filter(r => r.arms.flash_min2.contractPass && !r.arms.flash_min3.contractPass).length,
    },
  };
}

const dryRun = process.argv.includes('--dry-run');
const selected = await collectCases();

if (dryRun) {
  console.log(JSON.stringify({ dryRun: true, selectedCount: selected.length, strata: selected.map(c => c.stratum) }, null, 2));
  process.exit(0);
}

if (!process.env.QWEN_TOKEN || !process.env.QWEN_ENDPOINT) {
  throw new Error('QWEN_TOKEN and QWEN_ENDPOINT are required (or pass --dry-run)');
}

await mkdir(outDir, { recursive: true });
const rows = [];
let cursor = 0;

await Promise.all(
  Array.from({ length: 3 }, async () => {
    while (cursor < selected.length) {
      const item = selected[cursor++];
      const armResults = {};
      for (const arm of ARMS) {
        try {
          const res = await completeStructuredModel(item.request, {
            apiKey: process.env.QWEN_TOKEN,
            endpoint: process.env.QWEN_ENDPOINT,
            model: arm.model,
            enableThinking: false,
            minQuoteLength: arm.minQuoteLength,
          });
          armResults[arm.key] = {
            value: res.value,
            usage: res.response?.usage ?? null,
            ...evaluateArm(item.request, res.value, null, arm.minQuoteLength),
          };
        } catch (error) {
          armResults[arm.key] = {
            value: null,
            usage: null,
            ...evaluateArm(item.request, null, error.message, arm.minQuoteLength),
          };
        }
      }

      const f2 = armResults.flash_min2;
      const f3 = armResults.flash_min3;
      const m3 = armResults.max_min3;
      const row = {
        id: item.id,
        source: item.source,
        stratum: item.stratum,
        control: item.control,
        request: item.request,
        arms: armResults,
        comparison: {
          samePayloadFlash2vs3:
            f2.contractPass && f3.contractPass
              ? JSON.stringify(stripQuotes(f2.value)) === JSON.stringify(stripQuotes(f3.value))
              : false,
          samePayloadFlash3vsMax4:
            f3.contractPass && m3.contractPass
              ? JSON.stringify(stripQuotes(f3.value)) === JSON.stringify(stripQuotes(m3.value))
              : false,
          emptiedFlash2to3: isEmptied(item.request, f2.value, f3.value),
        },
      };
      rows.push(row);
      console.log(
        JSON.stringify({
          completed: rows.length,
          total: selected.length,
          stratum: item.stratum,
          f2Pass: f2.contractPass,
          f3Pass: f3.contractPass,
          m3Pass: m3.contractPass,
          samePayload2vs3: row.comparison.samePayloadFlash2vs3,
        }),
      );
    }
  }),
);

const report = {
  experiment: 'quote-min3-ablation',
  summary: summarizeResults(rows),
  rows,
};
await writeFile(outFile, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report.summary, null, 2));
