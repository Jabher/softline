import test from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { loadProcurementProgram } from './programs.js';
import { MemoryRunCache } from '@here.build/arrival/host-internals';
import { procurementCapability } from './capability.js';
import { inputSchema, withWorkflow, type ModelRequest, type ExecuteModel } from '@forge/workflow-runtime';
import { loadCatalogProductProgram } from '@forge/step-catalog-product-extraction';
import { loadNamedProductProgram } from '@forge/step-named-product-routing';

const procurement = await loadProcurementProgram('linear');
const catalog = await loadCatalogProductProgram();
const job = inputSchema.parse({
  context: { text: 'Две позиции: ПО; ноутбук. EDR обязателен. Нужна авторизация. Количество 10.', revision: 'doc-1', profile: 'test-v1', position: 0 },
  categories: [{ id: 'endpoint', description: 'Защита рабочих станций', features: [{ id: 'edr', question: 'EDR обязателен?', expected: true }] }],
  threshold: 0.5,
  maxPositions: 20,
  discoveryLimit: 4,
  extractUncovered: true,
});

function emptyTuple() {
  return {
    positionCount: { value: null, quote: null },
    productName: { value: null, quote: null },
    quantity: { value: null, quote: null },
    unit: { value: null, quote: null },
    total: { value: null, quote: null },
    licenseTerm: { value: null, quote: null },
    supportTerm: { value: null, quote: null },
    requirements: [] as { scope: 'product' | 'supplier' | 'commercial'; text: string; quote: string }[],
    fieldErrors: [],
  };
}

function fake(request: ModelRequest): unknown {
  switch (request.operation) {
    case 'extraction':
      return request.type === 'integer' ? { value: 2, quote: 'Две позиции' } : { value: null, quote: null };
    case 'tuple': {
      const base = emptyTuple();
      if (request.mode === 'lot') {
        return {
          ...base,
          positionCount: { value: 2, quote: 'Две позиции' },
          requirements: [{ scope: 'supplier', text: 'Авторизация', quote: 'Нужна авторизация' }],
        };
      }
      if (request.mode === 'functional-position') {
        return {
          ...base,
          quantity: { value: 10, quote: 'Количество 10' },
          requirements: [{ scope: 'supplier', text: 'Авторизация', quote: 'Нужна авторизация' }],
        };
      }
      if (request.mode === 'uncovered-position') {
        return {
          ...base,
          requirements: [{ scope: 'product', text: 'Ноутбук', quote: 'ноутбук' }],
        };
      }
      return base;
    }
    case 'yesno':
      if (request.question.startsWith('В этой позиции требуется конкретный')) return { answer: 'no', probability: 0.1 };
      return {
        answer: request.context.position === 2 ? 'no' : 'yes',
        probability: request.context.position === 2 ? 0.1 : 0.9,
      };
    case 'tags':
      return { tags: request.tags.map((t) => ({ id: t.id, applies: true, probability: 0.9 })) };
    case 'discover':
      return request.collected.length
        ? { kind: 'done', signal: 'agent__void' }
        : { kind: 'requirement', requirement: { scope: 'supplier', text: 'Авторизация', quote: 'Нужна авторизация' } };
    case 'position':
      return [{ scope: 'product', text: 'Ноутбук', quote: 'ноутбук' }];
    case 'product':
      return { description: 'Защита рабочих станций', capabilities: [{ scope: 'product', text: 'EDR', quote: 'EDR' }] };
  }
}

async function run(program: string, executeModel: ExecuteModel, cache = new MemoryRunCache('replay'), input = job) {
  let result: unknown;
  await withWorkflow(program, { capabilities: [procurementCapability], config: { executeModel, workflowInput: input }, cache }, async (fn) => {
    result = await fn(program === catalog ? input.context : input);
  });
  return result;
}

test('actual Scheme branches with unified tuple model and replays completed model calls', async () => {
  const calls: ModelRequest[] = [];
  const executeModel: ExecuteModel = async (request) => {
    calls.push(request);
    return fake(request);
  };
  const cache = new MemoryRunCache('replay');
  const first = await run(procurement, executeModel, cache);
  assert.match(JSON.stringify(first), /outside-catalog/);
  assert.match(JSON.stringify(first), /Авторизация/);
  const tupleCalls = calls.filter((c) => c.operation === 'tuple');
  assert.equal(tupleCalls.length, 3, '1 lot tuple + 1 functional-position tuple + 1 uncovered-position tuple');
  const count = calls.length;
  assert.deepEqual(await run(procurement, executeModel, new MemoryRunCache('replay', cache.entries)), first);
  assert.equal(calls.length, count);
  await run(procurement, executeModel, new MemoryRunCache('replay', cache.entries), {
    ...job,
    context: { ...job.context, profile: 'test-v2' },
  });
  assert.equal(calls.length, count * 2, 'profile changes invalidate model calls');
});

