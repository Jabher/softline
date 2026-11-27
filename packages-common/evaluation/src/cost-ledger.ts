import {
  DEFAULT_USD_TO_RUB,
  resolveModelPricing,
  type ModelPricing,
} from './pricing.js';

export type NormalizedUsage = {
  known: boolean;
  uncachedInputTokens: number;
  cachedInputTokens: number;
  totalInputTokens: number;
  outputTokens: number;
};

export type CallCost = {
  costUsd: number | null;
  costRub: number | null;
  commercialEstimateUsd: number | null;
  commercialEstimateRub: number | null;
  pricingKnown: boolean;
};

export type CostLedgerRecordInput = {
  model: string;
  operation: string;
  rawUsage: unknown;
  cachedReplay?: boolean;
  elapsedMs?: number | null;
  documentId?: string | null;
};

export type BucketSummary = {
  calls: number;
  liveCalls: number;
  cacheReplayCalls: number;
  unknownUsageCalls: number;
  unknownPricingCalls: number;
  uncachedInputTokens: number;
  cachedInputTokens: number;
  totalInputTokens: number;
  outputTokens: number;
  costUsd: number;
  costRub: number;
  commercialEstimateUsd: number;
  commercialEstimateRub: number;
  avgMs: number | null;
  p50Ms: number | null;
  p95Ms: number | null;
};

export type DocumentCostSummary = {
  calls: number;
  liveCalls: number;
  cacheReplayCalls: number;
  uncachedInputTokens: number;
  cachedInputTokens: number;
  totalInputTokens: number;
  outputTokens: number;
  costUsd: number;
  costRub: number;
  commercialEstimateRub: number;
  byModel: Record<
    string,
    {
      calls: number;
      totalInputTokens: number;
      outputTokens: number;
      costUsd: number;
      costRub: number;
      commercialEstimateRub: number;
    }
  >;
};

export type CostLedgerSummary = {
  usdToRub: number;
  documentCount: number | null;
  pricingTableUsed: ModelPricing[];
  totals: BucketSummary & {
    avgCostUsdPerDoc: number | null;
    avgCostRubPerDoc: number | null;
    avgCommercialEstimateRubPerDoc: number | null;
  };
  byModel: Record<string, BucketSummary>;
  byOperation: Record<string, BucketSummary>;
  byModelOperation: Record<string, BucketSummary>;
  byDocument: Record<string, DocumentCostSummary>;
};

