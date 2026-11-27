import test from 'node:test';
import assert from 'node:assert/strict';
import { completeStructuredModel, type StructuredModelRequest } from './structured-model.js';

const request = {
  operation: 'extraction',
  context: { text: 'Нужно 12 лицензий.', position: 1, revision: 'r1', profile: 'test' },
  type: 'integer',
  question: 'Количество лицензий',
} as const;

function extractTaskPayload(userContent: string): { docPart: string; payload: Record<string, unknown> } {
  const marker = '\n\nЗадача:\n';
  const idx = userContent.indexOf(marker);
  assert.ok(idx > 0, 'Expected document prefix before Задача marker');
  return {
    docPart: userContent.slice(0, idx + marker.length),
    payload: JSON.parse(userContent.slice(idx + marker.length)) as Record<string, unknown>,
  };
}

test('configured Qwen model preserves strict schema at base and completion endpoints', async () => {
  for (const endpoint of ['https://example.test', 'https://example.test/v1/', 'https://example.test/v1/chat/completions']) {
    for (const model of ['qwen3.8-flash', 'qwen4-max']) {
      const result = await completeStructuredModel(request, {
        apiKey: 'test',
        endpoint,
        model,
        enableThinking: false,
        fetchImpl: async (url, init) => {
          assert.equal(String(url), 'https://example.test/v1/chat/completions');
          const body = JSON.parse(String(init?.body));
          assert.equal(body.model, model);
          assert.equal(body.enable_thinking, false);
          assert.equal(body.response_format.json_schema.strict, true);
          const alternatives = body.response_format.json_schema.schema.properties.result.anyOf;
          assert.deepEqual(alternatives[1], { type: 'null' });
          assert.equal(alternatives[0].properties.quote.minLength, 3);
          assert.equal(alternatives[0].properties.quote.pattern, '\\S');
          assert.deepEqual(alternatives[0].required, ['value', 'quote']);
          assert.doesNotMatch(body.messages[0].content, /позицию №/);
          assert.match(body.messages[0].content, /не короче 3 символов/);
          const { docPart, payload } = extractTaskPayload(body.messages[1].content);
          assert.match(docPart, /<document>\nНужно 12 лицензий\.\n<\/document>/);
          assert.match(String(payload.task), /не меньше 3 символов/);
          return Response.json({ choices: [{ message: { content: '{"result":{"value":12,"quote":"12 лицензий"}}' } }] });
        },
      });
      assert.deepEqual(result.value, { value: 12, quote: '12 лицензий' });
    }
  }
});

function complete(modelRequest: StructuredModelRequest, result: unknown, minQuoteLength?: number) {
  return completeStructuredModel(modelRequest, {
    apiKey: 'test',
    endpoint: 'https://example.test',
    model: 'test',
    ...(minQuoteLength === undefined ? {} : { minQuoteLength }),
    fetchImpl: async () => Response.json({ choices: [{ message: { content: JSON.stringify({ result }) } }] }),
  });
}

test('wire null preserves Arrival absence and discovery termination contracts', async () => {
  assert.deepEqual((await complete(request, null)).value, { value: null, quote: null });
  assert.deepEqual((await complete({ operation: 'position', context: request.context }, null)).value, []);
  assert.deepEqual(
    (await complete({ operation: 'discover', context: request.context, known: [], collected: [] }, null)).value,
    { kind: 'done', signal: 'agent__void' },
  );
  await assert.rejects(complete({ operation: 'product', context: request.context }, null), /Product knowledge unavailable/);
});

test('nonempty requirement wrappers decode into existing workflow values', async () => {
  const requirement = { scope: 'product', text: '12 лицензий', quote: '12 лицензий' };
  assert.deepEqual((await complete({ operation: 'position', context: request.context }, { requirements: [requirement] })).value, [
    requirement,
  ]);
  assert.deepEqual(
    (await complete({ operation: 'discover', context: request.context, known: [], collected: [] }, requirement)).value,
    { kind: 'requirement', requirement },
  );
});

test('provider schema violations fail locally instead of masquerading as absence', async () => {
  for (const quote of ['', 'П', 'ПО', '  ', '\n\t']) {
    await assert.rejects(complete(request, { value: 1, quote }));
    await assert.rejects(
      complete({ operation: 'position', context: request.context }, {
        requirements: [{ scope: 'product', text: 'Лицензия', quote }],
      }),
    );
    await assert.rejects(
      complete({ operation: 'discover', context: request.context, known: [], collected: [] }, {
        scope: 'product',
        text: 'Лицензия',
        quote,
      }),
    );
    await assert.rejects(
      complete({ operation: 'product', context: request.context }, {
        description: 'Защита',
        capabilities: [{ scope: 'product', text: 'Лицензия', quote }],
      }),
    );
  }
  await assert.rejects(complete(request, { value: null, quote: null }));
  await assert.rejects(complete({ operation: 'position', context: request.context }, { requirements: [] }));
  await assert.rejects(complete({ ...request, type: 'text' }, { value: ' ', quote: '12 лицензий' }));
  // Short value fields like "ПО" remain allowed when the supporting quote has >= 3 characters.
  assert.deepEqual(
    (await complete({ ...request, type: 'text' }, { value: 'ПО', quote: '12 лицензий' })).value,
    { value: 'ПО', quote: '12 лицензий' },
  );
});

