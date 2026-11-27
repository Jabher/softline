import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateCases } from './index.js';

test('evaluation distinguishes false ready, abstention, and unknown cost', () => {
  const summary = evaluateCases([{ id: '1', expected: 'needs-review', actual: 'eligible', provenance: 'replay', inputTokens: null, outputTokens: null, costKopecks: null }, { id: '2', expected: 'needs-review', actual: 'needs-review', provenance: 'replay', inputTokens: 10, outputTokens: 5, costKopecks: 2 }]);
  assert.equal(summary.falseReady, 1);
  assert.equal(summary.accuracy, 0.5);
  assert.equal(summary.costUnknownCases, 1);
  assert.equal(summary.knownCostKopecks, 2);
});
