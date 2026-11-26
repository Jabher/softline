import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCatalog } from './index.js';

test('catalog rejects duplicate SKU and preserves unknown price', () => {
  const product = { id: 'p1', sku: 'SKU', name: 'License', url: 'https://example.org/p1', category: 'software', licenseKind: 'new', unit: 'user', packSize: 1, priceKopecks: null, vatRate: null, observedAt: '2026-11-26T00:00:00Z', provenance: 'replay', features: [] };
  assert.equal(parseCatalog([product])[0]?.priceKopecks, null);
  assert.throws(() => parseCatalog([product, { ...product, id: 'p2' }]));
});
