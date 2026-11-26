import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument } from 'pdf-lib';
import { procurementSchema, productSchema, type Offer } from '@forge/domain';
import { generateQuotation, quotationReadiness } from './index.js';

const procurement = procurementSchema.parse({
  id: 'p-1', externalId: 'ext-1', sourceId: 'market', url: 'https://example.test/p-1', title: 'ПО', customer: 'АО Заказчик',
  observedAt: '2026-11-26T09:00:00Z', publishedAt: null, deadline: '2026-12-01T12:00:00Z', provenance: 'live',
  documentId: 'd-1', status: 'open', amountKopecks: 200_000, currency: 'RUB', isSoftware: true, simplified: true,
  mspOnly: false, hasSpecification: true, payment: 'Постоплата 30 дней', contract: null, delivery: 'В течение 5 дней',
  quoteValidUntil: '2026-12-01T12:00:00Z', features: [], items: [{ id: 'i-1', name: 'Лицензия', quantity: 1, unit: 'шт', requirements: [] }],
});
const product = productSchema.parse({
  id: 'prod-1', sku: 'SKU-1', name: 'Лицензия программного обеспечения', url: 'https://example.test/product',
  category: 'software', licenseKind: 'new', unit: 'шт', packSize: 1, priceKopecks: 120_000, vatRate: 20,
  observedAt: '2026-11-26T08:00:00Z', provenance: 'live', features: [],
});
const offer: Offer = { procurementId: 'p-1', status: 'ready', lines: [{ itemId: 'i-1', product, packs: 1, quantity: 1, totalKopecks: 120_000, reasons: [] }], totalKopecks: 120_000, reasons: [] };
const line = offer.lines[0];
if (!line) throw new Error('Test fixture line missing');

test('quotation readiness requires confirmed amounts and live provenance; PDFs open', async () => {
  assert.equal(quotationReadiness(procurement, offer).status, 'ready');
  assert.equal(quotationReadiness(procurement, { ...offer, lines: [{ ...line, totalKopecks: 119_999 }], totalKopecks: 119_999 }).status, 'draft');
  assert.equal(quotationReadiness({ ...procurement, items: [...procurement.items, { id: 'i-2', name: 'Поддержка', quantity: 1, unit: 'шт', requirements: [] }] }, offer).status, 'draft');
  const ready = await PDFDocument.load(await generateQuotation(procurement, offer, { issuedAt: '2026-11-26T10:00:00Z' }));
  assert.equal(ready.getPageCount(), 1);
  const draftOffer: Offer = { ...offer, lines: [{ ...line, product: { ...product, priceKopecks: null, provenance: 'mock' }, totalKopecks: null }], totalKopecks: null };
  const readiness = quotationReadiness(procurement, draftOffer);
  assert.equal(readiness.status, 'draft');
  assert.ok(readiness.reasons.some(reason => reason.includes('Цена')));
  const draft = await PDFDocument.load(await generateQuotation(procurement, draftOffer));
  assert.equal(draft.getPageCount(), 1);
});

test('many long quote lines are paginated', async () => {
  const many: Offer = {
    ...offer,
    lines: Array.from({ length: 20 }, (_, index) => ({ ...line, itemId: `i-${index}`, product: { ...product, sku: `SKU-${index}`, name: `Очень длинное название программного обеспечения и лицензии ${index}` } })),
    totalKopecks: 20 * 120_000,
  };
  const manyProcurement = { ...procurement, items: Array.from({ length: 20 }, (_, index) => ({ id: `i-${index}`, name: `Позиция ${index}`, quantity: 1, unit: 'шт', requirements: [] })) };
  const pdf = await PDFDocument.load(await generateQuotation(manyProcurement, many));
  assert.ok(pdf.getPageCount() > 1);
});
