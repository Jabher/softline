import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { normalizeHtml } from '@forge/source-b2b-center';
import { projectObservation, semanticHash } from './normalized-projection.js';
test('projection never labels foreign currency as RUB and preserves zero quantity in source features', async () => {
  const html = await readFile(new URL('../../../packages-processing-steps/source-b2b-center/src/fixtures/aggregate.html', import.meta.url), 'utf8');
  const input = { html, url: 'https://www.b2b-center.ru/search/number/l15466656-3-9-1/', observedAt: '2026-11-26T14:00:00Z', artifactUri: 'fixture.html', provenance: 'replay' };
  const observation = normalizeHtml(input); const record = observation.records[0]; assert.ok(record?.kind === 'procurement');
  assert.equal(semanticHash(observation), semanticHash(normalizeHtml({ ...input, observedAt: '2026-11-26T15:00:00Z' })));
  const price = record.data.prices.entries[0]; assert.ok(price?.currency.state === 'known'); price.currency.value = 'USD';
  const quantity = record.data.unassignedItems.entries[0]?.quantity; assert.ok(quantity?.state === 'known'); quantity.value = '0';
  const projected = projectObservation(observation)[0]; assert.ok(projected);
  assert.equal(projected.amountKopecks, null);
  assert.equal(projected.items[0]?.quantity, null);
  assert.match(String(projected.features.find(f => f.featureId === 'items.source-quantities')?.value), /"value":"0"/);
});

test('full position context is not truncated to the length of an evidence excerpt', async () => {
  const html = await readFile(new URL('../../../packages-processing-steps/source-b2b-center/src/fixtures/aggregate.html', import.meta.url), 'utf8');
  const observation = normalizeHtml({ html, url: 'https://www.b2b-center.ru/search/number/l15466656-3-9-1/', observedAt: '2026-11-26T14:00:00Z', artifactUri: 'fixture.html', provenance: 'replay' });
  const record = observation.records[0]; assert.ok(record?.kind === 'procurement');
  const item = record.data.unassignedItems.entries[0]; assert.ok(item?.description.state === 'known');
  item.description.value = 'Полное описание '.repeat(100) + 'Обязательное шифрование';
  const result = projectObservation(observation)[0];
  const context = result?.features.find(f => f.featureId === 'items.source-context');
  assert.ok(typeof context?.value === 'string');
  assert.match(context.value, /Обязательное шифрование/);
  assert.match(context.value, /Количество по карточке: 1 усл ед/);
});
