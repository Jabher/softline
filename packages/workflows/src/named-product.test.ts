import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { withWorkflow } from './harness.js';
import { procurementCapability } from './capability.js';
import { inputSchema, type ExecuteModel, type ModelRequest } from './contracts.js';

const job = {
  context: { text: 'Нужна лицензия Shield Test.', revision: 'named-1', profile: 'named-v1', position: 1 },
  software: [{ id: 'shield', name: 'Щит-Тест' }, { id: 'other', name: 'Другой продукт' }],
  threshold: 0.5,
};
const workflowInput = inputSchema.parse({ ...job, categories: [], maxPositions: 10, discoveryLimit: 3, extractUncovered: false });
async function run(executeModel: ExecuteModel, input = job) {
  const program = await readFile(new URL('../programs/named-product.scm', import.meta.url), 'utf8');
  let result: unknown;
  await withWorkflow(program, { capabilities: [procurementCapability], config: { executeModel, workflowInput } }, async fn => { result = await fn(input); });
  return result;
}
const yes = { answer: 'yes', probability: 0.9 };
const no = { answer: 'no', probability: 0.1 };
const unknown = { answer: 'unknown', probability: null };

test('fuzzy name equality resolves different spellings without an agent', async () => {
  const calls: ModelRequest[] = [];
  const result = await run(async request => {
    calls.push(request);
    if (request.operation === 'extraction') return { value: 'Shield Test', quote: 'Shield Test' };
    if (request.operation !== 'yesno') throw new Error('Unexpected agent call');
    return request.question.includes('Другой продукт') ? no : yes;
  });
  assert.deepEqual(result, { route: 'named-product', name: { value: 'Shield Test', quote: 'Shield Test' }, matches: [{ id: 'shield', name: 'Щит-Тест', decision: yes }], unresolved: [] });
  assert.deepEqual(calls.map(c => c.operation).sort(), ['extraction', 'yesno', 'yesno', 'yesno']);
});

test('functional and uncertain routing do not extract or compare names', async () => {
  for (const [decision, route] of [[no, 'capability-based'], [unknown, 'unknown']] as const) {
    let calls = 0;
    assert.deepEqual(await run(async () => { calls++; return decision; }), { route });
    assert.equal(calls, 1);
  }
});

test('multiple fuzzy matches survive catalog reordering; unknown comparison stays explicit', async () => {
  const execute: ExecuteModel = async request => request.operation === 'extraction' ? { value: 'Shield Test', quote: 'Shield Test' } : yes;
  const result = await run(execute);
  const reversed = await run(execute, { ...job, software: [...job.software].reverse() });
  const expected = { route: 'named-product', name: { value: 'Shield Test', quote: 'Shield Test' }, matches: job.software.map(s => ({ ...s, decision: yes })), unresolved: [] };
  assert.deepEqual(result, expected);
  assert.deepEqual(reversed, { ...expected, matches: [...expected.matches].reverse() });
  let calls = 0;
  const unresolved = await run(async request => {
    if (request.operation === 'extraction') return { value: 'Shield Test', quote: 'Shield Test' };
    return calls++ === 0 ? yes : unknown;
  });
  assert.deepEqual(unresolved, { ...expected, matches: [], unresolved: job.software.map(s => ({ ...s, decision: { answer: 'unknown', probability: [] } })) });
});

test('missing name and no catalog match never fall back to capability matching', async () => {
  let calls = 0;
  const missing = await run(async request => {
    calls++;
    return request.operation === 'extraction' ? { value: null, quote: null } : yes;
  });
  assert.equal(calls, 2);
  // Arrival exports Scheme nil as an empty list.
  assert.deepEqual(missing, { route: 'named-product', name: { value: [], quote: [] }, matches: [], unresolved: [] });
  let decisions = 0;
  const result = await run(async request => request.operation === 'extraction' ? { value: 'Shield Test', quote: 'Shield Test' } : decisions++ === 0 ? yes : no);
  assert.deepEqual(result, { route: 'named-product', name: { value: 'Shield Test', quote: 'Shield Test' }, matches: [], unresolved: [] });
});

test('threshold equality does not authorize a match', async () => {
  let decisions = 0;
  const borderline = { answer: 'yes', probability: 0.5 };
  const result = await run(async request => request.operation === 'extraction'
    ? { value: 'Shield Test', quote: 'Shield Test' }
    : decisions++ === 0 ? yes : borderline);
  assert.deepEqual(result, { route: 'named-product', name: { value: 'Shield Test', quote: 'Shield Test' }, matches: [], unresolved: job.software.map(s => ({ ...s, decision: borderline })) });
});
