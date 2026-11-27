import { test } from 'node:test';
import assert from 'node:assert/strict';
import { procurementSchema, productSchema } from '@forge/domain';
import { matchOffer } from './index.js';

const requirement = { id: 'r1', itemId: 'i1', featureId: 'license.metric', importance: 'mandatory' as const, operator: 'eq' as const, value: 'user', evidence: [] };
const procurement = procurementSchema.parse({ id: 'p', externalId: 'p', sourceId: 'replay', url: 'https://example.org/p', title: 'License', customer: null, observedAt: '2026-11-26T00:00:00Z', publishedAt: null, deadline: null, provenance: 'replay', documentId: 'd', status: 'open', amountKopecks: 1_000_000, currency: 'RUB', isSoftware: true, simplified: true, mspOnly: false, hasSpecification: null, payment: null, contract: null, delivery: null, quoteValidUntil: null, features: [{ featureId: 'extraction.complete', status: 'known', value: true, evidence: [] }], items: [{ id: 'i1', name: 'License', quantity: 11, unit: 'user', requirements: [requirement] }] });
const product = productSchema.parse({ id: 'sku1', sku: 'SKU-1', name: 'License', url: 'https://example.org/sku1', category: 'software', licenseKind: 'new', unit: 'user', packSize: 5, priceKopecks: 100_000, vatRate: 22, taxTreatment: 'vat', taxBasis: 'included', observedAt: '2026-11-26T00:00:00Z', provenance: 'replay', features: [] });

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

test('taxBasis normalization compares 22% VAT included/excluded against NMTs and handles vat-0/no-vat', () => {
  const netProcurement = procurementSchema.parse({
    ...procurement,
    amountKopecks: 300_000,
    taxBasis: 'excluded',
  });
  const grossVatProduct = productSchema.parse({
    ...product,
    priceKopecks: 122_000, // 3 packs = 366_000 gross, 300_000 net (22% VAT)
    vatRate: 22,
    taxTreatment: 'vat',
    taxBasis: 'included',
  });
  const matchedNet = matchOffer(netProcurement, [grossVatProduct], { i1: ['sku1'] });
  assert.equal(matchedNet.status, 'ready');
  assert.equal(matchedNet.totalKopecks, 366_000);

  const grossProcurement = procurementSchema.parse({
    ...procurement,
    amountKopecks: 365_000,
    taxBasis: 'included',
  });
  const netVatProduct = productSchema.parse({
    ...product,
    priceKopecks: 100_000, // 3 packs = 300_000 net -> 366_000 gross > 365_000 NMTs
    vatRate: 22,
    taxTreatment: 'vat',
    taxBasis: 'excluded',
  });
  const exceededGross = matchOffer(grossProcurement, [netVatProduct], { i1: ['sku1'] });
  assert.equal(exceededGross.status, 'needs-review');
  assert.ok(exceededGross.reasons.some((r) => r.includes('НМЦ')));

  const unknownBasisExceeded = matchOffer(
    procurementSchema.parse({ ...procurement, amountKopecks: 200_000, taxBasis: 'unknown' }),
    [product],
    { i1: ['sku1'] },
  );
  assert.equal(unknownBasisExceeded.status, 'needs-review');
  assert.ok(unknownBasisExceeded.reasons.some((r) => r.includes('базис НДС НМЦ неизвестен')));

  const noVatProduct = productSchema.parse({
    ...product,
    vatRate: null,
    taxTreatment: 'no-vat',
    taxBasis: 'unknown',
  });
  assert.equal(matchOffer(netProcurement, [noVatProduct], { i1: ['sku1'] }).status, 'ready');

  const vatZeroProduct = productSchema.parse({
    ...product,
    vatRate: 0,
    taxTreatment: 'vat-0',
    taxBasis: 'included',
  });
  assert.equal(matchOffer(netProcurement, [vatZeroProduct], { i1: ['sku1'] }).status, 'ready');
});

test('normalizes Russian metric synonyms, accepts generic усл ед as needs-review, and deprioritizes media packs', () => {
  const devSku = productSchema.parse({
    ...product,
    id: 'dev1',
    sku: 'DEV-1',
    unit: 'устройство',
    packSize: 1,
    priceKopecks: 200_000,
    features: [],
  });
  const mediaBox = productSchema.parse({
    ...product,
    id: 'box1',
    sku: 'BOX-WSFULL',
    unit: 'шт',
    packSize: 1,
    priceKopecks: 145_000,
    features: [{ featureId: 'softline.mediaPack', status: 'known', value: true, evidence: [] }],
  });

  // Concrete synonym ПК -> устройство matches ready
  const pkOffer = matchOffer(
    procurementSchema.parse({
      ...procurement,
      items: [{ id: 'i1', name: 'License', quantity: 2, unit: 'ПК', requirements: [] }],
    }),
    [devSku],
    { i1: ['dev1'] },
  );
  assert.equal(pkOffer.status, 'ready');
  assert.equal(pkOffer.lines[0]?.product.sku, 'DEV-1');

  // Generic unit усл ед matches реальную лицензию (not cheaper media-pack!) with needs-review
  const genericOffer = matchOffer(
    procurementSchema.parse({
      ...procurement,
      items: [{ id: 'i1', name: 'License', quantity: 1, unit: 'усл ед', requirements: [] }],
    }),
    [mediaBox, devSku],
    { i1: ['box1', 'dev1'] },
  );
  assert.equal(genericOffer.status, 'needs-review');
  assert.equal(genericOffer.lines[0]?.product.sku, 'DEV-1');
  assert.ok(genericOffer.reasons.some((r) => r.includes('Обобщённая единица закупки')));

  // Distinct concrete Russian units (сервер vs пользователь) remain hard unmatched
  const srvSku = productSchema.parse({ ...devSku, id: 'srv1', sku: 'SRV-1', unit: 'сервер' });
  const mismatchOffer = matchOffer(
    procurementSchema.parse({
      ...procurement,
      items: [{ id: 'i1', name: 'License', quantity: 1, unit: 'пользователь', requirements: [] }],
    }),
    [srvSku],
    { i1: ['srv1'] },
  );
  assert.equal(mismatchOffer.status, 'unmatched');
});
