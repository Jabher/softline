import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sourceRegistry } from './index.js';
import { createSourceRegistry, discoverHtmlLinks, SourceCapabilityError } from '@forge/source-contract';
const listing = { url: 'https://www.b2b-center.ru/search/', html: '<a href="/search/number/l123-1/">aggregate</a><a href="/market/software/tender-123/">direct</a><a href="https://evil.test/search/number/l9/">evil</a>', observedAt: '2026-11-26T00:00:00Z', provenance: 'replay' };
test('B2B aggregate identities stay distinct and prepared sources cannot pretend to scan', () => {
  const found = sourceRegistry.discover('b2b-center', listing);
  assert.deepEqual(found.links.map(x => x.externalId), ['aggregate:l123-1', '123']);
  assert.equal(found.coverage.status, 'partial');
  assert.throws(() => sourceRegistry.discover('bidzaar', listing), SourceCapabilityError);
});
test('new source is injectable without editing a central source enum', () => {
  const registry = createSourceRegistry([{ id: 'custom-market', label: 'Custom', version: '1', adapter: { kind: 'listing', discover: input => discoverHtmlLinks('custom-market', input, url => url.hostname === 'example.test' ? '1' : null) } }]);
  assert.equal(registry.discover('custom-market', { ...listing, url: 'https://example.test', html: '<a href="/item/1">item</a>' }).links[0]?.sourceId, 'custom-market');
});