test('failed known checks skip tuple extras and metrics; uncovered policy skips LLM', async () => {
  const calls: ModelRequest[] = [];
  const executeModel: ExecuteModel = async (request) => {
    calls.push(request);
    if (request.operation === 'yesno' && request.question === 'EDR обязателен?') return { answer: 'no', probability: 0.1 };
    return fake(request);
  };
  const result = await run(procurement, executeModel, undefined, { ...job, extractUncovered: false });
  assert.match(JSON.stringify(result), /fail/);
  assert.ok(
    !calls.some(
      (request) =>
        request.operation === 'tuple' &&
        (request.mode === 'functional-position' || request.mode === 'uncovered-position'),
    ),
  );
});

test('unknown count and fabricated evidence fail rather than silently producing an empty procurement', async () => {
  await assert.rejects(
    run(procurement, async (request) =>
      request.operation === 'tuple' && request.mode === 'lot' ? emptyTuple() : fake(request),
    ),
    /count/i,
  );
  await assert.rejects(
    run(procurement, async (request) => {
      if (request.operation === 'tuple' && request.mode === 'lot') {
        return { ...emptyTuple(), positionCount: { value: 2, quote: 'invented' } };
      }
      if (request.operation === 'extraction') return { value: 2, quote: 'invented' };
      return fake(request);
    }),
    /quote/i,
  );
});

test('blank evidence cannot support a non-null extracted count', async () => {
  for (const quote of ['', '   ', '\n']) {
    await assert.rejects(
      run(procurement, async (request) => {
        if (request.operation === 'tuple' && request.mode === 'lot') {
          return { ...emptyTuple(), positionCount: { value: 2, quote } };
        }
        if (request.operation === 'extraction') return { value: 2, quote };
        return fake(request);
      }),
      /quote|blank/i,
    );
  }
});

test('catalog track executes independently', async () => {
  const calls: string[] = [];
  const result = await run(catalog, async (request) => {
    calls.push(request.operation);
    return fake(request);
  });
  assert.deepEqual(calls, ['product']);
  assert.match(JSON.stringify(result), /EDR/);
});

test('partial replay regenerates after interruption without repeating settled calls', async () => {
  const cache = new MemoryRunCache('replay');
  const calls: ModelRequest[] = [];
  await assert.rejects(
    run(
      procurement,
      async (request) => {
        calls.push(request);
        if (request.operation === 'tuple' && request.mode === 'functional-position') {
          throw new Error('simulated interruption');
        }
        return fake(request);
      },
      cache,
    ),
    /interruption/,
  );
  const completedKeys = new Set([...cache.entries.keys()]);
  assert.ok(completedKeys.size > 0);
  const resumed: ModelRequest[] = [];
  const result = await run(
    procurement,
    async (request) => {
      resumed.push(request);
      return fake(request);
    },
    new MemoryRunCache('replay', cache.entries),
  );
  assert.match(JSON.stringify(result), /Авторизация/);
  assert.ok(!resumed.some((request) => request.operation === 'tuple' && request.mode === 'lot'));
});

test('one exported Scheme callable serves multiple JS inputs with its configuration intact', async () => {
  const results: unknown[] = [];
  await withWorkflow(
    catalog,
    { capabilities: [procurementCapability], config: { workflowInput: job, executeModel: async (request: ModelRequest) => fake(request) } },
    async (fn) => {
      results.push(await fn(job.context));
      results.push(await fn({ ...job.context, revision: 'second-document' }));
    },
  );
  assert.match(JSON.stringify(results[0]), /doc-1/);
  assert.match(JSON.stringify(results[1]), /second-document/);
});

