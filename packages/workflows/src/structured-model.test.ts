import test from 'node:test';
import assert from 'node:assert/strict';
import { completeStructuredModel } from './structured-model.js';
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
        return Response.json({ choices: [{ message: { content: '{"result":{"value":12,"quote":"12 лицензий"}}' } }] });
      } });
      assert.deepEqual(result.value, { value: 12, quote: '12 лицензий' });
    }
  }
});
