import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PageReadError, readDocument, createSamosborHttpTransport } from './index.js';

test('replay document is hashed and incomplete read is rejected', async () => {
  const reader = { read: async () => ({ url: 'https://example.org/1', text: 'Full text', complete: true }) };
  const doc = await readDocument('https://example.org/1', { reader, observedAt: '2026-11-26T00:00:00Z', provenance: 'replay' });
  assert.equal(doc.provenance, 'replay');
  assert.equal(doc.contentHash.length, 64);
  await assert.rejects(readDocument(doc.url, { reader: { read: async () => ({ ...await reader.read(), complete: false }) }, observedAt: doc.observedAt, provenance: 'replay' }), PageReadError);
});

test('Samosbor response readiness is checked', async () => {
  const transport = createSamosborHttpTransport({ baseUrl: 'http://localhost:3006', token: 'test', fetchImpl: async () => Response.json({ ok: true, document: { body: 'text', meta: { url: 'https://example.org', observedAt: '2026-11-26T00:00:00Z', status: 200, truncated: false, readiness: 'unconfirmed' } } }) });
  await assert.rejects(transport.read('https://example.org'), PageReadError);
});