test('procurement routes named and functional positions in 1 tuple call per position', async () => {
  const calls: ModelRequest[] = [];
  const input = { ...job, software: [{ id: 'shield', name: 'Щит-Тест' }] };
  const result = await run(
    procurement,
    async (request) => {
      calls.push(request);
      if (request.operation === 'yesno' && request.context.position === 1) return { answer: 'yes', probability: 0.9 };
      if (request.operation === 'tuple' && request.mode === 'named-position') {
        return {
          ...emptyTuple(),
          productName: { value: 'Щит-Тест', quote: 'ПО' },
          quantity: { value: 10, quote: 'Количество 10' },
          requirements: [{ scope: 'product', text: 'EDR обязателен', quote: 'EDR обязателен' }],
        };
      }
      return fake(request);
    },
    undefined,
    input,
  );
  assert.match(JSON.stringify(result), /named-product/);
  assert.match(JSON.stringify(result), /shield/);
  assert.match(JSON.stringify(result), /outside-catalog/);
  assert.ok(!calls.some((r) => r.context.position === 1 && r.operation === 'tuple' && r.mode !== 'named-position'));
  assert.ok(calls.some((r) => r.context.position === 2 && r.operation === 'tuple' && r.mode === 'uncovered-position'));
});

test('per-field quote failure inside named-position tuple degrades only the broken slot while preserving Softline identity', async () => {
  const brokenJob = {
    ...job,
    context: { ...job.context, text: 'Одна позиция: Dr.Web Desktop 10 шт 45 000 ₽.' },
    software: [{ id: '4069', name: 'Dr.Web Desktop' }],
  };
  const result = (await run(
    procurement,
    async (request) => {
      if (request.operation === 'yesno') return { answer: 'yes', probability: 0.95 };
      if (request.operation === 'tuple' && request.mode === 'lot') {
        return { ...emptyTuple(), positionCount: { value: 1, quote: 'Одна позиция' } };
      }
      if (request.operation === 'tuple' && request.mode === 'named-position') {
        return {
          ...emptyTuple(),
          productName: { value: 'Dr.Web Desktop', quote: 'Dr.Web Desktop' },
          quantity: { value: 10, quote: '10 шт' },
          total: { value: { amount: 45000, currency: 'RUB' }, quote: 'выдуманная цитата цены' },
          requirements: [
            { scope: 'product', text: 'Битое требование', quote: 'выдуманное требование' },
            { scope: 'commercial', text: 'Valid req', quote: 'Dr.Web Desktop 10 шт' },
          ],
        };
      }
      return fake(request);
    },
    undefined,
    brokenJob,
  )) as {
    positions: Array<{
      route: string;
      status: string;
      identity: { matches: Array<{ id: string }> };
      metrics: { quantity: { value: number }; total: { value: unknown; quote: unknown } };
      extras: { requirements: Array<{ text: string }> };
      fieldErrors: string[];
    }>;
  };

  assert.equal(result.positions.length, 1);
  const pos = result.positions[0]!;
  assert.equal(pos.route, 'named-product');
  assert.equal(pos.status, 'needs-review');
  assert.deepEqual(pos.identity.matches.map((m) => m.id), ['4069']);
  assert.equal(pos.metrics.quantity.value, 10);
  assert.deepEqual(pos.metrics.total, { value: [], quote: [] });
  assert.equal(pos.extras.requirements.length, 1);
  assert.equal(pos.extras.requirements[0]?.text, 'Valid req');
  assert.ok(pos.fieldErrors.length >= 2);
});

test('typographic apostrophe normalization matches verbatim curly slice from document', async () => {
  const curlyJob = {
    ...job,
    context: { ...job.context, text: 'Позиция 1: Komplete 26 Collector’s Edition 1 шт.' },
    software: [],
  };
  const result = (await run(
    procurement,
    async (request) => {
      if (request.operation === 'yesno') return { answer: 'yes', probability: 0.9 };
      if (request.operation === 'tuple' && request.mode === 'lot') {
        return { ...emptyTuple(), positionCount: { value: 1, quote: 'Позиция 1' } };
      }
      if (request.operation === 'tuple' && request.mode === 'named-position') {
        return {
          ...emptyTuple(),
          productName: { value: "Komplete 26 Collector's Edition", quote: "Komplete 26 Collector's Edition" },
          quantity: { value: 1, quote: '1 шт' },
        };
      }
      return fake(request);
    },
    undefined,
    curlyJob,
  )) as { positions: Array<{ identity: { name: { value: string; quote: string } } }> };

  assert.equal(result.positions[0]?.identity.name.quote, 'Komplete 26 Collector’s Edition');
});

