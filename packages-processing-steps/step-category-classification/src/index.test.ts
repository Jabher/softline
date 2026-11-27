import test from 'node:test';
import assert from 'node:assert/strict';
import { selectCategory } from './index.js';

const os = { id: 'os', description: 'OS' };
const edr = { id: 'edr', description: 'EDR' };
const av = { id: 'av', description: 'Antivirus' };

test('selectCategory picks highest probability strictly above threshold and breaks ties deterministically by id', () => {
  assert.deepEqual(
    selectCategory(
      [
        { category: os, decision: { answer: 'yes', probability: 0.7 } },
        { category: edr, decision: { answer: 'yes', probability: 0.9 } },
      ],
      0.5,
    ),
    edr,
  );

  assert.deepEqual(
    selectCategory(
      [
        { category: os, decision: { answer: 'yes', probability: 0.8 } },
        { category: av, decision: { answer: 'yes', probability: 0.8 } },
      ],
      0.5,
    ),
    av,
  );
});

test('selectCategory ignores unknown decisions, null probabilities, and threshold equality', () => {
  assert.equal(
    selectCategory(
      [
        { category: os, decision: { answer: 'unknown', probability: 0.99 } },
        { category: edr, decision: { answer: 'yes', probability: 0.5 } },
        { category: av, decision: { answer: 'yes', probability: null } },
      ],
      0.5,
    ),
    false,
  );
  assert.equal(selectCategory([], 0.5), false);
});
