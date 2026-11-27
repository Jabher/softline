import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createSourceRegistry } from '@forge/source-contract';
import { plugin, normalizeHtml } from './index.js';
const url = 'https://store.softline.ru/astralinux/astra-linux-special-edition/';
async function input() { return { url, html: await readFile(new URL('../src/fixtures/astra.html', import.meta.url), 'utf8'), observedAt: '2026-11-26T15:00:00Z', provenance: 'replay', artifactUri: 'fixtures/astra.html' }; }
test('real Astra aggregate prices remain a family range, never an SKU offer', async () => {
  const o = createSourceRegistry([plugin]).normalize('softline', await input());
  const r = o.records[0]; assert.ok(r?.kind === 'catalog-product');
  assert.equal(r.data.priceRange.state, 'known');
  if (r.data.priceRange.state === 'known') assert.deepEqual(r.data.priceRange.value, { low: '294', high: '4181600', currency: 'RUB', offerCount: 803 });
  assert.deepEqual(r.data.variants, { completeness: 'not-read', entries: [] });
});
test('missing price is unknown; mismatched canonical and challenges fail', async () => {
  const i = await input();
  assert.throws(() => normalizeHtml({ ...i, url: url.replace('astralinux', 'other') }), /Canonical/);
  assert.throws(() => normalizeHtml({ ...i, html: '<h1>Access denied</h1>' }), /Canonical/);
  const r = normalizeHtml({ ...i, html: i.html.replace('AggregateOffer', 'UnsupportedOffer') }).records[0];
  assert.ok(r?.kind === 'catalog-product'); assert.equal(r.data.priceRange.state, 'unknown');
});
test('listing only discovers explicit product family links', () => {
  const r = createSourceRegistry([plugin]).discover('softline', { url: 'https://store.softline.ru/kaspersky/', html: '<p class="b-product-item__title"><a data-family_id="3935" href="/kaspersky/product/">Product</a></p><a href="/contacts/">Contacts</a>', observedAt: '2026-11-26T15:00:00Z', provenance: 'replay' });
  assert.equal(r.links.length, 1); assert.equal(r.links[0]?.externalId, '3935'); assert.equal(r.coverage.status, 'partial');
});

test('family product page with embedded SKU JSON-LD nodes selects the family product', async () => {
  const i = await input();
  const skuScript = '<script type="application/ld+json">{"@type":"Product","name":"Astra Linux Special Edition SKU","sku":"SL-123","offers":{"@type":"Offer","price":"1000","priceCurrency":"RUB"}}</script>';
  const o = normalizeHtml({ ...i, html: i.html.replace('</body>', `${skuScript}</body>`) });
  const r = o.records[0];
  assert.ok(r?.kind === 'catalog-product');
  assert.equal(r.data.priceRange.state, 'known');
});