test('multi-category evaluation batches via Sage tags in a single call', async () => {
  const multiCatJob = {
    ...job,
    categories: [
      { id: 'os', description: 'ОС', features: [] },
      { id: 'av', description: 'Антивирус', features: [{ id: 'edr', question: 'EDR обязателен?', expected: true }] },
    ],
  };
  const calls: ModelRequest[] = [];
  const result = (await run(
    procurement,
    async (request) => {
      calls.push(request);
      if (request.operation === 'tags') {
        return {
          tags: [
            { id: 'os', applies: false, probability: 0.1 },
            { id: 'av', applies: true, probability: 0.9 },
          ],
        };
      }
      if (request.operation === 'tuple' && request.mode === 'lot') {
        return { ...emptyTuple(), positionCount: { value: 1, quote: 'Две позиции' } };
      }
      return fake(request);
    },
    undefined,
    multiCatJob,
  )) as { positions: Array<{ category: string; status: string }> };

  const tagCalls = calls.filter((c) => c.operation === 'tags');
  assert.equal(tagCalls.length, 1);
  assert.equal(result.positions[0]?.category, 'av');
  assert.equal(result.positions[0]?.status, 'pass');
});

test('uncertain routing preserves position and skips both downstream branches', async () => {
  const calls: ModelRequest[] = [];
  const result = await run(procurement, async (request) => {
    calls.push(request);
    if (request.operation === 'yesno') return { answer: 'unknown', probability: null };
    return fake(request);
  });
  assert.deepEqual(result, {
    revision: 'doc-1',
    requirements: [{ scope: 'supplier', text: 'Авторизация', quote: 'Нужна авторизация' }],
    positions: [1, 2].map((number) => ({ number, route: 'unknown', status: 'needs-review', identity: { route: 'unknown' } })),
  });
  assert.equal(calls.length, 3, '1 lot tuple + 2 routing yesno calls');
});

test('named requests with an empty catalog remain named and replay reuses decisions', async () => {
  const calls: ModelRequest[] = [];
  const execute: ExecuteModel = async (request) => {
    calls.push(request);
    if (request.operation === 'yesno') return { answer: 'yes', probability: 0.9 };
    if (request.operation === 'tuple' && request.mode === 'named-position') {
      return { ...emptyTuple(), productName: { value: 'ПО', quote: 'ПО' } };
    }
    return fake(request);
  };
  const cache = new MemoryRunCache('replay');
  const empty = await run(procurement, execute, cache);
  assert.match(JSON.stringify(empty), /named-product/);
  assert.ok(!calls.some((r) => r.operation === 'yesno' && r.question.startsWith('Обозначают ли')));
  const count = calls.length;
  assert.deepEqual(await run(procurement, execute, new MemoryRunCache('replay', cache.entries)), empty);
  assert.equal(calls.length, count);
  const populated = await run(procurement, execute, new MemoryRunCache('replay', cache.entries), {
    ...job,
    software: [{ id: 'new-product', name: 'Новое ПО' }],
  });
  assert.match(JSON.stringify(populated), /new-product/);
  assert.equal(calls.length, count + 2, 'catalog addition runs only the two new position comparisons');
});

test('parallel documents keep their contexts isolated in the exported workflow', async () => {
  const inputs = ['Первый', 'Второй', 'Третий'].map((text) => ({
    ...job,
    context: { ...job.context, text, revision: text },
  }));
  await withWorkflow(
    procurement,
    {
      capabilities: [procurementCapability],
      config: {
        workflowInput: job,
        executeModel: async (request: ModelRequest) => {
          if (request.operation === 'tuple') {
            return { ...emptyTuple(), positionCount: { value: 1, quote: request.context.text } };
          }
          return { answer: 'unknown', probability: null };
        },
      },
    },
    async (fn) => {
      const outputs = await Promise.all(inputs.map((input) => fn(input)));
      assert.deepEqual(
        outputs,
        inputs.map((input) => ({
          revision: input.context.revision,
          requirements: [],
          positions: [{ number: 1, route: 'unknown', status: 'needs-review', identity: { route: 'unknown' } }],
        })),
      );
    },
  );
});

