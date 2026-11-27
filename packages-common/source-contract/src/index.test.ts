import { test } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { createSourceRegistry, fieldSchema, decimalSchema, sourceTimeSchema, collectionSchema, SourceCapabilityError, publicNotices } from './index.js';
const evidence = [{ observationId: 'obs', artifactSha256: 'a'.repeat(64), locator: { kind: 'json-pointer', value: '/price' } }];
test('facts preserve unknown vs zero, require evidence and reject floating money', () => {
  const price = fieldSchema(decimalSchema);
  assert.equal(price.safeParse({ state: 'known', value: '0.00', evidence }).success, true);
  assert.equal(price.safeParse({ state: 'unknown', reason: 'not-read', evidence: [] }).success, true);
  assert.equal(price.safeParse({ state: 'known', value: '1.20', evidence: [] }).success, false);
  assert.equal(price.safeParse({ state: 'known', value: 1.2, evidence }).success, false);
  assert.equal(price.safeParse({ state: 'unknown', reason: 'not-read', value: '0', evidence: [] }).success, false);
});
test('unread collections and ambiguous timezone cannot claim known data', () => {
  assert.equal(collectionSchema(z.string()).safeParse({ completeness: 'not-read', entries: ['x'] }).success, false);
  assert.equal(sourceTimeSchema.safeParse({ raw: '26.11.2026', precision: 'date', localValue: '2026-11-26', timeZone: { state: 'unknown', reason: 'not-published', evidence: [] }, instantUtc: '2026-11-26T00:00:00Z' }).success, false);
});
test('registry rejects duplicates, unsupported capabilities and invalid plugin output', () => {
  const prepared = { id: 'test-source', label: 'Test', version: '1', adapter: { kind: 'prepared' as const, reason: 'No validated fixture' } };
  assert.throws(() => createSourceRegistry([prepared, prepared]), /Duplicate/);
  const registry = createSourceRegistry([prepared]);
  assert.throws(() => registry.discover('test-source', {}), SourceCapabilityError);
  assert.throws(() => registry.normalize('missing', {}), /Unknown source/);
  const invalid = createSourceRegistry([{ ...prepared, adapter: { kind: 'listing', discover: () => ({ links: [] }) } }]);
  assert.throws(() => invalid.discover('test-source', { url: 'https://example.test', html: '', observedAt: '2026-11-26T00:00:00Z', provenance: 'replay' }), z.ZodError);
});

test('normalization validates complete envelopes and rejects forged plugin identity', () => {
  const observation = {
    schemaVersion: 1, observationId: 'obs', observedVia: { platform: 'test-source', section: null, tenant: null },
    sourceUrl: 'https://example.test/item', observedAt: '2026-11-26T00:00:00Z', transport: 'api-json', provenance: 'replay', parserVersion: '1',
    rawArtifact: { uri: 'snapshots/item.json', sha256: 'a'.repeat(64), mediaType: 'application/json' },
    completeness: { listing: 'not-read', detail: 'partial', items: 'not-read', attachments: 'not-read' },
    records: [{ kind: 'unclassified', identity: { sourceRecordKey: 'test-source:001', originPlatform: { state: 'known', value: 'test-source', evidence }, canonicalUrl: { state: 'known', value: 'https://example.test/item', evidence }, identifiers: [{ namespace: 'test-source:item', value: '001', scope: 'procedure' }], relatedRecords: [] }, description: { state: 'unknown', reason: 'not-read', evidence: [] } }], issues: [],
  };
  const registry = createSourceRegistry([{ id: 'test-source', label: 'Test', version: '1', adapter: { kind: 'normalizer', normalize: input => input } }]);
  assert.equal(registry.normalize('test-source', observation).records[0]?.identity.identifiers[0]?.value, '001');
  assert.throws(() => registry.normalize('test-source', { ...observation, observedVia: { platform: 'other-source', section: null, tenant: null } }), /identity/);
  assert.throws(() => registry.normalize('test-source', { ...observation, schemaVersion: 2 }), z.ZodError);
});

test('publicNotices maps optional price, method, stage, organizer and api-json metadata while preserving minimal defaults', () => {
  const minimal = publicNotices({
    url: 'https://example.test/list',
    html: '<html>ok</html>',
    observedAt: '2026-11-27T12:00:00Z',
    provenance: 'replay',
    artifactUri: 'fixtures/min.html',
  }, 'example', '0.1.0', 'public', [{
    id: '101',
    url: 'https://example.test/101',
    title: 'Поставка ПО',
    description: 'Описание',
    locator: 'h1',
  }]);
  assert.equal(minimal.transport, 'http-html');
  assert.equal(minimal.records[0]?.kind, 'procurement');
  if (minimal.records[0]?.kind === 'procurement') {
    assert.equal(minimal.records[0].data.prices.completeness, 'not-read');
    assert.equal(minimal.records[0].data.procedure.method.state, 'unknown');
    assert.equal(minimal.records[0].data.stage.state, 'unknown');
  }

  const rich = publicNotices({
    url: 'https://api.example.test/items',
    html: '{"ok":true}',
    observedAt: '2026-11-27T12:00:00Z',
    provenance: 'live',
    artifactUri: 'fixtures/rich.json',
  }, 'example', '0.2.0', 'api', [{
    id: '202',
    url: 'https://api.example.test/items?id=202',
    title: 'Лицензии Kaspersky',
    description: 'Запрос КП',
    locator: '/list/0',
    buyer: 'ООО Покупатель',
    organizer: 'ООО Организатор',
    method: 'Запрос КП',
    stage: 'accepting',
    rawStatus: 'Приём заявок',
    amount: '177800.00',
    currency: 'RUB',
    priceKind: 'initial',
    priceQuote: '177 800,00 ₽',
    delivery: 'г. Москва',
  }], { transport: 'api-json', mediaType: 'application/json' });
  assert.equal(rich.transport, 'api-json');
  assert.equal(rich.rawArtifact.mediaType, 'application/json');
  const rec = rich.records[0];
  assert.ok(rec?.kind === 'procurement');
  assert.equal(rec.data.parties.entries.length, 2);
  assert.equal(rec.data.procedure.method.state === 'known' && rec.data.procedure.method.value, 'Запрос КП');
  assert.equal(rec.data.stage.state === 'known' && rec.data.stage.value, 'accepting');
  assert.equal(rec.data.prices.completeness, 'partial');
  assert.equal(rec.data.prices.entries[0]?.amount.state === 'known' && rec.data.prices.entries[0].amount.value, '177800.00');
  assert.equal(rec.data.terms.delivery.state === 'known' && rec.data.terms.delivery.value, 'г. Москва');
});
