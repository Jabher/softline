import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createOpenAiCompatibleModel } from './index.js';

test('OpenAI-compatible response is parsed and usage attributed', async () => {
  const model = createOpenAiCompatibleModel({ baseUrl: 'https://example.org/v1/', apiKey: 'test', model: 'qwen4-max', provider: 'qwen', fetchImpl: async () => Response.json({ choices: [{ message: { content: '{"done":true}' } }], usage: { prompt_tokens: 7, completion_tokens: 3 } }) });
  const result = await model.completeJson('prompt');
  assert.deepEqual(result.value, { done: true });
  assert.equal(result.usage.inputTokens, 7);
});
