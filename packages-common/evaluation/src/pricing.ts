export type CommercialEstimate = {
  currency: 'USD' | 'RUB';
  inputPer1M: number;
  cachedInputPer1M: number;
  outputPer1M: number;
  note: string;
};

export type ModelPricing = {
  modelId: string;
  provider: string;
  currency: 'USD' | 'RUB';
  inputPer1M: number;
  cachedInputPer1M: number;
  outputPer1M: number;
  /** True when prompt_tokens includes cached_tokens (DashScope / OpenRouter). False on Cloud.ru GigaChat-4 where prompt_tokens excludes cached_tokens. */
  cachedTokensIncludedInPrompt: boolean;
  promoFree?: boolean;
  commercialEstimate?: CommercialEstimate;
  asOf: string;
  source: string;
};

const QWEN4_MAX_PRICING: ModelPricing = {
  modelId: 'qwen4-max',
  provider: 'Alibaba Cloud Model Studio (DashScope Intl)',
  currency: 'USD',
  inputPer1M: 1.5,
  cachedInputPer1M: 0.075,
  outputPer1M: 4.5,
  cachedTokensIncludedInPrompt: true,
  asOf: '2026-11-27',
  source:
    'Alibaba Cloud Model Studio International (Singapore) public pay-as-you-go tariff (used via subscription key; cost estimated from public rates)',
};

const QWEN38_FLASH_PRICING: ModelPricing = {
  modelId: 'qwen3.8-flash',
  provider: 'Alibaba Cloud Model Studio (DashScope Intl)',
  currency: 'USD',
  inputPer1M: 0.1,
  cachedInputPer1M: 0.01,
  outputPer1M: 0.4,
  cachedTokensIncludedInPrompt: true,
  asOf: '2026-11-27',
  source: 'Alibaba Cloud Model Studio International reference tariff',
};

const GIGACHAT4_PRICING: ModelPricing = {
  modelId: 'GigaChat/GigaChat-4-708B-A41',
  provider: 'Cloud.ru Evolution Foundation Models',
  currency: 'RUB',
  inputPer1M: 0,
  cachedInputPer1M: 0,
  outputPer1M: 0,
  cachedTokensIncludedInPrompt: false,
  promoFree: true,
  commercialEstimate: {
    currency: 'RUB',
    inputPer1M: 96.22,
    cachedInputPer1M: 96.22,
    outputPer1M: 288.6,
    note: 'Cloud.ru Evolution Foundation Models commercial reference (GigaChat 3.5 Ultra 432B tariff; GigaChat-4-708B currently in 0 RUB launch promo)',
  },
  asOf: '2026-11-27',
  source: 'Cloud.ru Evolution Foundation Models public pricing (launch promo 0 RUB + commercial reference)',
};

const SAGE_PRICING: ModelPricing = {
  modelId: 'sage',
  provider: 'Levanto Labs (Sage /decide)',
  currency: 'USD',
  inputPer1M: 0.05,
  cachedInputPer1M: 0.05,
  outputPer1M: 1.0,
  cachedTokensIncludedInPrompt: true,
  asOf: '2026-11-27',
  source:
    'Levanto Labs / Sage2 public tier upper bound ($0.038-$0.05/1M billed input; $1.00/1M output, 0 output tokens for yesno/tags/choice)',
};

const SCHEMATRON_TURBO_PRICING: ModelPricing = {
  modelId: 'inference-net/schematron-v2-turbo',
  provider: 'OpenRouter (Inference.net)',
  currency: 'USD',
  inputPer1M: 0.03,
  cachedInputPer1M: 0.03,
  outputPer1M: 0.15,
  cachedTokensIncludedInPrompt: true,
  asOf: '2026-11-27',
  source: 'OpenRouter live /api/v1/models tariff',
};

const SCHEMATRON_SMALL_PRICING: ModelPricing = {
  modelId: 'inference-net/schematron-v2-small',
  provider: 'OpenRouter (Inference.net)',
  currency: 'USD',
  inputPer1M: 0.05,
  cachedInputPer1M: 0.05,
  outputPer1M: 0.23,
  cachedTokensIncludedInPrompt: true,
  asOf: '2026-11-27',
  source: 'OpenRouter live /api/v1/models tariff',
};

const LONGCAT_25_PRICING: ModelPricing = {
  modelId: 'LongCat-2.5',
  provider: 'Meituan LongCat API',
  currency: 'USD',
  inputPer1M: 0.3,
  cachedInputPer1M: 0.006,
  outputPer1M: 1.2,
  cachedTokensIncludedInPrompt: true,
  asOf: '2026-11-27',
  source: 'LongCat API Platform public pay-as-you-go tariff ($0.30/1M in, $0.006/1M cached, $1.20/1M out)',
};

export const DEFAULT_USD_TO_RUB = 100;

export const PUBLIC_MODEL_PRICING: Readonly<Record<string, ModelPricing>> = {
  'qwen4-max': QWEN4_MAX_PRICING,
  'qwen4-max-nothink': QWEN4_MAX_PRICING,
  'qwen/qwen4-max': QWEN4_MAX_PRICING,
  'qwen3.8-flash': QWEN38_FLASH_PRICING,
  'qwen3.8-flash-nothink': QWEN38_FLASH_PRICING,
  'GigaChat/GigaChat-4-708B-A41': GIGACHAT4_PRICING,
  'cloudru-gigachat4': GIGACHAT4_PRICING,
  gigachat4: GIGACHAT4_PRICING,
  sage: SAGE_PRICING,
  'levanto-sage': SAGE_PRICING,
  'sage-decide': SAGE_PRICING,
  'inference-net/schematron-v2-turbo': SCHEMATRON_TURBO_PRICING,
  'inference-net/schematron-v2-small': SCHEMATRON_SMALL_PRICING,
  'LongCat-2.5': LONGCAT_25_PRICING,
  'LongCat-2.5-Preview': LONGCAT_25_PRICING,
  'LongCat-2.0': LONGCAT_25_PRICING,
};

export function resolveModelPricing(modelId: string): ModelPricing | null {
  return PUBLIC_MODEL_PRICING[modelId] ?? null;
}
