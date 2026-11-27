import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateFeatureStatus, loadPositionProbeProgram, planPositionNumbers, validatePositionNumbers } from './index.js';

test('validatePositionNumbers builds 1-based range and rejects unknown, negative, non-integer, or over-limit counts', () => {
  assert.deepEqual(validatePositionNumbers({ value: 0 }, 10), []);
  assert.deepEqual(validatePositionNumbers({ value: 3 }, 3), [1, 2, 3]);
  for (const invalid of [null, '2', -1, 1.5, 4]) {
    assert.throws(() => validatePositionNumbers({ value: invalid }, 3), /Position count unknown or outside budget/);
  }
});

test('planPositionNumbers truncates cleanly above limit and rejects non-integer or negative counts', () => {
  assert.deepEqual(planPositionNumbers({ value: 2 }, 5), { numbers: [1, 2], totalCount: 2, truncated: false });
  assert.deepEqual(planPositionNumbers({ value: 45 }, 3), { numbers: [1, 2, 3], totalCount: 45, truncated: true });
  for (const invalid of [null, '2', -1, 1.5]) {
    assert.throws(() => planPositionNumbers({ value: invalid }, 3), /Position count unknown or outside budget/);
  }
});

test('evaluateFeatureStatus preserves three-valued conjunction (fail > unknown > pass)', () => {
  assert.equal(evaluateFeatureStatus([]), 'pass');
  assert.equal(
    evaluateFeatureStatus([
      { feature: { expected: true }, decision: { answer: 'yes' } },
      { feature: { expected: false }, decision: { answer: 'no' } },
    ]),
    'pass',
  );
  assert.equal(
    evaluateFeatureStatus([
      { feature: { expected: true }, decision: { answer: 'yes' } },
      { feature: { expected: true }, decision: { answer: 'unknown' } },
    ]),
    'unknown',
  );
  assert.equal(
    evaluateFeatureStatus([
      { feature: { expected: true }, decision: { answer: 'unknown' } },
      { feature: { expected: true }, decision: { answer: 'no' } },
    ]),
    'fail',
  );
});

test('loadPositionProbeProgram reads position-probe.scm', async () => {
  const program = await loadPositionProbeProgram();
  assert.match(program, /categories\/select/);
  assert.match(program, /model\/extraction/);
});