function isFiniteNonNeg(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function normalizeProviderUsage(
  modelId: string,
  rawUsage: unknown,
): NormalizedUsage {
  const usage = asRecord(rawUsage);
  if (!usage) {
    return {
      known: false,
      uncachedInputTokens: 0,
      cachedInputTokens: 0,
      totalInputTokens: 0,
      outputTokens: 0,
    };
  }

  // Levanto Sage format: { billed_input_tokens, rendered_tokens, input_tokens, output_tokens }
  if (
    isFiniteNonNeg(usage.billed_input_tokens) ||
    isFiniteNonNeg(usage.rendered_tokens) ||
    isFiniteNonNeg(usage.input_tokens)
  ) {
    const input = isFiniteNonNeg(usage.billed_input_tokens)
      ? usage.billed_input_tokens
      : isFiniteNonNeg(usage.input_tokens)
        ? usage.input_tokens
        : (usage.rendered_tokens as number);
    const output = isFiniteNonNeg(usage.output_tokens) ? usage.output_tokens : 0;
    return {
      known: true,
      uncachedInputTokens: input,
      cachedInputTokens: 0,
      totalInputTokens: input,
      outputTokens: output,
    };
  }

  // OpenAI / DashScope / Cloud.ru / OpenRouter format
  const promptTokens = usage.prompt_tokens;
  const completionTokens = usage.completion_tokens;
  if (!isFiniteNonNeg(promptTokens) && !isFiniteNonNeg(completionTokens)) {
    return {
      known: false,
      uncachedInputTokens: 0,
      cachedInputTokens: 0,
      totalInputTokens: 0,
      outputTokens: 0,
    };
  }

  const prompt = isFiniteNonNeg(promptTokens) ? promptTokens : 0;
  const output = isFiniteNonNeg(completionTokens) ? completionTokens : 0;
  const promptDetails = asRecord(usage.prompt_tokens_details);
  const cached = isFiniteNonNeg(promptDetails?.cached_tokens)
    ? promptDetails.cached_tokens
    : 0;

  const pricing = resolveModelPricing(modelId);
  const cachedIncluded = pricing?.cachedTokensIncludedInPrompt ?? true;

  // Cloud.ru GigaChat-4 (cachedTokensIncludedInPrompt === false) reports uncached tokens in prompt_tokens
  // and cache hits separately in prompt_tokens_details.cached_tokens (so cached can exceed prompt).
  if (!cachedIncluded || cached > prompt) {
    return {
      known: true,
      uncachedInputTokens: prompt,
      cachedInputTokens: cached,
      totalInputTokens: prompt + cached,
      outputTokens: output,
    };
  }

  const uncached = Math.max(0, prompt - cached);
  return {
    known: true,
    uncachedInputTokens: uncached,
    cachedInputTokens: cached,
    totalInputTokens: prompt,
    outputTokens: output,
  };
}

function priceFromRates(
  usage: NormalizedUsage,
  rates: {
    currency: 'USD' | 'RUB';
    inputPer1M: number;
    cachedInputPer1M: number;
    outputPer1M: number;
  },
  usdToRub: number,
): { usd: number; rub: number } {
  const nativeAmount =
    (usage.uncachedInputTokens * rates.inputPer1M +
      usage.cachedInputTokens * rates.cachedInputPer1M +
      usage.outputTokens * rates.outputPer1M) /
    1_000_000;
  if (rates.currency === 'USD') {
    return { usd: nativeAmount, rub: nativeAmount * usdToRub };
  }
  return { usd: nativeAmount / usdToRub, rub: nativeAmount };
}

export function calculateCallCost(
  modelId: string,
  normalizedUsage: NormalizedUsage,
  usdToRub: number = DEFAULT_USD_TO_RUB,
): CallCost {
  const pricing = resolveModelPricing(modelId);
  if (!pricing || !normalizedUsage.known) {
    return {
      costUsd: null,
      costRub: null,
      commercialEstimateUsd: null,
      commercialEstimateRub: null,
      pricingKnown: Boolean(pricing),
    };
  }

  const primary = priceFromRates(normalizedUsage, pricing, usdToRub);
  const commercial = pricing.commercialEstimate
    ? priceFromRates(normalizedUsage, pricing.commercialEstimate, usdToRub)
    : primary;

  return {
    costUsd: primary.usd,
    costRub: primary.rub,
    commercialEstimateUsd: commercial.usd,
    commercialEstimateRub: commercial.rub,
    pricingKnown: true,
  };
}

type MutableBucket = Omit<BucketSummary, 'avgMs' | 'p50Ms' | 'p95Ms'> & {
  latenciesMs: number[];
};

function createMutableBucket(): MutableBucket {
  return {
    calls: 0,
    liveCalls: 0,
    cacheReplayCalls: 0,
    unknownUsageCalls: 0,
    unknownPricingCalls: 0,
    uncachedInputTokens: 0,
    cachedInputTokens: 0,
    totalInputTokens: 0,
    outputTokens: 0,
    costUsd: 0,
    costRub: 0,
    commercialEstimateUsd: 0,
    commercialEstimateRub: 0,
    latenciesMs: [],
  };
}

function percentile(sorted: readonly number[], p: number): number | null {
  if (!sorted.length) return null;
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil(sorted.length * p) - 1),
  );
  return sorted[idx] ?? null;
}

function finalizeBucket(b: MutableBucket): BucketSummary {
  const sorted = [...b.latenciesMs].sort((a, z) => a - z);
  const avgMs = sorted.length
    ? Math.round(sorted.reduce((s, v) => s + v, 0) / sorted.length)
    : null;
  return {
    calls: b.calls,
    liveCalls: b.liveCalls,
    cacheReplayCalls: b.cacheReplayCalls,
    unknownUsageCalls: b.unknownUsageCalls,
    unknownPricingCalls: b.unknownPricingCalls,
    uncachedInputTokens: b.uncachedInputTokens,
    cachedInputTokens: b.cachedInputTokens,
    totalInputTokens: b.totalInputTokens,
    outputTokens: b.outputTokens,
    costUsd: b.costUsd,
    costRub: b.costRub,
    commercialEstimateUsd: b.commercialEstimateUsd,
    commercialEstimateRub: b.commercialEstimateRub,
    avgMs,
    p50Ms: percentile(sorted, 0.5),
    p95Ms: percentile(sorted, 0.95),
  };
}