test('1-character currency symbols like ₽ and units are accepted and normalized to RUB', async () => {
  const moneyReq = { ...request, type: 'money' } as const;
  const res = await complete(moneyReq, { value: { amount: 248790, currency: '₽' }, quote: '248 790,00 ₽' });
  assert.deepEqual(res.value, { value: { amount: 248790, currency: 'RUB' }, quote: '248 790,00 ₽' });
});

test('explicit minQuoteLength: 2 overrides default 3-char quote floor in schema, prompt, and validation', async () => {
  const res = await completeStructuredModel(request, {
    apiKey: 'test',
    endpoint: 'https://example.test',
    model: 'qwen3.8-flash',
    minQuoteLength: 2,
    fetchImpl: async (_, init) => {
      const body = JSON.parse(String(init?.body));
      const alternatives = body.response_format.json_schema.schema.properties.result.anyOf;
      assert.equal(alternatives[0].properties.quote.minLength, 2);
      assert.match(body.messages[0].content, /не короче 2 символов/);
      return Response.json({ choices: [{ message: { content: '{"result":{"value":1,"quote":"ПО"}}' } }] });
    },
  });
  assert.deepEqual(res.value, { value: 1, quote: 'ПО' });
  await assert.rejects(complete(request, { value: 1, quote: 'П' }, 2));
  await assert.rejects(complete(request, { value: 1, quote: 'ПО' }, 0), /positive integer/);
});

test('document prefix and system prompt are byte-identical across positions 0, 1, 2 and all tuple modes share one schema', async () => {
  const docText = 'Закупка ПО\nПозиция 1: Dr.Web 1 шт 45 000,00 ₽\nПозиция 2: Astra Linux 2 шт';
  const captured: { system: string; docPrefix: string; schema: unknown; schemaName: string; focus: unknown }[] = [];

  const modes = [
    { position: 0, mode: 'lot' },
    { position: 1, mode: 'named-position' },
    { position: 2, mode: 'named-position' },
    { position: 2, mode: 'functional-position' },
    { position: 2, mode: 'uncovered-position' },
  ] as const;

  for (const m of modes) {
    await completeStructuredModel(
      {
        operation: 'tuple',
        context: { text: docText, position: m.position, revision: 'rev-1', profile: 'v4' },
        mode: m.mode,
        known: m.mode === 'functional-position' ? ['Срок 12 мес'] : [],
        maxRequirements: 8,
      },
      {
        apiKey: 'test',
        endpoint: 'https://example.test',
        model: 'qwen4-max',
        promptProfile: 'literal-evidence-v2',
        enableThinking: false,
        fetchImpl: async (_, init) => {
          const body = JSON.parse(String(init?.body));
          const { docPart, payload } = extractTaskPayload(body.messages[1].content);
          captured.push({
            system: body.messages[0].content,
            docPrefix: docPart,
            schema: body.response_format.json_schema.schema,
            schemaName: body.response_format.json_schema.name,
            focus: payload.focus,
          });
          return Response.json({
            choices: [
              {
                finish_reason: 'stop',
                message: {
                  content: JSON.stringify({
                    result: {
                      positionCount: null,
                      productName: null,
                      quantity: null,
                      unit: null,
                      total: null,
                      licenseTerm: null,
                      supportTerm: null,
                      requirements: [],
                    },
                  }),
                },
              },
            ],
          });
        },
      },
    );
  }

  for (let i = 1; i < captured.length; i++) {
    assert.equal(captured[i].system, captured[0].system, 'system prompt must be static across all positions & modes');
    assert.equal(captured[i].docPrefix, captured[0].docPrefix, 'user document prefix must be byte-identical');
    assert.equal(captured[i].schemaName, 'forge_procurement_tuple');
    assert.deepEqual(captured[i].schema, captured[0].schema, 'tuple JSON schema must be invariant across modes');
  }
  assert.equal(captured[0].focus, 'Рассматривай весь документ.');
  assert.match(String(captured[1].focus), /позицию №1/);
  assert.match(String(captured[2].focus), /позицию №2/);
});

