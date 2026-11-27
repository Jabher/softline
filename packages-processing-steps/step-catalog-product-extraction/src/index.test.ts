import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCatalogProductProgram, validateProductKnowledge } from './index.js';

test('loadCatalogProductProgram loads catalog-product.scm', async () => {
  const program = await loadCatalogProductProgram();
  assert.match(program, /agent\/product/);
});

test('validateProductKnowledge accepts verbatim capability quotes and rejects absent quotes or malformed payloads', () => {
  const source = { text: 'Антивирус для рабочих станций с модулем EDR.' };
  const valid = validateProductKnowledge(source, {
    description: 'Защита рабочих станций',
    capabilities: [{ scope: 'product', text: 'Модуль EDR', quote: 'модулем EDR' }],
  });
  assert.equal(valid.capabilities.length, 1);

  assert.throws(
    () =>
      validateProductKnowledge(source, {
        description: 'Защита рабочих станций',
        capabilities: [{ scope: 'product', text: 'DLP', quote: 'модуль DLP' }],
      }),
    /Product quote absent from source/,
  );

  assert.throws(() => validateProductKnowledge(source, { description: '', capabilities: [] }));
});
