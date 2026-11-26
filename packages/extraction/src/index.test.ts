import { test } from 'node:test';
import assert from 'node:assert/strict';
import { documentSchema } from '@forge/domain';
import { extractProcurement, proposeKnownFeatures, type FixedExtraction } from './index.js';

const document = documentSchema.parse({ id: 'd1', url: 'https://example.org/p', text: 'Закупка лицензий. Подача КП открыта.', observedAt: '2026-11-26T00:00:00Z', contentHash: 'hash', provenance: 'replay', attachments: [{ url: 'https://example.org/spec.pdf', name: 'spec.pdf', text: '10 пользовательских лицензий. Только новая лицензия.' }] });
const fixed: FixedExtraction = { title: 'Закупка лицензий', customer: null, publishedAt: null, deadline: null, status: 'open', amountKopecks: null, currency: null, isSoftware: null, simplified: null, mspOnly: null, hasSpecification: null, payment: null, contract: null, delivery: null, quoteValidUntil: null, items: [{ id: 'i1', name: 'пользовательских лицензий', quantity: 10, unit: 'user' }], evidence: [{ field: 'title', quote: 'Закупка лицензий' }, { field: 'status', quote: 'Подача КП открыта' }, { field: 'items.i1.name', quote: 'пользовательских лицензий' }, { field: 'items.i1.quantity', quote: '10 пользовательских лицензий' }, { field: 'items.i1.unit', quote: 'пользовательских лицензий' }] };

test('attachment quote points to attachment and explicit void completes discovery', async () => {
  let calls = 0;
  const model = { async completeJson() { calls++; return { value: calls === 1 ? { kind: 'requirement', itemId: 'i1', featureId: 'license.kind', importance: 'mandatory', operator: 'eq', value: 'new', quote: 'Только новая лицензия' } : { kind: 'done', signal: 'agent__void' }, usage: { provider: 'replay', model: 'fixture', inputTokens: null, outputTokens: null } }; } };
  const result = await extractProcurement({ sourceId: 'replay', externalId: 'p1', document, fixed, discoveryModel: model });
  assert.equal(result.discovery.status, 'done');
  assert.equal(result.procurement.items[0]?.requirements[0]?.evidence[0]?.sourceUrl, 'https://example.org/spec.pdf');
  assert.equal(result.procurement.features.find((feature) => feature.featureId === 'extraction.complete')?.value, true);
  assert.equal(result.procurement.features.find((feature) => feature.featureId === 'fixed.title')?.evidence[0]?.quote, 'Закупка лицензий');
  assert.equal(result.procurement.features.find((feature) => feature.featureId === 'fixed.status')?.evidence[0]?.quote, 'Подача КП открыта');
});

test('budget and malformed quote do not imply completion', async () => {
  const model = { async completeJson() { return { value: { kind: 'requirement', itemId: 'i1', featureId: 'license.kind', importance: 'mandatory', operator: 'eq', value: 'new', quote: 'not in document' }, usage: { provider: 'replay', model: 'fixture', inputTokens: null, outputTokens: null } }; } };
  const failed = await extractProcurement({ sourceId: 'replay', externalId: 'p1', document, fixed, discoveryModel: model });
  assert.equal(failed.discovery.status, 'failed');
  assert.equal(failed.procurement.features.find((feature) => feature.featureId === 'extraction.complete')?.value, false);
  const exhausted = await extractProcurement({ sourceId: 'replay', externalId: 'p1', document, fixed, discoveryModel: model, discoveryBudget: 0 });
  assert.equal(exhausted.discovery.status, 'budget-exhausted');
});

test('Sage decision remains an unverified proposal', async () => {
  const proposals = await proposeKnownFeatures(document, [{ featureId: 'license.kind', question: 'New?', kind: 'boolean' }], { yesNo: async () => 'yes', choose: async () => null });
  assert.deepEqual(proposals.map((proposal) => [proposal.proposedValue, proposal.verification]), [[true, 'unverified']]);
});