test('tuple decoding isolates individual field errors without discarding valid sibling fields', async () => {
  const emptyResult = {
    positionCount: null,
    productName: { value: 'Dr.Web Desktop Security Suite', quote: 'Dr.Web Desktop Security Suite' },
    quantity: { value: 10, quote: '10 шт' },
    unit: { value: 'шт', quote: '10 шт' },
    total: { value: { amount: 45000, currency: '₽' }, quote: '45 000 ₽' },
    licenseTerm: { value: '12 месяцев', quote: 'на 12 мес' }, // invalid ISO-8601 duration!
    supportTerm: null,
    requirements: [
      { scope: 'product', text: 'Электронная поставка', quote: 'Электронная поставка' },
      { scope: 'product', text: 'Битая цитата', quote: 'ПО' }, // quote too short (<3)!
      { scope: 'product', text: 'Электронная поставка', quote: 'Электронная поставка' }, // duplicate
    ],
  };
  const res = await complete(
    {
      operation: 'tuple',
      context: { text: 'Dr.Web Desktop Security Suite 10 шт 45 000 ₽ на 12 мес Электронная поставка', position: 1, revision: 'r1', profile: 'v4' },
      mode: 'named-position',
      known: [],
      maxRequirements: 8,
    },
    emptyResult,
  );
  const decoded = res.value as {
    productName: { value: unknown; quote: unknown };
    quantity: { value: unknown; quote: unknown };
    unit: { value: unknown; quote: unknown };
    total: { value: unknown; quote: unknown };
    licenseTerm: { value: unknown; quote: unknown };
    requirements: unknown[];
    fieldErrors: string[];
  };
  assert.deepEqual(decoded.productName, { value: 'Dr.Web Desktop Security Suite', quote: 'Dr.Web Desktop Security Suite' });
  assert.deepEqual(decoded.quantity, { value: 10, quote: '10 шт' });
  assert.deepEqual(decoded.unit, { value: 'шт', quote: '10 шт' });
  assert.deepEqual(decoded.total, { value: { amount: 45000, currency: 'RUB' }, quote: '45 000 ₽' });
  assert.deepEqual(decoded.licenseTerm, { value: null, quote: null });
  assert.equal(decoded.requirements.length, 1);
  assert.equal(decoded.fieldErrors.length, 2);
});

test('ISO-8601 durations and finish_reason validation still hold on extraction', async () => {
  for (const valid of ['P12M', 'P1Y6M', 'PT24H']) {
    const res = await complete({ ...request, type: 'duration' }, { value: valid, quote: '12 лицензий' });
    assert.deepEqual(res.value, { value: valid, quote: '12 лицензий' });
  }
  for (const invalid of ['P', 'PT', 'P123', 'P12MT', 'P9.9.9Y']) {
    await assert.rejects(complete({ ...request, type: 'duration' }, { value: invalid, quote: '12 лицензий' }));
  }
  await assert.rejects(
    completeStructuredModel(request, {
      apiKey: 'test',
      endpoint: 'https://example.test',
      model: 'qwen4-max',
      fetchImpl: async () =>
        Response.json({ choices: [{ finish_reason: 'length', message: { content: '{"result":{"value":12,"quote":"12 лицензий"}}' } }] }),
    }),
    /finished early: length/,
  );
});

test('thinking_object and json_object modes preserve static system+schema prefix for LongCat', async () => {
  const docText = 'Закупка ПО Dr.Web Desktop 10 шт';
  const systems: string[] = [];
  const docPrefixes: string[] = [];
  for (const pos of [0, 1] as const) {
    const res = await completeStructuredModel(
      {
        operation: 'tuple',
        context: { text: docText, position: pos, revision: 'lc1', profile: 'v4' },
        mode: pos === 0 ? 'lot' : 'named-position',
        known: [],
        maxRequirements: 8,
      },
      {
        apiKey: 'test',
        endpoint: 'https://example.test/openai/v1',
        model: 'LongCat-2.5',
        enableThinking: false,
        thinkingMode: 'thinking_object',
        responseFormatMode: 'json_object',
        promptProfile: 'literal-evidence-v2',
        fetchImpl: async (url, init) => {
          assert.equal(String(url), 'https://example.test/openai/v1/chat/completions');
          const body = JSON.parse(String(init?.body));
          assert.deepEqual(body.thinking, { type: 'disabled' });
          assert.equal(body.enable_thinking, undefined);
          assert.deepEqual(body.response_format, { type: 'json_object' });
          assert.match(body.messages[0].content, /JSON Schema ответа:/);
          systems.push(body.messages[0].content);
          docPrefixes.push(extractTaskPayload(body.messages[1].content).docPart);
          return Response.json({
            choices: [
              {
                finish_reason: 'stop',
                message: {
                  content: JSON.stringify({
                    result: {
                      positionCount: pos === 0 ? { value: 1, quote: 'Dr.Web Desktop' } : null,
                      productName: pos === 1 ? { value: 'Dr.Web Desktop', quote: 'Dr.Web Desktop' } : null,
                      quantity: null,
                      unit: null,
                      total: null,
                      licenseTerm: null,
                      supportTerm: null,
                      requirements: [],
                    },
                  }),
                },
              },
            ],
          });
        },
      },
    );
    assert.ok(res.value);
  }
  assert.equal(systems[0], systems[1]);
  assert.equal(docPrefixes[0], docPrefixes[1]);
});
