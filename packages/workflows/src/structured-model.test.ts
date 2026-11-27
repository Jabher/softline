import test from 'node:test';
import assert from 'node:assert/strict';
import { completeStructuredModel, type StructuredModelRequest } from './structured-model.js';
const request = { operation: 'extraction', context: { text: 'Нужно 12 лицензий.', position: 1, revision: 'r1', profile: 'test' }, type: 'integer', question: 'Количество лицензий' } as const;

test('configured Qwen model preserves strict schema at base and completion endpoints', async () => {
  for (const endpoint of ['https://example.test', 'https://example.test/v1/', 'https://example.test/v1/chat/completions']) {
    for (const model of ['qwen3.8-flash', 'qwen4-max']) {
      const result = await completeStructuredModel(request, { apiKey: 'test', endpoint, model, enableThinking: false, fetchImpl: async (url, init) => {
        assert.equal(String(url), 'https://example.test/v1/chat/completions');
        const body = JSON.parse(String(init?.body));
        assert.equal(body.model, model);
        assert.equal(body.enable_thinking, false);
        assert.equal(body.response_format.json_schema.strict, true);
        const alternatives = body.response_format.json_schema.schema.properties.result.anyOf;
        assert.deepEqual(alternatives[1], { type: 'null' });
        assert.equal(alternatives[0].properties.quote.minLength, 2);
        assert.equal(alternatives[0].properties.quote.pattern, '\\S');
        assert.deepEqual(alternatives[0].required, ['value', 'quote']);
        return Response.json({ choices: [{ message: { content: '{"result":{"value":12,"quote":"12 лицензий"}}' } }] });
      } });
      assert.deepEqual(result.value, { value: 12, quote: '12 лицензий' });
    }
  }
});

function complete(modelRequest: StructuredModelRequest, result: unknown) {
  return completeStructuredModel(modelRequest, {
    apiKey: 'test', endpoint: 'https://example.test', model: 'test',
    fetchImpl: async () => Response.json({ choices: [{ message: { content: JSON.stringify({ result }) } }] }),
  });
}

test('wire null preserves Arrival absence and discovery termination contracts', async () => {
  assert.deepEqual((await complete(request, null)).value, { value: null, quote: null });
  assert.deepEqual((await complete({ operation: 'position', context: request.context }, null)).value, []);
  assert.deepEqual((await complete({ operation: 'discover', context: request.context, known: [], collected: [] }, null)).value,
    { kind: 'done', signal: 'agent__void' });
  await assert.rejects(complete({ operation: 'product', context: request.context }, null), /Product knowledge unavailable/);
});

test('nonempty requirement wrappers decode into existing workflow values', async () => {
  const requirement = { scope: 'product', text: '12 лицензий', quote: '12 лицензий' };
  assert.deepEqual((await complete({ operation: 'position', context: request.context }, { requirements: [requirement] })).value, [requirement]);
  assert.deepEqual((await complete({ operation: 'discover', context: request.context, known: [], collected: [] }, requirement)).value,
    { kind: 'requirement', requirement });
});

test('provider schema violations fail locally instead of masquerading as absence', async () => {
  for (const quote of ['', 'П', '  ', '\n\t']) {
    await assert.rejects(complete(request, { value: 1, quote }));
    await assert.rejects(complete({ operation: 'position', context: request.context }, {
      requirements: [{ scope: 'product', text: 'Лицензия', quote }],
    }));
  }
  await assert.rejects(complete(request, { value: null, quote: null }));
  await assert.rejects(complete({ operation: 'position', context: request.context }, { requirements: [] }));
  await assert.rejects(complete({ ...request, type: 'text' }, { value: ' ', quote: '12 лицензий' }));
});
