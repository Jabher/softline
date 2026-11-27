import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { completeStructuredModel, requestSchema } from '../dist/index.js';
const root = new URL('../../../', import.meta.url);
const baseline = new URL('outputs/arrival-evals-cloudru-gigachat4-routing/', root);
const output = new URL('outputs/qwen-comparison/', root);
await mkdir(output, { recursive: true });
const model = process.argv[2];
const noThinking = process.env.QWEN_THINKING === 'false';
const label = model + (noThinking ? '-nothink' : '');
if (!['qwen3.8-flash', 'qwen4-max'].includes(model)) throw new Error('Specify qwen3.8-flash or qwen4-max');
if (!process.env.QWEN_ENDPOINT || !process.env.QWEN_TOKEN) throw new Error('QWEN_ENDPOINT and QWEN_TOKEN required');
const hash = x => createHash('sha256').update(JSON.stringify(x)).digest('hex');
const unique = new Map();
for (const file of ['transport-cache.json', 'named-transport-cache.json', 'findings-transport-cache.json']) {
  const cache = JSON.parse(await readFile(new URL(file, baseline), 'utf8'));
  for (const entry of Object.values(cache)) {
    if (['yesno','choice','tags'].includes(entry.request.operation)) continue;
    const request = requestSchema.parse(entry.request);
    unique.set(hash(request), { id: hash(request), request, baselineValue: entry.value });
  }
}
const corpus = [...unique.values()];
await writeFile(new URL('requests.json', output), JSON.stringify(corpus, null, 2));
const limit = Number(process.argv.find(a => a.startsWith('--limit='))?.slice(8) ?? corpus.length);
const cases = corpus.slice(0, limit);
const cachePath = new URL(`${label}-cache.json`, output);
let cache;
try { cache = JSON.parse(await readFile(cachePath, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; cache = {}; }
function evidenceError(request, value) {
  const text = request.context.text;
  if (request.operation === 'extraction') {
    if (value.quote !== null && (typeof value.quote !== 'string' || value.quote.trim().length === 0 || !text.includes(value.quote))) return 'Extraction quote absent from source';
    if (value.value !== null && value.quote === null) return 'Extraction value needs evidence';
    if (request.type === 'integer' && request.question.startsWith('Сколько отдельных') && (typeof value.value !== 'number' || value.value < 0 || value.value > 30)) return 'Position count unknown or outside budget';
  } else {
    const requirements = request.operation === 'product' ? value.capabilities : request.operation === 'position' ? value : value.kind === 'requirement' ? [value.requirement] : [];
    if (requirements.some(r => typeof r.quote !== 'string' || r.quote.trim().length === 0 || !text.includes(r.quote))) return 'Requirement quote absent from source';
    if (request.operation === 'discover' && value.kind === 'requirement' && request.collected.some(r => r.scope === value.requirement.scope && r.text === value.requirement.text)) return 'Discovery repeated a requirement';
  }
  return null;
}
const rows = [];
let persist = Promise.resolve();
for (let i = 0; i < cases.length; i += 3) {
 await Promise.all(cases.slice(i, i + 3).map(async item => {
  const key = hash([noThinking ? 'structured-v1-nothink' : 'structured-v1', process.env.QWEN_ENDPOINT, model, item.request]);
  const start = Date.now();
  let entry = cache[key], error = null, cached = Boolean(entry);
  try {
    if (!entry) {
      const result = await completeStructuredModel(item.request, { apiKey: process.env.QWEN_TOKEN, endpoint: process.env.QWEN_ENDPOINT, model, ...(noThinking ? { enableThinking: false } : {}) });
      entry = { ...result, ms: Date.now() - start };
      cache[key] = entry;
      persist = persist.then(async () => { const temp = new URL(`${label}-cache.json.tmp`, output); await writeFile(temp, JSON.stringify(cache, null, 2)); await rename(temp, cachePath); });
      await persist;
    }
    error = evidenceError(item.request, entry.value);
  } catch (e) { error = e.message; }
  rows.push({ id: item.id, operation: item.request.operation, baselineError: evidenceError(item.request, item.baselineValue), error, cached, ms: entry?.ms ?? Date.now() - start, value: entry?.value, usage: entry?.response?.usage });
 }));
 const errors = rows.filter(r => r.error).length;
 await writeFile(new URL(`${label}.json`, output), JSON.stringify({ model, thinking: noThinking ? false : 'default', corpusHash: hash(corpus.map(c => ({ id: c.id, request: c.request }))), expected: cases.length, completed: rows.length, errors, rows }, null, 2));
 console.log(JSON.stringify({ model, completed: rows.length, total: cases.length, errors }));
}
if (rows.some(r => r.error)) process.exitCode = 1;