function addToBucket(
  b: MutableBucket,
  usage: NormalizedUsage,
  cost: CallCost,
  cachedReplay: boolean,
  elapsedMs: number | null,
): void {
  b.calls++;
  if (cachedReplay) b.cacheReplayCalls++;
  else b.liveCalls++;
  if (!usage.known) b.unknownUsageCalls++;
  if (!cost.pricingKnown) b.unknownPricingCalls++;
  b.uncachedInputTokens += usage.uncachedInputTokens;
  b.cachedInputTokens += usage.cachedInputTokens;
  b.totalInputTokens += usage.totalInputTokens;
  b.outputTokens += usage.outputTokens;
  b.costUsd += cost.costUsd ?? 0;
  b.costRub += cost.costRub ?? 0;
  b.commercialEstimateUsd += cost.commercialEstimateUsd ?? 0;
  b.commercialEstimateRub += cost.commercialEstimateRub ?? 0;
  if (isFiniteNonNeg(elapsedMs)) b.latenciesMs.push(elapsedMs);
}

export class CostLedger {
  readonly usdToRub: number;
  private readonly totalsBucket = createMutableBucket();
  private readonly modelBuckets = new Map<string, MutableBucket>();
  private readonly opBuckets = new Map<string, MutableBucket>();
  private readonly modelOpBuckets = new Map<string, MutableBucket>();
  private readonly docSummaries = new Map<string, DocumentCostSummary>();
  private readonly pricingUsed = new Map<string, ModelPricing>();

  constructor({ usdToRub = DEFAULT_USD_TO_RUB }: { usdToRub?: number } = {}) {
    if (!Number.isFinite(usdToRub) || usdToRub <= 0) {
      throw new Error('usdToRub must be a positive finite number');
    }
    this.usdToRub = usdToRub;
  }

  record(input: CostLedgerRecordInput): { usage: NormalizedUsage; cost: CallCost } {
    const pricing = resolveModelPricing(input.model);
    const canonicalModel = pricing?.modelId ?? input.model;
    if (pricing) this.pricingUsed.set(pricing.modelId, pricing);

    const usage = normalizeProviderUsage(canonicalModel, input.rawUsage);
    const cost = calculateCallCost(canonicalModel, usage, this.usdToRub);
    const cachedReplay = Boolean(input.cachedReplay);
    const elapsedMs = input.elapsedMs ?? null;

    addToBucket(this.totalsBucket, usage, cost, cachedReplay, elapsedMs);

    const getBucket = (map: Map<string, MutableBucket>, key: string) => {
      let b = map.get(key);
      if (!b) {
        b = createMutableBucket();
        map.set(key, b);
      }
      return b;
    };

    addToBucket(getBucket(this.modelBuckets, canonicalModel), usage, cost, cachedReplay, elapsedMs);
    addToBucket(getBucket(this.opBuckets, input.operation), usage, cost, cachedReplay, elapsedMs);
    addToBucket(
      getBucket(this.modelOpBuckets, `${canonicalModel} :: ${input.operation}`),
      usage,
      cost,
      cachedReplay,
      elapsedMs,
    );

