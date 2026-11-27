export type CategoryCandidate<T extends { id: string } = { id: string }> = {
  category: T;
  decision: { answer: string; probability: number | null };
};

/** Choose maximum P(yes) strictly above threshold; unknown decisions do not compete. */
export function selectCategory<T extends { id: string }>(
  rows: readonly CategoryCandidate<T>[],
  threshold: number,
): T | false {
  const eligible = rows.filter(
    row => row.decision.answer !== 'unknown' && row.decision.probability !== null && row.decision.probability > threshold,
  );
  eligible.sort(
    (a, b) => (b.decision.probability ?? 0) - (a.decision.probability ?? 0) || a.category.id.localeCompare(b.category.id),
  );
  return eligible[0]?.category ?? false;
}
