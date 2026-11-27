import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { loadProcurementProgram } from './programs.js';
import { withWorkflow } from './harness.js';
import { MemoryRunCache } from '@here.build/arrival/host-internals';
import { procurementCapability } from './capability.js';
import { inputSchema, type ModelRequest, type ExecuteModel } from './contracts.js';

const procurement = await loadProcurementProgram('linear');
const catalog = await readFile(new URL('../programs/catalog-product.scm', import.meta.url), 'utf8');
const job = inputSchema.parse({
  context: { text: 'Две позиции: ПО; ноутбук. EDR обязателен. Нужна авторизация. Количество 10.', revision: 'doc-1', profile: 'test-v1', position: 0 },
  categories: [{ id: 'endpoint', description: 'Защита рабочих станций', features: [{ id: 'edr', question: 'EDR обязателен?', expected: true }] }],
  threshold: 0.5, maxPositions: 20, discoveryLimit: 4, extractUncovered: true,
});
function fake(request: ModelRequest): unknown {
  switch (request.operation) {
    case 'extraction': return request.type === 'integer' ? { value: 2, quote: 'Две позиции' } : { value: null, quote: null };
    case 'yesno': if (request.question.startsWith('В этой позиции требуется конкретный')) return { answer: 'no', probability: 0.1 }; return { answer: request.context.position === 2 ? 'no' : 'yes', probability: request.context.position === 2 ? 0.1 : 0.9 };
    case 'discover': return request.collected.length ? { kind: 'done', signal: 'agent__void' } : { kind: 'requirement', requirement: { scope: 'supplier', text: 'Авторизация', quote: 'Нужна авторизация' } };
    case 'position': return [{ scope: 'product', text: 'Ноутбук', quote: 'ноутбук' }];
    case 'product': return { description: 'Защита рабочих станций', capabilities: [{ scope: 'product', text: 'EDR', quote: 'EDR' }] };
  }
}
async function run(program: string, executeModel: ExecuteModel, cache = new MemoryRunCache('replay'), input = job) {
  let result: unknown;
  await withWorkflow(program, { capabilities: [procurementCapability], config: { executeModel, workflowInput: input }, cache }, async fn => {
    result = await fn(program === catalog ? input.context : input);
  });
  return result;
}

test('actual Scheme branches, discovers residual and replays completed model calls', async () => {
  const calls: ModelRequest[] = [];
  const executeModel: ExecuteModel = async request => { calls.push(request); return fake(request); };
  const cache = new MemoryRunCache('replay');
  const first = await run(procurement, executeModel, cache);
  assert.match(JSON.stringify(first), /outside-catalog/);
  assert.match(JSON.stringify(first), /Авторизация/);
  const count = calls.length;
  assert.ok(count > 5);
  assert.deepEqual(await run(procurement, executeModel, new MemoryRunCache('replay', cache.entries)), first);
  assert.equal(calls.length, count);
  await run(procurement, executeModel, new MemoryRunCache('replay', cache.entries), { ...job, context: { ...job.context, profile: 'test-v2' } });
  assert.equal(calls.length, count * 2, 'profile changes invalidate model calls');
});

test('failed known checks skip residual and metrics; uncovered policy skips LLM', async () => {
  const calls: ModelRequest[] = [];
  const executeModel: ExecuteModel = async request => {
    calls.push(request);
    if (request.operation === 'yesno' && request.question === 'EDR обязателен?') return { answer: 'no', probability: 0.1 };
    return fake(request);
  };
  const result = await run(procurement, executeModel, undefined, { ...job, extractUncovered: false });
  assert.match(JSON.stringify(result), /fail/);
  assert.ok(!calls.some(request => request.operation === 'discover' || (request.operation === 'position' && request.context.position !== 0) || (request.operation === 'extraction' && request.type !== 'integer')));
});

test('unknown count and fabricated evidence fail rather than silently producing an empty procurement', async () => {
  await assert.rejects(run(procurement, async request => request.operation === 'extraction' ? { value: null, quote: null } : fake(request)), /count/i);
  await assert.rejects(run(procurement, async request => request.operation === 'extraction' ? { value: 2, quote: 'invented' } : fake(request)), /quote/i);
});

test('blank evidence cannot support a non-null extracted count', async () => {
  for (const quote of ['', '   ', '\n']) {
    await assert.rejects(run(procurement, async request => request.operation === 'extraction' ? { value: 2, quote } : fake(request)), /quote|blank/i);
  }
});

test('catalog track executes independently', async () => {
  const calls: string[] = [];
  const result = await run(catalog, async request => { calls.push(request.operation); return fake(request); });
  assert.deepEqual(calls, ['product']);
  assert.match(JSON.stringify(result), /EDR/);
});

