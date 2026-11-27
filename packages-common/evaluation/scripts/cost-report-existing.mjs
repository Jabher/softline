import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { CostLedger, DEFAULT_USD_TO_RUB, formatCostLedgerMarkdown } from '../dist/index.js';

const repoRoot = resolve(new URL('../../../', import.meta.url).pathname);
const usdToRub = Number(process.env.USD_TO_RUB ?? DEFAULT_USD_TO_RUB);

const runs = [
  {
    name: 'qwen4-max source-v2 routing (previous)',
    dir: 'outputs/arrival-evals-qwen4-max-nothink-source-v2-routing',
    llmModel: 'qwen4-max',
  },
  {
    name: 'qwen4-max custdev-v1 routing (previous)',
    dir: 'outputs/arrival-evals-qwen4-max-nothink-custdev-v1-routing',
    llmModel: 'qwen4-max',
  },
  {
    name: 'qwen3.8-flash custdev-v1 routing (previous)',
    dir: 'outputs/arrival-evals-qwen3.8-flash-nothink-custdev-v1-routing',
    llmModel: 'qwen3.8-flash',
  },
  {
    name: 'GigaChat-4 routing baseline (previous)',
    dir: 'outputs/arrival-evals-cloudru-gigachat4-routing',
    llmModel: 'GigaChat/GigaChat-4-708B-A41',
  },
];

const sections = [
  `# Ретроспективный расчёт стоимости исторических кэшей (1 USD = ${usdToRub} ₽)`,
  '',
];

for (const run of runs) {
  const fullDir = resolve(repoRoot, run.dir);
  if (!existsSync(fullDir)) continue;
  const ledger = new CostLedger({ usdToRub });
  const cacheNames = ['transport-cache.json', 'named-transport-cache.json', 'findings-transport-cache.json'];
  let docs = 0;
  if (existsSync(resolve(fullDir, 'findings.json'))) {
    docs += JSON.parse(await readFile(resolve(fullDir, 'findings.json'), 'utf8')).length;
  }
  if (existsSync(resolve(fullDir, 'named.json'))) {
    docs += JSON.parse(await readFile(resolve(fullDir, 'named.json'), 'utf8')).length;
  }
  if (existsSync(resolve(fullDir, 'all.json'))) {
    docs += JSON.parse(await readFile(resolve(fullDir, 'all.json'), 'utf8')).length;
  }
  for (const name of cacheNames) {
    const filePath = resolve(fullDir, name);
    if (!existsSync(filePath)) continue;
    const cache = JSON.parse(await readFile(filePath, 'utf8'));
    for (const entry of Object.values(cache)) {
      const op = entry?.request?.operation ?? 'unknown';
      const isSage = ['yesno', 'tags', 'choice'].includes(op);
      const rawUsage = entry?.response?.meta?.usage ?? entry?.response?.usage ?? null;
      ledger.record({
        model: isSage ? 'sage' : run.llmModel,
        operation: op,
        rawUsage,
        cachedReplay: true,
        elapsedMs: entry?.ms ?? null,
        documentId: entry?.request?.context?.revision ?? null,
      });
    }
  }
  const summary = ledger.summarize(docs || undefined);
  sections.push(`## ${run.name}`, '', formatCostLedgerMarkdown(summary), '');
}

await mkdir(resolve(repoRoot, 'outputs/e2e-eval'), { recursive: true });
const outPath = resolve(repoRoot, 'outputs/e2e-eval/retroactive-costs.md');
await writeFile(outPath, sections.join('\n'));
console.log(JSON.stringify({ outPath, runsCount: runs.length }));
