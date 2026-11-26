import { test } from 'node:test';
import assert from 'node:assert/strict';
import { discoverLinks, runSourceScan } from './index.js';

test('B2B adapter keeps only its procedure links and reports partial coverage', () => {
  const result = discoverLinks('b2b-center', { url: 'https://www.b2b-center.ru/app/next/market-search/', html: '<a href="/market/software/tender-4616516/">one</a><a href="https://evil.example/market/x/tender-9/">bad</a><a href="/market/software/tender-4616516/?x=1">duplicate</a>', observedAt: '2026-11-26T00:00:00Z', provenance: 'replay' });
  assert.deepEqual(result.links.map((link) => link.externalId), ['4616516']);
  assert.equal(result.coverage.status, 'partial');
});

test('Fabrikant adapter recognizes public procedure URL', () => {
  const result = discoverLinks('fabrikant', { url: 'https://soap4.fabrikant.ru/44/catalog/procedure/published', html: '<a href="/44/procedure/okb20/0372200115726000062?backurl=x">proc</a>', observedAt: '2026-11-26T00:00:00Z', provenance: 'replay' });
  assert.equal(result.links[0]?.externalId, '0372200115726000062');
});

test('one-page replay scan retains partial coverage and incomplete extraction', async () => {
  const detailUrl = 'https://www.b2b-center.ru/market/software/tender-4616516/';
  const reader = { readHtml: async () => ({ url: 'https://www.b2b-center.ru/app/next/market-search/', html: `<a href="${detailUrl}">link</a>`, observedAt: '2026-11-26T00:00:00Z' }), read: async () => ({ url: detailUrl, text: 'Закупка ПО', complete: true }) };
  const fixedModel = { completeJson: async () => ({ value: { title: 'Закупка ПО', customer: null, publishedAt: null, deadline: null, status: 'unknown', amountKopecks: null, currency: null, isSoftware: null, simplified: null, mspOnly: null, hasSpecification: null, payment: null, contract: null, delivery: null, quoteValidUntil: null, items: [], evidence: [{ field: 'title', quote: 'Закупка ПО' }] }, usage: { provider: 'replay', model: 'fixture', inputTokens: null, outputTokens: null } }) };
  const result = await runSourceScan('b2b-center', 'https://www.b2b-center.ru/app/next/market-search/', { reader, fixedModel, observedAt: '2026-11-26T00:00:00Z', provenance: 'replay' });
  assert.equal(result.coverage.status, 'partial');
  assert.equal(result.coverage.read, 1);
  assert.equal(result.procurements.length, 1);
  assert.equal(result.procurements[0]?.features.find((feature) => feature.featureId === 'extraction.complete')?.value, false);
});

test('failed detail read remains a report row with unknown facts', async () => {
  const detailUrl = 'https://www.b2b-center.ru/market/software/tender-123456/';
  const reader = { readHtml: async () => ({ url: 'https://www.b2b-center.ru/app/next/market-search/', html: `<a href="${detailUrl}">link</a>`, observedAt: '2026-11-26T00:00:00Z' }), read: async () => { throw new Error('blocked'); } };
  const model = { completeJson: async () => { throw new Error('Model should not be called'); } };
  const result = await runSourceScan('b2b-center', 'https://www.b2b-center.ru/app/next/market-search/', { reader, fixedModel: model, observedAt: '2026-11-26T00:00:00Z', provenance: 'replay' });
  assert.equal(result.procurements.length, 1);
  assert.equal(result.procurements[0]?.externalId, '123456');
  assert.equal(result.procurements[0]?.amountKopecks, null);
  assert.equal(result.procurements[0]?.features.find((feature) => feature.featureId === 'extraction.complete')?.value, false);
  assert.equal(result.errors[0]?.stage, 'read');
});
