import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { opportunityInputSchema, type OpportunityInput, type Rule } from '@forge/domain';
import { assessOpportunity, opportunityInputDigest } from './index.js';

const rows = readFileSync(new URL('../../../packages-datasets/opportunity-evals/inputs.jsonl', import.meta.url), 'utf8').trim().split('\n').map(line => JSON.parse(line));
function fixture(): OpportunityInput { return opportunityInputSchema.parse(rows[0].input); }
function decision(input: OpportunityInput, action = 'confirm') {
  return { inputDigest: opportunityInputDigest(input), id: 'manager-1', opportunityId: input.opportunityId, offerId: input.offerId, revision: input.revision, conditionId: 'medical', actor: 'manager@example.test', at: '2026-11-26T12:00:00Z', action, evidence: [{ documentId: 'facts', quote: input.documents[1].text }], comment: 'Рассмотрено менеджером' };
}
test('missing evidence -> evidenced manager confirmation -> ready; source facts remain unknown', () => {
  const input = fixture(); input.facts = [];
  const before = assessOpportunity(input); assert.equal(before.status, 'needs-review'); assert.equal(before.questions[0].reason, 'missing-evidence');
  const result = assessOpportunity(input, [decision(input)]); assert.equal(result.status, 'ready'); assert.equal(result.totalKopecks, 37500); assert.deepEqual(input.facts, []);
});
test('risk acceptance cannot turn unknown or contradiction into readiness', () => {
  const input = fixture(); input.facts = [];
  assert.equal(assessOpportunity(input, [decision(input, 'accept-risk')]).status, 'needs-review');
  const rejected = structuredClone(input); rejected.facts = [{ key: 'licensee.activity', status: 'known', value: 'retail', confidence: 1, evidence: [{ documentId: 'facts', quote: input.documents[1].text }] }];
  assert.equal(assessOpportunity(rejected, [decision(rejected)]).status, 'blocked');
});
test('stale decision, conflicting decisions and invented evidence cannot silently apply', () => {
  const input = fixture(); input.facts = []; const resolution = decision(input); input.revision = 'r2';
  assert.deepEqual(assessOpportunity(input, [resolution]).staleResolutions, ['manager-1']);
  assert.equal(assessOpportunity(input, [resolution]).status, 'needs-review');
  assert.equal(assessOpportunity(input, [decision(input), { ...decision(input, 'reject'), id: 'manager-2' }]).eligibility, 'unknown');
  assert.throws(() => assessOpportunity(input, [{ ...decision(input), evidence: [{ documentId: 'facts', quote: 'invented' }] }]), /Evidence absent/);
});
test('OR resolves irrelevant unknowns; AND and NOT preserve three-valued logic', () => {
  const input = fixture(), original = input.rule;
  const missing: Rule = { kind: 'condition', condition: { id: 'other', fact: 'other', operator: 'eq', expected: true, label: 'Other', impact: 'Other', nextAction: 'Ask' } };
  input.rule = { kind: 'any', rules: [original, missing] }; assert.equal(assessOpportunity(input).status, 'ready'); assert.deepEqual(assessOpportunity(input).questions, []);
  input.rule = { kind: 'all', rules: [original, missing] }; assert.equal(assessOpportunity(input).status, 'needs-review');
  input.rule = { kind: 'not', rule: missing }; assert.equal(assessOpportunity(input).eligibility, 'unknown');
  input.rule = { kind: 'not', rule: original }; assert.equal(assessOpportunity(input).status, 'blocked');
});
test('confidence, conflicting sources, unread attachments and unreviewed policy remain explicit', () => {
  const input = fixture(); const first = input.facts[0]; assert.equal(first.status, 'known'); if (first.status !== 'known') throw Error(); first.confidence = .5;
  assert.equal(assessOpportunity(input).questions[0].reason, 'low-confidence');
  input.facts.push({ ...first, value: 'retail', confidence: 1 }); assert.equal(assessOpportunity(input).questions[0].reason, 'conflicting-evidence');
  const clean = fixture(); clean.documents.push({ id: 'attachment', text: '', read: false }); assert(assessOpportunity(clean).pending.includes('unread-document'));
  clean.documents.pop(); clean.policyStatus = 'candidate'; assert(assessOpportunity(clean).pending.includes('policy-review'));
});
test('unknown, expired and zero prices stay distinct; quantity rounds packs', () => {
  const input = fixture(); assert.equal(assessOpportunity(input).totalKopecks, 37500);
  input.price = { kind: 'quote-required' }; assert.equal(assessOpportunity(input).totalKopecks, null);
  const zero = fixture(); assert.equal(zero.price.kind, 'confirmed'); if (zero.price.kind !== 'confirmed') throw Error(); zero.price.amountKopecksPerPack = 0; assert.equal(assessOpportunity(zero).totalKopecks, 0);
  zero.price.validThrough = '2026-11-25'; assert(assessOpportunity(zero).pending.includes('stale-price'));
});
test('processing replay/order does not change material identity; price change does', () => {
  const input = fixture(), a = assessOpportunity(input); input.documents.reverse(); input.facts.reverse(); assert.equal(assessOpportunity(input).fingerprint, a.fingerprint);
  if (input.price.kind !== 'confirmed') throw Error(); input.price.amountKopecksPerPack++; assert.notEqual(assessOpportunity(input).fingerprint, a.fingerprint);
});
test('special tariff uncertainty does not block independently eligible ordinary offer', () => {
  const medical = fixture(); medical.facts = [];
  const ordinary = fixture(); ordinary.offerId = 'ordinary';
  assert.equal(assessOpportunity(medical).status, 'needs-review'); assert.equal(assessOpportunity(ordinary).status, 'ready');
  assert.deepEqual(assessOpportunity(medical).questions[0].blocks, [medical.offerId]);
});
test('boundaries and malformed rules are rejected', () => {
  const input = fixture(); assert.throws(() => assessOpportunity({ ...input, packSize: 0 }));
  assert.throws(() => assessOpportunity({ ...input, rule: { kind: 'any', rules: [] } }));
  assert.throws(() => assessOpportunity({ ...input, rule: { kind: 'all', rules: [input.rule, input.rule] } }), /Duplicate condition/);
  const boundary = fixture(); boundary.rule = { kind: 'condition', condition: { id: 'capacity', fact: 'capacity', operator: 'gte', expected: 100, label: 'Capacity', impact: 'Coverage', nextAction: 'Confirm' } };
  boundary.facts = [{ key: 'capacity', status: 'known', value: 100, confidence: .8, evidence: [{ documentId: 'facts', quote: boundary.documents[1].text }] }]; assert.equal(assessOpportunity(boundary).status, 'ready');
});

