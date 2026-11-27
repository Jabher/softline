import test from 'node:test';
import assert from 'node:assert/strict';
import { completeGigaChat } from './gigachat.js';
const context = { text: '12 месяцев', position: 1, revision: 'v1', profile: 'gigachat-extract-v2' };
test('extraction uses strict JSON Schema and validates structured duration', async () => {
  const result = await completeGigaChat({ operation: 'extraction', context, type: 'duration', question: 'Срок лицензии' }, {
    apiKey: 'test', fetchImpl: async (_url, init) => {
      assert.equal(String(_url), 'https://foundation-models.api.cloud.ru/v1/chat/completions');
      assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer test');
      const body = JSON.parse(String(init?.body));
      assert.equal(body.model, 'GigaChat/GigaChat-4-708B-A41');
      assert.equal(body.response_format.type, "json_schema");
      assert.equal(body.response_format.json_schema.strict, true);
      return Response.json({ choices: [{ message: { content: JSON.stringify({ result: { value: 'P12M', quote: '12 месяцев' } }) } }] });
    },
  });
  assert.deepEqual(result.value, { value: 'P12M', quote: '12 месяцев' });
});
test('malformed typed output is rejected even if provider returns HTTP 200', async () => {
  await assert.rejects(completeGigaChat({ operation: 'extraction', context, type: 'integer', question: 'Количество' }, {
    apiKey: 'test', fetchImpl: async () => Response.json({ choices: [{ message: { content: '{"result":{"value":"twelve","quote":"12"}}' } }] }),
  }));
});
