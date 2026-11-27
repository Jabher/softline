import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { inputsUrl, goldUrl, manifestUrl, loadRealAnnotatedEval } from './index.mjs';

const SPLITS = new Set(['dev', 'holdout']);
const STATUSES = new Set(['open', 'closed', 'unknown']);
const ELIGIBILITIES = new Set(['eligible', 'rejected', 'needs-review']);
const ROUTES = new Set(['named-product', 'capability-based', 'mixed', 'out-of-scope', 'insufficient']);
const LICENSE_KINDS = new Set(['new', 'renewal', 'upgrade', 'support', 'unknown']);

const INPUT_KEYS = new Set([
  'id', 'sourceId', 'externalId', 'url', 'title', 'customer', 'observedAt', 'deadline',
  'status', 'amountKopecks', 'currency', 'taxBasis', 'hasSpecification', 'payment',
  'contract', 'delivery', 'quoteValidUntil', 'items', 'attachments', 'text',
  'sourceHash', 'split', 'group',
]);

const FORBIDDEN_INPUT_GOLD_KEYS = [
  'qualification', 'positions', 'expectedEligibility', 'ambiguous', 'notes',
  'annotationAuthor', 'needsHumanSpotCheck', 'softlineFamilyIds', 'evidenceQuotes',
  'expected', 'gold', 'isSoftware', 'simplified', 'mspOnly', 'legalRegime',
];

function sha256(str) {
  return createHash('sha256').update(str, 'utf8').digest('hex');
}

function assertNullableBool(v, label) {
  assert.ok(v === null || typeof v === 'boolean', `${label} must be boolean|null`);
}

function assertNullableString(v, label) {
  assert.ok(v === null || typeof v === 'string', `${label} must be string|null`);
}

