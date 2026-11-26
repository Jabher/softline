import { SageSDK } from 'sage-sdk';
import { z } from 'zod';

export type ModelUsage = { inputTokens: number | null; outputTokens: number | null; provider: string; model: string };
export type JsonCompletion = { value: unknown; usage: ModelUsage };
export interface JsonModel { completeJson(prompt: string, signal?: AbortSignal): Promise<JsonCompletion> }
export interface SageDecision { yesNo(document: string, question: string): Promise<'yes' | 'no' | null>; choose(document: string, question: string, options: readonly string[]): Promise<string | null> }

const completionSchema = z.object({ choices: z.array(z.object({ message: z.object({ content: z.string().nullable() }) })).min(1), usage: z.object({ prompt_tokens: z.number().int().optional(), completion_tokens: z.number().int().optional() }).optional() });

export function createOpenAiCompatibleModel(config: { baseUrl: string; apiKey: string; model: string; provider: 'qwen' | 'gigachat'; fetchImpl?: typeof fetch; jsonMode?: boolean; timeoutMs?: number }): JsonModel {
  if (!config.apiKey || !config.model) throw new Error('Model API key and model ID are required');
  const timeoutMs = config.timeoutMs ?? 120_000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120_000) throw new Error('Invalid model timeout');
  const endpoint = new URL('chat/completions', config.baseUrl.endsWith('/') ? config.baseUrl : `${config.baseUrl}/`).href;
  return { async completeJson(prompt, signal) {
    const response = await (config.fetchImpl ?? fetch)(endpoint, { method: 'POST', headers: { authorization: `Bearer ${config.apiKey}`, 'content-type': 'application/json' }, body: JSON.stringify({ model: config.model, messages: [{ role: 'user', content: prompt }], ...(config.jsonMode ? { response_format: { type: 'json_object' } } : {}) }), signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs) });
    if (!response.ok) throw new Error(`${config.provider} HTTP ${response.status}`);
    const parsed = completionSchema.parse(await response.json());
    const content = parsed.choices[0]?.message.content;
    if (!content) throw new Error(`${config.provider} returned empty content`);
    let value: unknown;
    try { value = JSON.parse(content); } catch { throw new Error(`${config.provider} returned invalid JSON`); }
    return { value, usage: { provider: config.provider, model: config.model, inputTokens: parsed.usage?.prompt_tokens ?? null, outputTokens: parsed.usage?.completion_tokens ?? null } };
  } };
}

/** Uses the same SageSDK sageAnswer(document).yesOrNo/choose verbs as the local Inhuman capability. */
export function createSageDecision(config: { apiKey: string; fetchImpl?: typeof fetch }): SageDecision {
  if (!config.apiKey) throw new Error('Sage API key is required');
  const sdk = new SageSDK(config.fetchImpl ? { apiKey: config.apiKey, fetch: config.fetchImpl } : { apiKey: config.apiKey });
  return {
    async yesNo(document, question) {
      const answer: unknown = await sdk.sageAnswer(document).yesOrNo(question);
      return z.union([z.literal('yes'), z.literal('no'), z.null()]).parse(answer);
    },
    async choose(document, question, options) {
      if (options.length === 0) throw new Error('Sage choose requires options');
      const answer: unknown = await sdk.sageAnswer(document).choose(question, options.map((option) => ({ option })));
      const selected = z.string().nullable().parse(answer);
      if (selected !== null && !options.includes(selected)) throw new Error('Sage chose an option outside the request');
      return selected;
    },
  };
}