    if (input.documentId) {
      let doc = this.docSummaries.get(input.documentId);
      if (!doc) {
        doc = {
          calls: 0,
          liveCalls: 0,
          cacheReplayCalls: 0,
          uncachedInputTokens: 0,
          cachedInputTokens: 0,
          totalInputTokens: 0,
          outputTokens: 0,
          costUsd: 0,
          costRub: 0,
          commercialEstimateRub: 0,
          byModel: {},
        };
        this.docSummaries.set(input.documentId, doc);
      }
      doc.calls++;
      if (cachedReplay) doc.cacheReplayCalls++;
      else doc.liveCalls++;
      doc.uncachedInputTokens += usage.uncachedInputTokens;
      doc.cachedInputTokens += usage.cachedInputTokens;
      doc.totalInputTokens += usage.totalInputTokens;
      doc.outputTokens += usage.outputTokens;
      doc.costUsd += cost.costUsd ?? 0;
      doc.costRub += cost.costRub ?? 0;
      doc.commercialEstimateRub += cost.commercialEstimateRub ?? 0;

      const dm = (doc.byModel[canonicalModel] ??= {
        calls: 0,
        totalInputTokens: 0,
        outputTokens: 0,
        costUsd: 0,
        costRub: 0,
        commercialEstimateRub: 0,
      });
      dm.calls++;
      dm.totalInputTokens += usage.totalInputTokens;
      dm.outputTokens += usage.outputTokens;
      dm.costUsd += cost.costUsd ?? 0;
      dm.costRub += cost.costRub ?? 0;
      dm.commercialEstimateRub += cost.commercialEstimateRub ?? 0;
    }

    return { usage, cost };
  }

  summarize(documentCount?: number): CostLedgerSummary {
    const totals = finalizeBucket(this.totalsBucket);
    const docs = documentCount ?? (this.docSummaries.size > 0 ? this.docSummaries.size : null);
    const div = (num: number) => (docs && docs > 0 ? num / docs : null);

    return {
      usdToRub: this.usdToRub,
      documentCount: docs,
      pricingTableUsed: [...this.pricingUsed.values()],
      totals: {
        ...totals,
        avgCostUsdPerDoc: div(totals.costUsd),
        avgCostRubPerDoc: div(totals.costRub),
        avgCommercialEstimateRubPerDoc: div(totals.commercialEstimateRub),
      },
      byModel: Object.fromEntries(
        [...this.modelBuckets.entries()].map(([k, b]) => [k, finalizeBucket(b)]),
      ),
      byOperation: Object.fromEntries(
        [...this.opBuckets.entries()].map(([k, b]) => [k, finalizeBucket(b)]),
      ),
      byModelOperation: Object.fromEntries(
        [...this.modelOpBuckets.entries()].map(([k, b]) => [k, finalizeBucket(b)]),
      ),
      byDocument: Object.fromEntries(this.docSummaries.entries()),
    };
  }
}

const fmtInt = (n: number) => Math.round(n).toLocaleString('en-US');
const fmtUsd = (n: number | null) => (n === null ? '—' : `$${n.toFixed(4)}`);
const fmtRub = (n: number | null) => (n === null ? '—' : `${n.toFixed(2)} ₽`);
const fmtCachePct = (cached: number, total: number) =>
  total > 0 ? `${((cached / total) * 100).toFixed(1)}%` : '—';