test('partial replay regenerates after interruption without repeating settled calls', async () => {
  const cache = new MemoryRunCache('replay');
  const calls: ModelRequest[] = [];
  await assert.rejects(run(procurement, async request => {
    calls.push(request);
    if (request.operation === 'discover') throw new Error('simulated interruption');
    return fake(request);
  }, cache), /interruption/);
  const completedKeys = new Set([...cache.entries.keys()]);
  assert.ok(completedKeys.size > 0);
  const resumed: ModelRequest[] = [];
  const result = await run(procurement, async request => { resumed.push(request); return fake(request); }, new MemoryRunCache('replay', cache.entries));
  assert.match(JSON.stringify(result), /Авторизация/);
  assert.ok(!resumed.some(request => request.operation === 'extraction' && request.type === 'integer'));
});

test('unknown residual and exhausted discovery remain explicit', async () => {
  const uncertain = await run(procurement, async request => {
    if (request.operation === 'yesno' && request.question.startsWith('Есть ли дополнительные')) return { answer: 'unknown', probability: null };
    return fake(request);
  });
  assert.match(JSON.stringify(uncertain), /unknown/);
  const exhausted = await run(procurement, async request => fake(request), undefined, { ...job, discoveryLimit: 1 });
  assert.match(JSON.stringify(exhausted), /budget-exhausted/);
});

test('one exported Scheme callable serves multiple JS inputs with its configuration intact', async () => {
  const results: unknown[] = [];
  await withWorkflow(catalog, { capabilities: [procurementCapability], config: { workflowInput: job, executeModel: async (request: ModelRequest) => fake(request) } }, async fn => {
    results.push(await fn(job.context));
    results.push(await fn({ ...job.context, revision: 'second-document' }));
  });
  assert.match(JSON.stringify(results[0]), /doc-1/);
  assert.match(JSON.stringify(results[1]), /second-document/);
});


test('procurement routes named and functional positions independently', async () => {
  const calls: ModelRequest[] = [];
  const input = { ...job, software: [{ id: 'shield', name: 'Щит-Тест' }] };
  const result = await run(procurement, async request => {
    calls.push(request);
    if (request.operation === 'yesno' && request.context.position === 1) return { answer: 'yes', probability: 0.9 };
    if (request.operation === 'extraction' && request.type === 'text') return { value: 'ПО', quote: 'ПО' };
    return fake(request);
  }, undefined, input);
  assert.match(JSON.stringify(result), /named-product/);
  assert.match(JSON.stringify(result), /shield/);
  assert.match(JSON.stringify(result), /outside-catalog/);
  assert.ok(!calls.some(r => r.context.position === 1 && (r.operation === 'position' || (r.operation === 'yesno' && r.question.startsWith('Относится ли')))));
  assert.ok(calls.some(r => r.context.position === 2 && r.operation === 'position'));
});

test('uncertain routing preserves position and skips both downstream branches', async () => {
  const calls: ModelRequest[] = [];
  const result = await run(procurement, async request => {
    calls.push(request);
    if (request.operation === 'yesno') return { answer: 'unknown', probability: null };
    return fake(request);
  });
  assert.deepEqual(result, { revision: 'doc-1', requirements: fake({ operation: 'position', context: job.context }), positions: [1, 2].map(number => ({ number, route: 'unknown', status: 'needs-review', identity: { route: 'unknown' } })) });
  assert.equal(calls.length, 4);
});

test('named requests with an empty catalog remain named and replay reuses decisions', async () => {
  const calls: ModelRequest[] = [];
  const execute: ExecuteModel = async request => {
    calls.push(request);
    if (request.operation === 'yesno') return { answer: 'yes', probability: 0.9 };
    if (request.operation === 'extraction' && request.type === 'text') return { value: 'ПО', quote: 'ПО' };
    return fake(request);
  };
  const cache = new MemoryRunCache('replay');
  const empty = await run(procurement, execute, cache);
  assert.match(JSON.stringify(empty), /named-product/);
  assert.ok(!calls.some(r => r.operation === 'yesno' && r.question.startsWith('Обозначают ли')));
  const count = calls.length;
  assert.deepEqual(await run(procurement, execute, new MemoryRunCache('replay', cache.entries)), empty);
  assert.equal(calls.length, count);
  const populated = await run(procurement, execute, new MemoryRunCache('replay', cache.entries), { ...job, software: [{ id: 'new-product', name: 'Новое ПО' }] });
  assert.match(JSON.stringify(populated), /new-product/);
  assert.equal(calls.length, count + 2, 'catalog addition runs only the two new position comparisons');
});

test('parallel documents keep their contexts isolated in the exported workflow', async () => {
  const inputs = ['Первый', 'Второй', 'Третий'].map(text => ({ ...job, context: { ...job.context, text, revision: text } }));
  await withWorkflow(procurement, { capabilities: [procurementCapability], config: { workflowInput: job, executeModel: async (request: ModelRequest) => {
    if (request.operation === 'extraction') return { value: 1, quote: request.context.text };
    if (request.operation === 'position') return [];
    return { answer: 'unknown', probability: null };
  } } }, async fn => {
    const outputs = await Promise.all(inputs.map(input => fn(input)));
    assert.deepEqual(outputs, inputs.map(input => ({ revision: input.context.revision, requirements: [], positions: [{ number: 1, route: 'unknown', status: 'needs-review', identity: { route: 'unknown' } }] })));
  });
});