test('default Arrival procurement uses hybrid through the exported callable, and explicit tags remains testable', async () => {
  const source = { text: 'Щит', revision: 'test', profile: 'hybrid-v1', position: 1 };
  const input = inputSchema.parse({
    context: source,
    software: [{ id: '000', name: 'Щит' }],
    categories: [],
    threshold: 0.5,
    maxPositions: 30,
    discoveryLimit: 8,
    extractUncovered: true,
  });
  const makeExecutor = (seenTagsContexts: string[]): ExecuteModel => async (r) => {
    if (r.operation === 'tags') {
      seenTagsContexts.push(r.context.text);
      return { tags: r.tags.map((t) => ({ id: t.id, applies: true, probability: 0.9 })) };
    }
    if (r.operation === 'yesno') return { answer: 'yes', probability: 0.9 };
    if (r.operation === 'tuple') {
      return {
        ...emptyTuple(),
        positionCount: { value: 1, quote: 'Щит' },
        productName: r.mode === 'named-position' ? { value: 'Щит', quote: 'Щит' } : { value: null, quote: null },
      };
    }
    throw Error(`Unexpected ${r.operation}`);
  };

  const hybridContexts: string[] = [];
  await withWorkflow(
    await loadProcurementProgram(),
    { capabilities: [procurementCapability], config: { workflowInput: input, executeModel: makeExecutor(hybridContexts) } },
    async (fn) => {
      const result = z
        .object({ positions: z.array(z.object({ route: z.literal('named-product'), identity: z.object({ matches: z.array(z.object({ id: z.string() })) }) })) })
        .parse(await fn(input));
      assert.equal(result.positions[0]?.identity.matches[0]?.id, '000');
    },
  );
  assert.ok(hybridContexts[0]?.startsWith('[Целевой продукт позиции]: "Щит"'));

  const tagsContexts: string[] = [];
  await withWorkflow(
    await loadProcurementProgram('tags'),
    { capabilities: [procurementCapability], config: { workflowInput: input, executeModel: makeExecutor(tagsContexts) } },
    async (fn) => {
      const result = z
        .object({ positions: z.array(z.object({ route: z.literal('named-product'), identity: z.object({ matches: z.array(z.object({ id: z.string() })) }) })) })
        .parse(await fn(input));
      assert.equal(result.positions[0]?.identity.matches[0]?.id, '000');
    },
  );
  assert.equal(tagsContexts[0], 'Щит');
});

test('Arrival choice branch exports a normal async callable and exposes search outcome', async () => {
  const source = { text: 'Нужна лицензия Щит.', revision: 'choice-test', profile: 'choice-v1', position: 1 };
  const program = await loadNamedProductProgram('choice');
  const input = inputSchema.parse({
    context: source,
    software: [
      { id: 'a', name: 'Щит' },
      { id: 'b', name: 'Другой продукт' },
    ],
    categories: [],
    threshold: 0.5,
    maxPositions: 30,
    discoveryLimit: 8,
    extractUncovered: true,
  });
  const execute: ExecuteModel = async (r) => {
    if (r.operation === 'extraction') return { value: 'Щит', quote: 'Щит' };
    if (r.operation === 'choice') {
      return {
        chosen: 'p0',
        probability: 0.9,
        abstained: false,
        probabilities: r.options.map((o) => ({ option: o.option, probability: 1 / r.options.length })),
      };
    }
    if (r.operation === 'yesno') {
      return r.question.startsWith('Есть') && !r.question.includes('"Щит"')
        ? { answer: 'no', probability: 0.1 }
        : { answer: 'yes', probability: 0.9 };
    }
    throw new Error('Unexpected operation');
  };
  await withWorkflow(program, { capabilities: [procurementCapability], config: { workflowInput: input, executeModel: execute } }, async (fn) => {
    const result = z
      .object({ 'search-status': z.string(), 'search-calls': z.number(), matches: z.array(z.object({ id: z.string() })) })
      .parse(await fn(input));
    assert.equal(result['search-status'], 'complete');
    assert.equal(result.matches.length, 1);
    assert.equal(result.matches[0].id, 'a');
    assert.equal(result['search-calls'], 4);
  });
});

test('per-position try/catch isolates quote contract errors and positions/plan truncates over maxPositions', async () => {
  const result = await run(
    procurement,
    async (request) => {
      if (request.operation === 'tuple' && request.mode === 'lot') {
        return { ...emptyTuple(), positionCount: { value: 4, quote: 'Две позиции' } };
      }
      if (request.operation === 'yesno' && request.question.startsWith('В этой позиции требуется конкретный')) {
        return { answer: 'no', probability: 0.1 };
      }
      if (request.operation === 'tuple' && request.context.position === 2) {
        throw new Error('Position quote absent from source');
      }
      return fake(request);
    },
    undefined,
    { ...job, maxPositions: 2 },
  );

  const parsed = z
    .object({
      budgetTruncated: z.boolean(),
      totalPositionsCount: z.number(),
      positions: z.array(z.object({ number: z.number(), status: z.string(), error: z.string().optional() })),
    })
    .parse(result);

  assert.equal(parsed.budgetTruncated, true);
  assert.equal(parsed.totalPositionsCount, 4);
  assert.equal(parsed.positions.length, 2);
  assert.equal(parsed.positions[0]?.status, 'pass');
  assert.equal(parsed.positions[1]?.status, 'failed');
  assert.match(parsed.positions[1]?.error ?? '', /Position quote absent from source/);
});
