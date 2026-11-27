import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument } from 'pdf-lib';
import { procurementSchema, productSchema, type Offer } from '@forge/domain';
import {
  buildQuotationTaxNotes,
  generateQuotation,
  quotationReadiness,
  summarizeLineTax,
} from './index.js';

const procurement = procurementSchema.parse({
  id: 'p-1',
  externalId: 'ext-1',
  sourceId: 'market',
  url: 'https://example.test/p-1',
  title: 'ПО',
  customer: 'АО Заказчик',
  observedAt: '2026-11-26T09:00:00Z',
  publishedAt: null,
  deadline: '2026-12-01T12:00:00Z',
  provenance: 'live',
  documentId: 'd-1',
  status: 'open',
  amountKopecks: 200_000,
  currency: 'RUB',
  isSoftware: true,
  simplified: true,
  mspOnly: false,
  hasSpecification: true,
  payment: 'Постоплата 30 дней',
  contract: null,
  delivery: 'В течение 5 дней',
  quoteValidUntil: '2026-12-01T12:00:00Z',
  features: [],
  items: [{ id: 'i-1', name: 'Лицензия', quantity: 1, unit: 'шт', requirements: [] }],
});

const product = productSchema.parse({
  id: 'prod-1',
  sku: 'SKU-1',
  name: 'Лицензия программного обеспечения',
  url: 'https://example.test/product',
  category: 'software',
  licenseKind: 'new',
  unit: 'шт',
  packSize: 1,
  priceKopecks: 122_000,
  vatRate: 22,
  taxTreatment: 'vat',
  taxBasis: 'included',
  observedAt: '2026-11-26T08:00:00Z',
  provenance: 'live',
  features: [],
});

const offer: Offer = {
  procurementId: 'p-1',
  status: 'ready',
  lines: [{ itemId: 'i-1', product, packs: 1, quantity: 1, totalKopecks: 122_000, reasons: [] }],
  totalKopecks: 122_000,
  reasons: [],
};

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
  assert.ok(readiness.reasons.some((reason) => reason.includes('Цена')));
  const draft = await PDFDocument.load(await generateQuotation(procurement, draftOffer));
  assert.equal(draft.getPageCount(), 1);
});

test('many long quote lines are paginated', async () => {
  const many: Offer = {
    ...offer,
    lines: Array.from({ length: 20 }, (_, index) => ({
      ...line,
      itemId: `i-${index}`,
      product: { ...product, sku: `SKU-${index}`, name: `Очень длинное название программного обеспечения и лицензии ${index}` },
    })),
    totalKopecks: 20 * 122_000,
  };
  const manyProcurement = {
    ...procurement,
    items: Array.from({ length: 20 }, (_, index) => ({ id: `i-${index}`, name: `Позиция ${index}`, quantity: 1, unit: 'шт', requirements: [] })),
  };
  const pdf = await PDFDocument.load(await generateQuotation(manyProcurement, many));
  assert.ok(pdf.getPageCount() > 1);
});

