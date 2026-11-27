import { test } from 'node:test';
import assert from 'node:assert/strict';
import { procurementSchema, productSchema } from '@forge/domain';
import { matchOffer, buildProcurementProjection, buildCandidateIdsByItem } from './index.js';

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

test('partial lot coverage returns needs-review with matched Softline lines instead of unmatched', () => {
  const mixedProcurement = procurementSchema.parse({
    ...procurement,
    items: [
      { id: 'i1', name: 'Softline Product', quantity: 1, unit: 'шт', requirements: [] },
      { id: 'i2', name: 'Outside Catalog Product', quantity: 2, unit: 'шт', requirements: [] },
    ],
  });
  const unpriced = productSchema.parse({ ...product, id: 'sku-1', priceKopecks: null, unit: 'шт', packSize: 1 });
  const offer = matchOffer(mixedProcurement, [unpriced], { i1: ['sku-1'] });
  assert.equal(offer.status, 'needs-review');
  assert.equal(offer.lines.length, 1);
  assert.equal(offer.lines[0]?.itemId, 'i1');
  assert.equal(offer.totalKopecks, null);
  assert.ok(offer.reasons.some((r) => r.includes('Частичное покрытие лота: подобрано 1 из 2 позиций')));
});

test('price-free SKU selection honors perpetual license.term, DVD mediaPack fallback to placeholder, and minimal pack overage', () => {
  const annual = productSchema.parse({
    ...product,
    id: 'cp-annual',
    sku: '+0410448',
    name: 'КриптоПро CSP 5.0 годовая',
    unit: 'устройство',
    packSize: 1,
    priceKopecks: null,
    taxTreatment: 'unknown',
    vatRate: null,
    features: [
      { featureId: 'softline.familyId', status: 'known', value: '22268', evidence: [] },
      { featureId: 'license.term', status: 'known', value: 'P12M', evidence: [] },
    ],
  });
  const perpetual = productSchema.parse({
    ...product,
    id: 'cp-perp',
    sku: '+0257017',
    name: 'КриптоПро CSP 5.0 бессрочная',
    unit: 'лицензия',
    packSize: 1,
    priceKopecks: null,
    taxTreatment: 'unknown',
    vatRate: null,
    features: [
      { featureId: 'softline.familyId', status: 'known', value: '22268', evidence: [] },
      { featureId: 'license.term', status: 'known', value: 'perpetual', evidence: [] },
    ],
  });
  const placeholder = productSchema.parse({
    ...product,
    id: 'softline:family:22268',
    sku: 'По запросу',
    name: 'Программа КриптоПро CSP 5.0',
    unit: 'шт',
    packSize: 1,
    priceKopecks: null,
    taxTreatment: 'unknown',
    vatRate: null,
    features: [
      { featureId: 'softline.familyId', status: 'known', value: '22268', evidence: [] },
      { featureId: 'softline.isPlaceholder', status: 'known', value: true, evidence: [] },
    ],
  });

  const proj = buildProcurementProjection(
    {
      id: 'doc-cp',
      url: 'https://example.org/cp',
      status: 'open',
      observedAt: '2026-11-27T10:00:00Z',
      items: [
        { id: 'pos1', name: 'Лицензия на право использования СКЗИ "КриптоПро CSP" версии 5.0, бессрочная', quantity: 1, unit: 'шт' },
        { id: 'pos2', name: 'Дистрибутив СКЗИ "КриптоПро CSP" версии 5.0 на DVD. Формуляры', quantity: 1, unit: 'шт' },
        { id: 'pos3', name: 'Дистрибутив ViPNet Client', quantity: 1, unit: 'шт' },
      ],
    },
    {
      requirements: [
        { scope: 'commercial', text: 'Оплата по факту поставки в течение 10 рабочих дней', quote: 'Оплата по факту поставки в течение 10 рабочих дней' },
        { scope: 'commercial', text: 'Срок поставки: 5 рабочих дней', quote: 'Срок поставки: 5 рабочих дней' },
      ],
      positions: [
        { number: 1, route: 'named-product', status: 'needs-review', identity: { matches: [{ id: 'softline:22268', name: 'КриптоПро' }] }, metrics: {} },
        { number: 2, route: 'named-product', status: 'needs-review', identity: { matches: [{ id: 'softline:22268', name: 'КриптоПро' }] }, metrics: {} },
        { number: 3, category: false, status: 'outside-catalog' },
      ],
    },
  );

  // outside-catalog does not falsely fail extraction.complete, and commercial lot fields propagate
  assert.equal(proj.features.find((f) => f.featureId === 'extraction.complete')?.value, true);
  assert.match(proj.payment ?? '', /Оплата по факту/);
  assert.match(proj.delivery ?? '', /Срок поставки/);

  const catalog = [annual, perpetual, placeholder];
  const candIds = buildCandidateIdsByItem(
    proj,
    {
      positions: [
        { identity: { matches: [{ id: 'softline:22268' }] } },
        { identity: { matches: [{ id: 'softline:22268' }] } },
        { status: 'outside-catalog' },
      ],
    },
    catalog,
    { '22268': ['cp-annual', 'cp-perp'] },
    { '22268': 'softline:family:22268' },
  );

  const offer = matchOffer(proj, catalog, candIds);
  assert.equal(offer.status, 'needs-review');
  assert.equal(offer.lines.length, 2);
  assert.equal(offer.lines[0]?.product.sku, '+0257017');
  assert.equal(offer.lines[1]?.product.sku, 'По запросу');

  // Unpriced pack overage tie-breaking: packSize 5 beats packSize 10 for qty=4
  const p5 = productSchema.parse({ ...unpricedBase(product), id: 'p5', sku: 'P5', packSize: 5 });
  const p10 = productSchema.parse({ ...unpricedBase(product), id: 'p10', sku: 'P10', packSize: 10 });
  const packOffer = matchOffer(
    procurementSchema.parse({
      ...procurement,
      items: [{ id: 'i1', name: 'License', quantity: 4, unit: 'user', requirements: [] }],
    }),
    [p10, p5],
    { i1: ['p10', 'p5'] },
  );
  assert.equal(packOffer.lines[0]?.product.sku, 'P5');
  assert.equal(packOffer.lines[0]?.packs, 1);
});