export function formatCostLedgerMarkdown(summary: CostLedgerSummary): string {
  const t = summary.totals;
  const lines: string[] = [
    `### Сводка токенов и стоимости (курс 1 USD = ${summary.usdToRub} ₽)`,
    '',
    '| Метрика | Значение |',
    '| --- | ---: |',
    `| Всего вызовов API (live / из кэша) | ${fmtInt(t.calls)} (${fmtInt(t.liveCalls)} / ${fmtInt(t.cacheReplayCalls)}) |`,
    `| Вход без кэша | ${fmtInt(t.uncachedInputTokens)} tok |`,
    `| Вход из кэша (KV Cache Hit %) | ${fmtInt(t.cachedInputTokens)} tok (${fmtCachePct(t.cachedInputTokens, t.totalInputTokens)}) |`,
    `| Вход всего | ${fmtInt(t.totalInputTokens)} tok |`,
    `| Выход всего | ${fmtInt(t.outputTokens)} tok |`,
    `| Стоимость (публичные тарифы / промо) | ${fmtUsd(t.costUsd)} / ${fmtRub(t.costRub)} |`,
    `| Коммерческая оценка (без промо 0 ₽) | ${fmtRub(t.commercialEstimateRub)} |`,
  ];

  if (summary.documentCount && summary.documentCount > 0) {
    lines.push(
      `| Средняя стоимость на 1 закупку (${summary.documentCount} шт.) | ${fmtUsd(t.avgCostUsdPerDoc)} / ${fmtRub(t.avgCostRubPerDoc)} (комм.: ${fmtRub(t.avgCommercialEstimateRubPerDoc)}) |`,
    );
  }
  if (t.unknownUsageCalls > 0 || t.unknownPricingCalls > 0) {
    lines.push(
      `| Вызовы без usage / без тарифа | ${t.unknownUsageCalls} / ${t.unknownPricingCalls} |`,
    );
  }

  lines.push(
    '',
    '#### Разбивка по моделям',
    '',
    '| Модель | Вызовы (live/кэш) | Вход без кэша | Вход кэш | KV Cache % | Выход | Cost USD | Cost RUB | Комм. оценка RUB | p50 / p95 ms |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
  );
  for (const [model, b] of Object.entries(summary.byModel)) {
    const lat = b.p50Ms !== null ? `${b.p50Ms} / ${b.p95Ms ?? '—'}` : '—';
    lines.push(
      `| \`${model}\` | ${fmtInt(b.calls)} (${fmtInt(b.liveCalls)}/${fmtInt(b.cacheReplayCalls)}) | ${fmtInt(b.uncachedInputTokens)} | ${fmtInt(b.cachedInputTokens)} | ${fmtCachePct(b.cachedInputTokens, b.totalInputTokens)} | ${fmtInt(b.outputTokens)} | ${fmtUsd(b.costUsd)} | ${fmtRub(b.costRub)} | ${fmtRub(b.commercialEstimateRub)} | ${lat} |`,
    );
  }

  lines.push(
    '',
    '#### Разбивка по моделям и операциям',
    '',
    '| Модель × операция | Вызовы | Вход без кэша | Вход кэш | KV Cache % | Выход | Cost USD | Cost RUB | Комм. оценка RUB |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
  );
  for (const [key, b] of Object.entries(summary.byModelOperation)) {
    lines.push(
      `| \`${key}\` | ${fmtInt(b.calls)} | ${fmtInt(b.uncachedInputTokens)} | ${fmtInt(b.cachedInputTokens)} | ${fmtCachePct(b.cachedInputTokens, b.totalInputTokens)} | ${fmtInt(b.outputTokens)} | ${fmtUsd(b.costUsd)} | ${fmtRub(b.costRub)} | ${fmtRub(b.commercialEstimateRub)} |`,
    );
  }

  if (summary.pricingTableUsed.length > 0) {
    lines.push('', '#### Применённые публичные тарифы', '');
    for (const p of summary.pricingTableUsed) {
      const sym = p.currency === 'USD' ? '\\$' : '₽';
      const base = `${sym}${p.inputPer1M}/1M in, ${sym}${p.cachedInputPer1M}/1M cached, ${sym}${p.outputPer1M}/1M out`;
      const comm = p.commercialEstimate
        ? `; коммерческий референс: ${p.commercialEstimate.inputPer1M} ₽/1M in, ${p.commercialEstimate.outputPer1M} ₽/1M out`
        : '';
      lines.push(`- \`${p.modelId}\`: ${base}${comm} (${p.source}, ${p.asOf})`);
    }
  }

  return lines.join('\n');
}

export type DocumentSuitabilityClassification = {
  id: string;
  suitability: 'eligible' | 'needs-review' | 'rejected' | 'unknown';
  isSoftlineMatch: boolean;
  preFilterRejectable: boolean;
  preFilterReasons: readonly string[];
};

export type SuitabilityBucket = {
  docs: number;
  calls: number;
  totalInputTokens: number;
  outputTokens: number;
  costUsd: number;
  costRub: number;
  shareOfSpend: number;
  avgCostRubPerDoc: number | null;
};