test('conflict precedence is independent of order; historical decisions do not block fresh evidence', () => {
  const input = fixture(); input.facts = [{ key: 'licensee.activity', status: 'unknown', reason: 'missing-evidence', evidence: [] }, { key: 'licensee.activity', status: 'unknown', reason: 'conflicting-evidence', evidence: [] }];
  assert.equal(assessOpportunity(input, [decision(input)]).status, 'needs-review'); input.facts.reverse(); assert.equal(assessOpportunity(input, [decision(input)]).status, 'needs-review');
  input.facts = []; const old = decision(input); input.revision = 'r2'; assert.equal(assessOpportunity(input, [old, { ...decision(input), id: 'new' }]).status, 'ready');
});
test('determinate nested NOT does not emit irrelevant questions', () => {
  const input = fixture(); const original = input.rule; input.rule = { kind: 'not', rule: { kind: 'all', rules: [{ kind: 'not', rule: original }, { kind: 'condition', condition: { id: 'missing', fact: 'missing', label: 'Missing', operator: 'eq', expected: true, nextAction: 'Ask', impact: 'Other' } }] } };
  const result = assessOpportunity(input); assert.equal(result.status, 'ready'); assert.deepEqual(result.questions, []);
});

test('changed policy with unchanged caller revision invalidates manager attestations', () => {
  const input = fixture(); input.facts = []; const resolution = decision(input);
  if (input.rule.kind !== 'condition') throw Error(); input.rule.condition.expected = 'retail';
  const result = assessOpportunity(input, [resolution]); assert.equal(result.status, 'needs-review'); assert.deepEqual(result.staleResolutions, [resolution.id]);
});