function unpricedBase(base: typeof product) {
  return { ...base, priceKopecks: null };
}

test('derives isSoftware/simplified/mspOnly and falls back to vendor-level placeholder when edition is unspecified', () => {
  const kasperskyVendor = productSchema.parse({
    ...product,
    id: 'softline:vendor:kaspersky',
    sku: 'По запросу',
    name: 'Kaspersky (уточнить редакцию / продукт)',
    unit: 'шт',
    packSize: 1,
    priceKopecks: null,
    taxTreatment: 'unknown',
    vatRate: null,
    features: [
      { featureId: 'softline.vendorKey', status: 'known', value: 'kaspersky', evidence: [] },
      { featureId: 'softline.isPlaceholder', status: 'known', value: true, evidence: [] },
      { featureId: 'softline.isVendorFallback', status: 'known', value: true, evidence: [] },
    ],
  });

  const proj = buildProcurementProjection(
    {
      id: 'b2b-center:aggregate:l15472748-3-9-1',
      url: 'https://www.b2b-center.ru/market/l15472748-3-9-1/',
      status: 'open',
      amountKopecks: 4_633_200,
      currency: 'RUB',
      observedAt: '2026-11-27T16:00:00Z',
      features: [
        { featureId: 'procedure.method', status: 'known', value: 'ЗАПРОС ЦЕН', evidence: [] },
      ],
      items: [
        {
          id: 'b2b-center:aggregate:l15472748-3-9-1:position:1',
          name: 'Оказание услуг по передаче дистрибутива и простой (неисключительной) лицензии антивирусного ПО Kaspersky',
          quantity: 13,
          unit: 'шт',
        },
      ],
    },
    {
      positions: [
        {
          number: 1,
          route: 'named-product',
          status: 'needs-review',
          identity: {
            name: { value: 'Kaspersky (антивирусное программное обеспечение)', quote: 'Kaspersky' },
            matches: [],
            unresolved: [],
          },
        },
      ],
    },
  );

  assert.equal(proj.isSoftware, true);
  assert.equal(proj.simplified, true);
  assert.equal(proj.mspOnly, null);

  const candIds = buildCandidateIdsByItem(
    proj,
    {
      positions: [
        {
          number: 1,
          route: 'named-product',
          identity: {
            name: { value: 'Kaspersky (антивирусное программное обеспечение)' },
            matches: [],
          },
        },
      ],
    },
    [kasperskyVendor],
    {},
    {},
    { kaspersky: 'softline:vendor:kaspersky' },
    (text) => (/kaspersky/iu.test(text) ? 'kaspersky' : null),
  );
  const offer = matchOffer(proj, [kasperskyVendor], candIds);
  assert.equal(offer.status, 'needs-review');
  assert.equal(offer.lines.length, 1);
  assert.equal(offer.lines[0]?.product.sku, 'По запросу');
  assert.equal(offer.lines[0]?.quantity, 13);
  assert.ok(offer.reasons.some((r) => r.includes('Вендор Softline определён')));

  // Non-simplified auction and explicit MSP-only restriction
  const auctionProj = buildProcurementProjection(
    {
      id: 'auction-doc',
      features: [
        { featureId: 'procedure.method', status: 'known', value: 'ЗАКУПКА У ЕДИНСТВЕННОГО ПОСТАВЩИКА', evidence: [] },
      ],
      text: 'Участниками могут быть только субъекты МСП',
    },
    { positions: [{ number: 1, route: 'named-product', status: 'needs-review' }] },
  );
  assert.equal(auctionProj.simplified, false);
  assert.equal(auctionProj.mspOnly, true);
});

test('buildProcurementProjection falls back to party.organizer feature or attachmentTexts for customer while preferring explicit document.customer', () => {
  const fromFeature = buildProcurementProjection(
    {
      id: 'cust-feat',
      customer: null,
      features: [{ featureId: 'party.organizer', status: 'known', value: 'ООО Организатор', evidence: [] }],
    },
    { positions: [] },
  );
  assert.equal(fromFeature.customer, 'ООО Организатор');

  const fromAttachment = buildProcurementProjection(
    {
      id: 'cust-att',
      customer: null,
      attachmentTexts: [
        {
          status: 'complete',
          markdown:
            '2 | Заказчик (Организатор):ГАУЗ КО «Калужская поликлиника»Адрес заказчика (место нахождения):248000 | Контакт',
        },
      ],
    },
    { positions: [] },
  );
  assert.equal(fromAttachment.customer, 'ГАУЗ КО «Калужская поликлиника»');

  const explicit = buildProcurementProjection(
    {
      id: 'cust-explicit',
      customer: 'Явный Заказчик',
      features: [{ featureId: 'party.organizer', status: 'known', value: 'ООО Организатор', evidence: [] }],
    },
    { positions: [] },
  );
  assert.equal(explicit.customer, 'Явный Заказчик');
});