export type CostSuitabilityBreakdown = {
  totalDocs: number;
  totalCostUsd: number;
  totalCostRub: number;
  bySuitability: Record<'eligible' | 'needs-review' | 'rejected' | 'unknown', SuitabilityBucket>;
  suitableCombined: {
    docs: number;
    costRub: number;
    shareOfSpend: number;
    avgCostRubPerSuitableDoc: number | null;
    effectiveCostRubPerSuitableDoc: number | null;
  };
  softlineMatched: {
    docs: number;
    costRub: number;
    shareOfSpend: number;
    effectiveCostRubPerSoftlineDoc: number | null;
  };
  earlyFilterImpact: {
    rejectableDocs: number;
    rejectableCalls: number;
    rejectableCostRub: number;
    rejectableShareOfSpend: number;
    passToLlmDocs: number;
    passToLlmCostRub: number;
    effectiveCostRubPerSuitableAfterPreFilter: number | null;
    effectiveCostRubPerSoftlineAfterPreFilter: number | null;
    falseRejectsOnEligible: number;
    reasonsBreakdown: Record<string, number>;
  };
};

export function summarizeCostBySuitability(
  costSummary: CostLedgerSummary,
  classifications: readonly DocumentSuitabilityClassification[],
): CostSuitabilityBreakdown {
  const emptyBucket = () => ({
    docs: 0,
    calls: 0,
    totalInputTokens: 0,
    outputTokens: 0,
    costUsd: 0,
    costRub: 0,
  });
  const acc = {
    eligible: emptyBucket(),
    'needs-review': emptyBucket(),
    rejected: emptyBucket(),
    unknown: emptyBucket(),
  };

  let softlineDocs = 0;
  let softlineCostRub = 0;
  let rejectableDocs = 0;
  let rejectableCalls = 0;
  let rejectableCostRub = 0;
  let passToLlmDocs = 0;
  let passToLlmCostRub = 0;
  let falseRejectsOnEligible = 0;
  const reasonsBreakdown: Record<string, number> = {};

  for (const row of classifications) {
    const dc = costSummary.byDocument[row.id];
    const calls = dc?.calls ?? 0;
    const inTok = dc?.totalInputTokens ?? 0;
    const outTok = dc?.outputTokens ?? 0;
    const usd = dc?.costUsd ?? 0;
    const rub = dc?.costRub ?? 0;

    const bucket = acc[row.suitability];
    bucket.docs++;
    bucket.calls += calls;
    bucket.totalInputTokens += inTok;
    bucket.outputTokens += outTok;
    bucket.costUsd += usd;
    bucket.costRub += rub;

    if (row.isSoftlineMatch) {
      softlineDocs++;
      softlineCostRub += rub;
    }
    if (row.preFilterRejectable) {
      rejectableDocs++;
      rejectableCalls += calls;
      rejectableCostRub += rub;
      if (row.suitability === 'eligible') falseRejectsOnEligible++;
      for (const reason of row.preFilterReasons) {
        reasonsBreakdown[reason] = (reasonsBreakdown[reason] ?? 0) + 1;
      }
    } else {
      passToLlmDocs++;
      passToLlmCostRub += rub;
    }
  }

  const totalCostRub = costSummary.totals.costRub;
  const totalCostUsd = costSummary.totals.costUsd;
  const finalize = (b: ReturnType<typeof emptyBucket>): SuitabilityBucket => ({
    ...b,
    shareOfSpend: totalCostRub > 0 ? b.costRub / totalCostRub : 0,
    avgCostRubPerDoc: b.docs > 0 ? b.costRub / b.docs : null,
  });

  const suitableDocs = acc.eligible.docs + acc['needs-review'].docs;
  const suitableCostRub = acc.eligible.costRub + acc['needs-review'].costRub;

  return {
    totalDocs: classifications.length,
    totalCostUsd,
    totalCostRub,
    bySuitability: {
      eligible: finalize(acc.eligible),
      'needs-review': finalize(acc['needs-review']),
      rejected: finalize(acc.rejected),
      unknown: finalize(acc.unknown),
    },
    suitableCombined: {
      docs: suitableDocs,
      costRub: suitableCostRub,
      shareOfSpend: totalCostRub > 0 ? suitableCostRub / totalCostRub : 0,
      avgCostRubPerSuitableDoc: suitableDocs > 0 ? suitableCostRub / suitableDocs : null,
      effectiveCostRubPerSuitableDoc: suitableDocs > 0 ? totalCostRub / suitableDocs : null,
    },
    softlineMatched: {
      docs: softlineDocs,
      costRub: softlineCostRub,
      shareOfSpend: totalCostRub > 0 ? softlineCostRub / totalCostRub : 0,
      effectiveCostRubPerSoftlineDoc: softlineDocs > 0 ? totalCostRub / softlineDocs : null,
    },
    earlyFilterImpact: {
      rejectableDocs,
      rejectableCalls,
      rejectableCostRub,
      rejectableShareOfSpend: totalCostRub > 0 ? rejectableCostRub / totalCostRub : 0,
      passToLlmDocs,
      passToLlmCostRub,
      effectiveCostRubPerSuitableAfterPreFilter:
        suitableDocs > 0 ? passToLlmCostRub / suitableDocs : null,
      effectiveCostRubPerSoftlineAfterPreFilter:
        softlineDocs > 0 ? passToLlmCostRub / softlineDocs : null,
      falseRejectsOnEligible,
      reasonsBreakdown,
    },
  };
}

