import type { Eligibility, Provenance } from './types.js';
export * from './pricing.js';
export * from './cost-ledger.js';

export type EvaluationCase = { id: string; expected: Eligibility['kind']; actual: Eligibility['kind']; provenance: Provenance; inputTokens: number | null; outputTokens: number | null; costKopecks: number | null };
export type EvaluationSummary = { cases: number; correct: number; accuracy: number | null; falseReady: number; needsReview: number; replay: number; live: number; mock: number; knownCostKopecks: number; costUnknownCases: number; inputTokens: number; outputTokens: number; tokenUnknownCases: number };

/** Counts only supplied labeled cases; unknown cost remains visible rather than zero. */
export function evaluateCases(cases: readonly EvaluationCase[]): EvaluationSummary {
  const ids = new Set<string>();
  const summary: EvaluationSummary = { cases: cases.length, correct: 0, accuracy: null, falseReady: 0, needsReview: 0, replay: 0, live: 0, mock: 0, knownCostKopecks: 0, costUnknownCases: 0, inputTokens: 0, outputTokens: 0, tokenUnknownCases: 0 };
  for (const row of cases) {
    if (ids.has(row.id)) throw new Error(`Duplicate evaluation case ${row.id}`);
    ids.add(row.id);
    if (row.expected === row.actual) summary.correct++;
    if (row.actual === 'eligible' && row.expected !== 'eligible') summary.falseReady++;
    if (row.actual === 'needs-review') summary.needsReview++;
    summary[row.provenance]++;
    if (row.costKopecks === null) summary.costUnknownCases++; else summary.knownCostKopecks += row.costKopecks;
    if (row.inputTokens === null || row.outputTokens === null) summary.tokenUnknownCases++;
    else { summary.inputTokens += row.inputTokens; summary.outputTokens += row.outputTokens; }
  }
  summary.accuracy = cases.length ? summary.correct / cases.length : null;
  return summary;
}
