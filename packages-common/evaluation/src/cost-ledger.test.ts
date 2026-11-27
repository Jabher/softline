import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CostLedger,
  calculateCallCost,
  formatCostLedgerMarkdown,
  formatSuitabilityCostMarkdown,
  normalizeProviderUsage,
  summarizeCostBySuitability,
} from './cost-ledger.js';

test('normalizes DashScope qwen4-max usage with cached_tokens subset of prompt_tokens', () => {
  const usage = normalizeProviderUsage('qwen4-max', {
    prompt_tokens: 1192,
    completion_tokens: 57,
    total_tokens: 1249,
    prompt_tokens_details: { cached_tokens: 256, text_tokens: 1192 },
  });
  assert.deepEqual(usage, {
    known: true,
    uncachedInputTokens: 936,
    cachedInputTokens: 256,
    totalInputTokens: 1192,
    outputTokens: 57,
  });
  const cost = calculateCallCost('qwen4-max', usage, 100);
  // 936 * 1.50/1e6 + 256 * 0.075/1e6 + 57 * 4.50/1e6 = 0.001404 + 0.0000192 + 0.0002565 = 0.0016797
  assert.ok(cost.pricingKnown);
  assert.ok(Math.abs((cost.costUsd ?? 0) - 0.0016797) < 1e-9);
  assert.ok(Math.abs((cost.costRub ?? 0) - 0.16797) < 1e-7);
});

test('normalizes Cloud.ru GigaChat-4 usage where cached_tokens is outside prompt_tokens', () => {
  const usage = normalizeProviderUsage('GigaChat/GigaChat-4-708B-A41', {
    prompt_tokens: 52,
    prompt_tokens_details: { cached_tokens: 192 },
    completion_tokens: 230,
    total_tokens: 282,
  });
  assert.deepEqual(usage, {
    known: true,
    uncachedInputTokens: 52,
    cachedInputTokens: 192,
    totalInputTokens: 244,
    outputTokens: 230,
  });
  const cost = calculateCallCost('GigaChat/GigaChat-4-708B-A41', usage, 100);
  assert.equal(cost.costRub, 0);
  assert.equal(cost.costUsd, 0);
  // Commercial estimate: (52*96.22 + 192*96.22 + 230*288.6) / 1e6 = (244*96.22 + 66378) / 1e6 = 0.08985568 RUB
  assert.ok(Math.abs((cost.commercialEstimateRub ?? 0) - 0.08985568) < 1e-8);
});

test('normalizes Levanto Sage usage and OpenRouter schematron-v2-turbo usage', () => {
  const sage = normalizeProviderUsage('sage', {
    billed_input_tokens: 825,
    rendered_tokens: 825,
    input_tokens: 825,
    output_tokens: 0,
  });
  assert.deepEqual(sage, {
    known: true,
    uncachedInputTokens: 825,
    cachedInputTokens: 0,
    totalInputTokens: 825,
    outputTokens: 0,
  });
  const sageCost = calculateCallCost('sage', sage, 100);
  assert.ok(Math.abs((sageCost.costUsd ?? 0) - 0.00004125) < 1e-10);

  const orUsage = normalizeProviderUsage('inference-net/schematron-v2-turbo', {
    prompt_tokens: 1000,
    completion_tokens: 500,
  });
  const orCost = calculateCallCost('inference-net/schematron-v2-turbo', orUsage, 100);
  assert.ok(Math.abs((orCost.costUsd ?? 0) - 0.000105) < 1e-10);

  const lcUsage = normalizeProviderUsage('LongCat-2.5', {
    prompt_tokens: 1500,
    completion_tokens: 200,
    prompt_tokens_details: { cached_tokens: 1000 },
  });
  assert.deepEqual(lcUsage, {
    known: true,
    uncachedInputTokens: 500,
    cachedInputTokens: 1000,
    totalInputTokens: 1500,
    outputTokens: 200,
  });
  const lcCost = calculateCallCost('LongCat-2.5', lcUsage, 100);
  // 500*0.30/1e6 + 1000*0.006/1e6 + 200*1.20/1e6 = 0.00015 + 0.000006 + 0.00024 = 0.000396 USD
  assert.ok(Math.abs((lcCost.costUsd ?? 0) - 0.000396) < 1e-10);
});

test('CostLedger aggregates totals, unknown usage, unknown pricing, and renders markdown', () => {
  const ledger = new CostLedger({ usdToRub: 100 });
  ledger.record({
    model: 'qwen4-max',
    operation: 'extraction',
    documentId: 'doc-1',
    elapsedMs: 1200,
    rawUsage: {
      prompt_tokens: 1000,
      completion_tokens: 100,
      prompt_tokens_details: { cached_tokens: 200 },
    },
  });
  ledger.record({
    model: 'sage',
    operation: 'yesno',
    documentId: 'doc-1',
    cachedReplay: true,
    elapsedMs: 300,
    rawUsage: { billed_input_tokens: 500, output_tokens: 0 },
  });
  ledger.record({
    model: 'qwen4-max',
    operation: 'position',
    documentId: 'doc-2',
    rawUsage: null,
  });
  ledger.record({
    model: 'unknown-model',
    operation: 'extraction',
    documentId: 'doc-2',
    rawUsage: { prompt_tokens: 100, completion_tokens: 10 },
  });

  const summary = ledger.summarize(2);
  assert.equal(summary.totals.calls, 4);
  assert.equal(summary.totals.liveCalls, 3);
  assert.equal(summary.totals.cacheReplayCalls, 1);
  assert.equal(summary.totals.unknownUsageCalls, 1);
  assert.equal(summary.totals.unknownPricingCalls, 1);
  assert.equal(summary.byModel['qwen4-max'].calls, 2);
  assert.equal(summary.byOperation['yesno'].calls, 1);
  assert.equal(summary.byModelOperation['qwen4-max :: extraction'].calls, 1);
  assert.equal(summary.byDocument['doc-1'].calls, 2);

  const md = formatCostLedgerMarkdown(summary);
  assert.match(md, /qwen4-max/);
  assert.match(md, /sage/);
  assert.match(md, /KV Cache %/);
  assert.match(md, /20\.0%/);
  assert.doesNotMatch(md, /NaN|undefined/);

  const suitability = summarizeCostBySuitability(summary, [
    {
      id: 'doc-1',
      suitability: 'eligible',
      isSoftlineMatch: true,
      preFilterRejectable: false,
      preFilterReasons: [],
    },
    {
      id: 'doc-2',
      suitability: 'rejected',
      isSoftlineMatch: false,
      preFilterRejectable: true,
      preFilterReasons: ['НМЦ превышает предел 1 млн RUB'],
    },
  ]);
  assert.equal(suitability.suitableCombined.docs, 1);
  assert.equal(suitability.earlyFilterImpact.rejectableDocs, 1);
  assert.equal(suitability.earlyFilterImpact.falseRejectsOnEligible, 0);
  const suitMd = formatSuitabilityCostMarkdown(suitability);
  assert.match(suitMd, /Эффективная стоимость/);
  assert.doesNotMatch(suitMd, /NaN|undefined/);
});