test('real-annotated-evals corpus passes schema, ID/split/group alignment, no gold leakage, and literal quote grounding', async () => {
  const [{ inputs, gold, manifest }, inputsRaw, goldRaw] = await Promise.all([
    loadRealAnnotatedEval(),
    readFile(inputsUrl, 'utf8'),
    readFile(goldUrl, 'utf8'),
  ]);

  assert.ok(inputs.length >= 100, `expected >= 100 inputs, got ${inputs.length}`);
  assert.equal(inputs.length, gold.length, 'inputs and gold length mismatch');
  assert.equal(inputs.length, manifest.procurements, 'manifest procurements count mismatch');
  assert.equal(sha256(inputsRaw), manifest.inputsSha256, 'inputsSha256 mismatch');
  assert.equal(sha256(goldRaw), manifest.goldSha256, 'goldSha256 mismatch');

  const inputById = new Map();
  const groupSplits = new Map();

  for (const row of inputs) {
    assert.equal(typeof row.id, 'string');
    assert.ok(row.id.length > 0);
    assert.ok(!inputById.has(row.id), `duplicate input id ${row.id}`);
    inputById.set(row.id, row);

    for (const key of INPUT_KEYS) {
      assert.ok(Object.hasOwn(row, key), `input ${row.id} missing key ${key}`);
    }
    for (const bad of FORBIDDEN_INPUT_GOLD_KEYS) {
      assert.ok(!Object.hasOwn(row, bad), `input ${row.id} leaks gold field ${bad}`);
    }
    assert.ok(SPLITS.has(row.split), `invalid split on input ${row.id}: ${row.split}`);
    assert.ok(STATUSES.has(row.status), `invalid status on input ${row.id}: ${row.status}`);
    assert.equal(typeof row.group, 'string');
    assert.ok(row.group.length > 0);
    assert.equal(typeof row.text, 'string');
    assert.ok(row.text.length > 0);
    assert.equal(row.sourceHash, sha256(row.text), `sourceHash mismatch on ${row.id}`);
    assert.ok(Array.isArray(row.items));
    assert.ok(Array.isArray(row.attachments));

    if (groupSplits.has(row.group)) {
      assert.equal(groupSplits.get(row.group), row.split, `group leakage across splits for "${row.group}"`);
    } else {
      groupSplits.set(row.group, row.split);
    }
  }

  const goldIds = new Set();
  const routeCounts = { 'named-product': 0, 'capability-based': 0, mixed: 0, 'out-of-scope': 0, insufficient: 0 };
  const eligibilityCounts = { eligible: 0, rejected: 0, 'needs-review': 0 };
  const splitCounts = { dev: 0, holdout: 0 };

  for (const g of gold) {
    assert.equal(typeof g.id, 'string');
    assert.ok(!goldIds.has(g.id), `duplicate gold id ${g.id}`);
    goldIds.add(g.id);

    const inp = inputById.get(g.id);
    assert.ok(inp, `gold id ${g.id} missing from inputs`);
    assert.equal(g.split, inp.split, `split mismatch on ${g.id}`);
    assert.equal(g.group, inp.group, `group mismatch on ${g.id}`);
    splitCounts[g.split]++;

    const q = g.qualification;
    assert.ok(q && typeof q === 'object', `qualification missing on ${g.id}`);
    assertNullableBool(q.isSoftware, `${g.id}.qualification.isSoftware`);
    assertNullableBool(q.simplified, `${g.id}.qualification.simplified`);
    assertNullableBool(q.mspOnly, `${g.id}.qualification.mspOnly`);
    assertNullableBool(q.hasSpecification, `${g.id}.qualification.hasSpecification`);
    assert.ok(ELIGIBILITIES.has(q.expectedEligibility), `invalid expectedEligibility on ${g.id}`);
    assertNullableString(q.legalRegime, `${g.id}.qualification.legalRegime`);
    eligibilityCounts[q.expectedEligibility]++;

    assert.ok(Array.isArray(g.positions), `positions must be array on ${g.id}`);
    assert.equal(g.positions.length, inp.items.length, `position count mismatch on ${g.id}`);

    for (const pos of g.positions) {
      assert.equal(typeof pos.index, 'number');
      assert.equal(typeof pos.title, 'string');
      assert.ok(ROUTES.has(pos.route), `invalid route on ${g.id} pos ${pos.index}: ${pos.route}`);
      routeCounts[pos.route]++;
      assertNullableString(pos.targetName, `${g.id}.pos[${pos.index}].targetName`);
      assert.ok(LICENSE_KINDS.has(pos.licenseKind), `invalid licenseKind on ${g.id} pos ${pos.index}`);
      assert.ok(pos.quantity === null || (typeof pos.quantity === 'number' && Number.isFinite(pos.quantity)));
      assertNullableString(pos.unit, `${g.id}.pos[${pos.index}].unit`);
      assertNullableString(pos.licenseTerm, `${g.id}.pos[${pos.index}].licenseTerm`);
      assertNullableString(pos.supportTerm, `${g.id}.pos[${pos.index}].supportTerm`);
      assert.ok(Array.isArray(pos.softlineFamilyIds));
      for (const fid of pos.softlineFamilyIds) {
        assert.equal(typeof fid, 'string');
        assert.ok(fid.length > 0);
      }
      assert.ok(Array.isArray(pos.evidenceQuotes) && pos.evidenceQuotes.length > 0, `missing evidenceQuotes on ${g.id} pos ${pos.index}`);
      for (const quote of pos.evidenceQuotes) {
        assert.equal(typeof quote, 'string');
        assert.ok(quote.length > 0, `empty evidenceQuote on ${g.id} pos ${pos.index}`);
        assert.ok(
          inp.text.includes(quote) || inp.title.includes(quote),
          `ungrounded evidenceQuote on ${g.id} pos ${pos.index}: ${quote}`,
        );
      }
    }

    assert.equal(typeof g.ambiguous, 'boolean');
    assert.equal(typeof g.notes, 'string');
    assert.equal(g.annotationAuthor, 'agent-adjudicated-provisional');
    assert.equal(g.needsHumanSpotCheck, true);
  }

  assert.deepEqual(splitCounts, manifest.splits);
  assert.deepEqual(eligibilityCounts, manifest.eligibilityCounts);
  assert.deepEqual(routeCounts, manifest.routeCounts);
  assert.ok(splitCounts.dev > 0 && splitCounts.holdout > 0);
  assert.ok(manifestUrl.href.endsWith('manifest.json'));
});
