import { readFile } from 'node:fs/promises';

export type FeatureCheckRow = {
  feature: { expected: boolean };
  decision: { answer: string };
};

/** Validate the extracted position count and produce bounded one-based position numbers. */
export function validatePositionNumbers(result: { value: unknown }, limit: number): number[] {
  if (typeof result.value !== 'number' || !Number.isSafeInteger(result.value) || result.value < 0 || result.value > limit) {
    throw new Error('Position count unknown or outside budget');
  }
  return Array.from({ length: result.value }, (_, index) => index + 1);
}

/** Plan bounded one-based position numbers without crashing when count exceeds limit. */
export function planPositionNumbers(
  result: { value: unknown },
  limit: number,
): { numbers: number[]; totalCount: number; truncated: boolean } {
  if (typeof result.value !== 'number' || !Number.isSafeInteger(result.value) || result.value < 0 || limit < 0 || !Number.isSafeInteger(limit)) {
    throw new Error('Position count unknown or outside budget');
  }
  const totalCount = result.value;
  const truncated = totalCount > limit;
  const bounded = truncated ? limit : totalCount;
  return {
    numbers: Array.from({ length: bounded }, (_, index) => index + 1),
    totalCount,
    truncated,
  };
}

/** Conjoin known feature checks without converting uncertainty to rejection. */
export function evaluateFeatureStatus(rows: readonly FeatureCheckRow[]): 'fail' | 'unknown' | 'pass' {
  if (rows.some(({ feature, decision }) => decision.answer !== 'unknown' && (decision.answer === 'yes') !== feature.expected)) {
    return 'fail';
  }
  return rows.some(row => row.decision.answer === 'unknown') ? 'unknown' : 'pass';
}

/** Load the diagnostic position-probe Arrival Scheme program. */
export async function loadPositionProbeProgram(): Promise<string> {
  return readFile(new URL('../programs/position-probe.scm', import.meta.url), 'utf8');
}
