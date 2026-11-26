import { test } from 'node:test';
import assert from 'node:assert/strict';
import { procurementSchema, productSchema } from '@forge/domain';
import { matchOffer } from './index.js';

const requirement = { id: 'r1', itemId: 'i1', featureId: 'license.metric', importance: 'mandatory' as const, operator: 'eq' as const, value: 'user', evidence: [] };
const procurement = procurementSchema.parse({ id: 'p', externalId: 'p', sourceId: 'replay', url: 'https://example.org/p', title: 'License', customer: null, observedAt: '2026-11-26T00:00:00Z', publishedAt: null, deadline: null, provenance: 'replay', documentId: 'd', status: 'open', amountKopecks: 1_000_000, currency: 'RUB', isSoftware: true, simplified: true, mspOnly: false, hasSpecification: null, payment: null, contract: null, delivery: null, quoteValidUntil: null, features: [{ featureId: 'extraction.complete', status: 'known', value: true, evidence: [] }], items: [{ id: 'i1', name: 'License', quantity: 11, unit: 'user', requirements: [requirement] }] });
const product = productSchema.parse({ id: 'sku1', sku: 'SKU-1', name: 'License', url: 'https://example.org/sku1', category: 'software', licenseKind: 'new', unit: 'user', packSize: 5, priceKopecks: 100_000, vatRate: 20, observedAt: '2026-11-26T00:00:00Z', provenance: 'replay', features: [] });

test('pack quantity and exact metric determine ready offer', () => {
  const offer = matchOffer(procurement, [product], { i1: ['sku1'] });
  assert.equal(offer.status, 'ready');
  assert.equal(offer.lines[0]?.packs, 3);
  assert.equal(offer.totalKopecks, 300_000);
});

test('wrong metric is a hard mismatch and unknown price cannot be ready', () => {
  assert.equal(matchOffer(procurement, [{ ...product, unit: 'device' }], { i1: ['sku1'] }).status, 'unmatched');
  assert.equal(matchOffer(procurement, [{ ...product, priceKopecks: null }], { i1: ['sku1'] }).status, 'needs-review');
});

test('incomplete extraction and unknown item unit block ready', () => {
  assert.equal(matchOffer({ ...procurement, features: [] }, [product]).status, 'needs-review');
  assert.equal(matchOffer({ ...procurement, items: [{ ...procurement.items[0]!, unit: null }] }, [product]).status, 'needs-review');
});

test('cheapest complete pack cost wins', () => {
  const small = { ...product, id: 'small', sku: 'SMALL', packSize: 5, priceKopecks: 40_000 };
  const large = { ...product, id: 'large', sku: 'LARGE', packSize: 20, priceKopecks: 100_000 };
  const offer = matchOffer(procurement, [small, large]);
  assert.equal(offer.lines[0]?.product.sku, 'LARGE');
  assert.equal(offer.totalKopecks, 100_000);
});