export function formatSuitabilityCostMarkdown(breakdown: CostSuitabilityBreakdown): string {
  const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
  const rub = (v: number | null) => (v === null ? '—' : `${v.toFixed(2)} ₽`);
  const lines = [
    '### Экономика в пересчёте на подходящие и неподходящие закупки',
    '',
    '| Класс по gold | Закупок | Вызовы | Вход | Выход | Стоимость RUB | Доля бюджета | Средняя / 1 шт. |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
  ];
  for (const [label, key] of [
    ['Подходящие (`eligible`)', 'eligible'],
    ['На проверке (`needs-review`)', 'needs-review'],
    ['Неподходящие (`rejected`)', 'rejected'],
    ['Неизвестно (`unknown`)', 'unknown'],
  ] as const) {
    const b = breakdown.bySuitability[key];
    if (b.docs === 0) continue;
    lines.push(
      `| ${label} | ${b.docs} | ${fmtInt(b.calls)} | ${fmtInt(b.totalInputTokens)} | ${fmtInt(b.outputTokens)} | ${rub(b.costRub)} | ${pct(b.shareOfSpend)} | ${rub(b.avgCostRubPerDoc)} |`,
    );
  }
  const s = breakdown.suitableCombined;
  const sl = breakdown.softlineMatched;
  const ef = breakdown.earlyFilterImpact;
  lines.push(
    '',
    '| Юнит-экономика (с учётом холостых прогонов) | Значение |',
    '| --- | ---: |',
    `| Всего подходящих + на проверке (\`eligible + needs-review\`) | ${s.docs}/${breakdown.totalDocs} (прямые траты: ${rub(s.costRub)}, ${pct(s.shareOfSpend)}) |`,
    `| Эффективная стоимость 1 подходящей закупки (без префильтра) | **${rub(s.effectiveCostRubPerSuitableDoc)}** |`,
    `| Эффективная стоимость 1 Softline-закупки (без префильтра, ${sl.docs} шт.) | **${rub(sl.effectiveCostRubPerSoftlineDoc)}** |`,
    `| Детерминированно отсекается до LLM (\`preFilterProcurement\`) | **${ef.rejectableDocs}/${breakdown.totalDocs}** закупок (${fmtInt(ef.rejectableCalls)} вызовов) |`,
    `| Экономия бюджета при раннем отсеве | **${rub(ef.rejectableCostRub)}** (**${pct(ef.rejectableShareOfSpend)}** расходов), ложных отсевов \`eligible\`: **${ef.falseRejectsOnEligible}** |`,
    `| Эффективная стоимость 1 подходящей закупки **после префильтра** | **${rub(ef.effectiveCostRubPerSuitableAfterPreFilter)}** |`,
    `| Эффективная стоимость 1 Softline-закупки **после префильтра** | **${rub(ef.effectiveCostRubPerSoftlineAfterPreFilter)}** |`,
  );
  const reasons = Object.entries(ef.reasonsBreakdown);
  if (reasons.length > 0) {
    lines.push(
      '',
      `Причины раннего отсева: ${reasons.map(([k, v]) => `${k}: ${v}`).join('; ')}.`,
    );
  }
  return lines.join('\n');
}