test('distinguishes vat 22% (included/excluded), vat-0 registry privilege, and no-vat', async () => {
  const includedSummary = summarizeLineTax(line);
  assert.equal(includedSummary.kind, 'vat');
  assert.equal(includedSummary.vatKopecks, 22_000);
  assert.equal(includedSummary.grossKopecks, 122_000);

  const excludedLine = {
    ...line,
    product: { ...product, priceKopecks: 100_000, taxTreatment: 'vat' as const, taxBasis: 'excluded' as const, vatRate: 22 },
    totalKopecks: 100_000,
  };
  const excludedSummary = summarizeLineTax(excludedLine);
  assert.equal(excludedSummary.vatKopecks, 22_000);
  assert.equal(excludedSummary.grossKopecks, 122_000);

  const vat0Product = { ...product, taxTreatment: 'vat-0' as const, vatRate: 0 };
  const vat0Offer: Offer = {
    ...offer,
    lines: [{ ...line, product: vat0Product }],
  };
  assert.equal(quotationReadiness(procurement, vat0Offer).status, 'ready');
  assert.equal(summarizeLineTax(vat0Offer.lines[0]!).vatText, '0,00 (0%)');
  const vat0Notes = buildQuotationTaxNotes(vat0Offer);
  assert.equal(vat0Notes.vatTotalText, '0,00 (0%)');
  assert.match(vat0Notes.taxParagraph, /Реестр российского ПО/);

  const noVatProduct = { ...product, taxTreatment: 'no-vat' as const, vatRate: null, taxBasis: 'unknown' as const };
  const noVatOffer: Offer = {
    ...offer,
    lines: [{ ...line, product: noVatProduct }],
  };
  assert.equal(quotationReadiness(procurement, noVatOffer).status, 'ready');
  assert.equal(summarizeLineTax(noVatOffer.lines[0]!).vatText, 'Без НДС');
  const noVatNotes = buildQuotationTaxNotes(noVatOffer);
  assert.equal(noVatNotes.vatTotalText, 'Без НДС');
  assert.match(noVatNotes.taxParagraph, /НДС не облагается/);

  const mixedProcurement = {
    ...procurement,
    items: [
      { id: 'i-1', name: 'ПО 22%', quantity: 1, unit: 'шт', requirements: [] },
      { id: 'i-2', name: 'ПО 0%', quantity: 1, unit: 'шт', requirements: [] },
    ],
  };
  const mixedOffer: Offer = {
    ...offer,
    lines: [
      { ...line, itemId: 'i-1', product },
      { ...line, itemId: 'i-2', product: vat0Product },
    ],
    totalKopecks: 244_000,
  };
  const mixedNotes = buildQuotationTaxNotes(mixedOffer);
  assert.ok(mixedNotes.vatZeroFootnote?.includes('Реестр российского ПО'));
  const mixedPdf = await PDFDocument.load(await generateQuotation(mixedProcurement, mixedOffer));
  assert.equal(mixedPdf.getPageCount(), 1);
});

test('qualify rejection forces quotation readiness to draft with explicit reasons', async () => {
  const expired = quotationReadiness(procurement, offer, { issuedAt: '2026-12-02T00:00:00Z' });
  assert.equal(expired.status, 'draft');
  assert.ok(expired.reasons.some((r) => r.includes('Срок подачи истёк')));

  const mspRejected = quotationReadiness({ ...procurement, mspOnly: true }, offer);
  assert.equal(mspRejected.status, 'draft');
  assert.ok(mspRejected.reasons.some((r) => r.includes('Только МСП')));

  const pdf = await PDFDocument.load(await generateQuotation({ ...procurement, mspOnly: true }, offer));
  assert.match(pdf.getTitle() ?? '', /черновик/);
});

test('price-free draft offer renders valid draft PDF and uses price-free tax summary', async () => {
  const placeholderProduct = {
    ...product,
    id: 'softline:family:3953',
    sku: 'По запросу',
    name: 'Kaspersky Endpoint Security для бизнеса Стандартный',
    priceKopecks: null,
    vatRate: null,
    taxTreatment: 'unknown' as const,
    taxBasis: 'unknown' as const,
  };
  const unpricedSku = {
    ...product,
    id: 'softline:+0257017',
    sku: '+0257017',
    priceKopecks: null,
    vatRate: null,
    taxTreatment: 'unknown' as const,
    taxBasis: 'unknown' as const,
  };
  const draftOnlyOffer: Offer = {
    procurementId: procurement.id,
    status: 'needs-review',
    lines: [
      { itemId: 'i-1', product: unpricedSku, packs: 2, quantity: 2, totalKopecks: null, reasons: ['Подтверждённая цена недоступна'] },
      { itemId: 'i-2', product: placeholderProduct, packs: 0, quantity: 0, totalKopecks: null, reasons: ['Артикул и цена требуют уточнения в конфигураторе / у пресейла'] },
    ],
    totalKopecks: null,
    reasons: ['Частичное покрытие лота'],
  };
  const notes = buildQuotationTaxNotes(draftOnlyOffer);
  assert.equal(notes.vatTotalText, '—');
  assert.equal(notes.summaryGrossKopecks, null);
  assert.match(notes.taxParagraph, /Заготовка КП без цен/);
  assert.equal(quotationReadiness(procurement, draftOnlyOffer).status, 'draft');

  const pdf = await PDFDocument.load(await generateQuotation(procurement, draftOnlyOffer));
  assert.equal(pdf.getPageCount(), 1);
  assert.match(pdf.getTitle() ?? '', /черновик/);
});
