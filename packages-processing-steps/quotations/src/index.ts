import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import type { Offer, OfferLine, Procurement } from '@forge/domain';
import { qualify } from '@forge/step-qualification';

const RED = rgb(0.58, 0.04, 0.16);
const DARK = rgb(0.15, 0.15, 0.16);
const GRAY = rgb(0.42, 0.42, 0.43);
const TABLE_XS = [50, 124, 336, 378, 438, 492, 545] as const;

export type QuotationOptions = { issuedAt?: string; recipient?: string; fontPath?: string };
export type QuotationReadiness = { status: 'ready' | 'draft'; reasons: string[] };

export type LineTaxSummary = {
  kind: 'vat' | 'vat-0' | 'no-vat';
  vatKopecks: number | null;
  vatText: string;
  grossKopecks: number | null;
};

function money(kopecks: number | null): string {
  if (kopecks === null) return '—';
  return new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(kopecks / 100);
}

function date(value: string | null): string {
  if (value === null) return 'требует уточнения';
  const parsed = new Date(value);
  return Number.isNaN(parsed.valueOf()) ? 'требует уточнения' : new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Moscow' }).format(parsed);
}

export function summarizeLineTax(line: OfferLine): LineTaxSummary {
  const { taxTreatment, vatRate, taxBasis } = line.product;
  if (taxTreatment === 'no-vat') {
    return {
      kind: 'no-vat',
      vatKopecks: 0,
      vatText: 'Без НДС',
      grossKopecks: line.totalKopecks,
    };
  }
  if (taxTreatment === 'vat-0' || (taxTreatment === 'unknown' && vatRate === 0)) {
    return {
      kind: 'vat-0',
      vatKopecks: 0,
      vatText: '0,00 (0%)',
      grossKopecks: line.totalKopecks,
    };
  }
  if (line.totalKopecks === null || vatRate === null) {
    return {
      kind: 'vat',
      vatKopecks: null,
      vatText: '—',
      grossKopecks: line.totalKopecks,
    };
  }
  if (taxBasis === 'excluded') {
    const vatKopecks = Math.round((line.totalKopecks * vatRate) / 100);
    return {
      kind: 'vat',
      vatKopecks,
      vatText: money(vatKopecks),
      grossKopecks: line.totalKopecks + vatKopecks,
    };
  }
  const vatKopecks = Math.round((line.totalKopecks * vatRate) / (100 + vatRate));
  return {
    kind: 'vat',
    vatKopecks,
    vatText: money(vatKopecks),
    grossKopecks: line.totalKopecks,
  };
}

export function quotationReadiness(procurement: Procurement, offer: Offer, options?: QuotationOptions): QuotationReadiness {
  const reasons: string[] = [];
  const issuedAt = new Date(options?.issuedAt ?? procurement.observedAt);
  const qualification = qualify(
    procurement,
    Number.isNaN(issuedAt.valueOf()) ? new Date(procurement.observedAt) : issuedAt,
  );
  if (qualification.kind === 'rejected') reasons.push(...qualification.reasons);
  if (offer.procurementId !== procurement.id) reasons.push('Предложение относится к другой закупке');
  if (offer.status !== 'ready') reasons.push(...offer.reasons, 'Комплект требует проверки');
  if (offer.lines.length === 0) reasons.push('Нет товарных строк');
  if (offer.lines.some((line) => line.totalKopecks === null || line.product.priceKopecks === null)) reasons.push('Цена требует подтверждения');
  if (offer.lines.some((line) => (line.product.taxTreatment === 'vat' || line.product.taxTreatment === 'unknown') && line.product.vatRate === null)) {
    reasons.push('Ставка НДС требует подтверждения');
  }
  if (offer.totalKopecks === null) reasons.push('Итоговая цена неизвестна');
  if (procurement.customer === null) reasons.push('Получатель неизвестен');
  if (procurement.provenance !== 'live') reasons.push(`Закупка имеет режим ${procurement.provenance}`);
  if (offer.lines.some((line) => line.product.provenance !== 'live')) reasons.push('Каталог содержит replay/mock данные');
  if (procurement.payment === null) reasons.push('Условия оплаты неизвестны');
  if (procurement.delivery === null) reasons.push('Срок поставки неизвестен');
  if (procurement.quoteValidUntil === null) reasons.push('Срок действия КП неизвестен');
  const lineSum = offer.lines.reduce((sum, line) => sum + (line.totalKopecks ?? 0), 0);
  if (offer.totalKopecks !== null && offer.lines.every((line) => line.totalKopecks !== null) && lineSum !== offer.totalKopecks) {
    reasons.push('Итог не совпадает с суммой строк');
  }
  if (offer.lines.some((line) => line.totalKopecks !== null && line.product.priceKopecks !== null && line.packs * line.product.priceKopecks !== line.totalKopecks)) {
    reasons.push('Цена упаковки и сумма строки не совпадают');
  }
  if (offer.lines.some((line) => !Number.isFinite(line.quantity) || line.quantity <= 0 || !Number.isFinite(line.packs) || line.packs <= 0)) {
    reasons.push('Количество требует проверки');
  }
  const expectedItems = new Set(procurement.items.map((item) => item.id));
  if (expectedItems.size === 0 || [...expectedItems].some((id) => !offer.lines.some((line) => line.itemId === id)) || offer.lines.some((line) => !expectedItems.has(line.itemId))) {
    reasons.push('Покрытие позиций лота требует проверки');
  }
  return { status: reasons.length ? 'draft' : 'ready', reasons: [...new Set(reasons)] };
}

function fit(text: string, font: PDFFont, size: number, width: number): string[] {
  const words = text.replace(/\s+/gu, ' ').trim().split(' ');
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= width) { current = candidate; continue; }
    if (current) lines.push(current);
    current = word;
    while (font.widthOfTextAtSize(current, size) > width && current.length > 1) {
      let cut = current.length - 1;
      while (cut > 1 && font.widthOfTextAtSize(current.slice(0, cut), size) > width) cut--;
      lines.push(current.slice(0, cut));
      current = current.slice(cut);
    }
  }
  if (current) lines.push(current);
  return lines.length ? lines : [''];
}

function draw(page: PDFPage, text: string, x: number, y: number, font: PDFFont, size = 9, color = DARK): void {
  page.drawText(text, { x, y, font, size, color });
}

function line(page: PDFPage, x1: number, y1: number, x2: number, y2: number): void {
  page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: 0.55, color: DARK });
}

function header(page: PDFPage, font: PDFFont, procurement: Procurement, issuedAt: string, recipient: string, readiness: QuotationReadiness): void {
  draw(page, 'soft', 50, 780, font, 30, RED);
  draw(page, 'line', 105, 780, font, 30, GRAY);
  draw(page, '119021, Москва, ул. Льва Толстого, д. 5', 50, 754, font, 8, GRAY);
  draw(page, 'Т +7 495 232 00 23 | info@softline.com', 50, 742, font, 8, GRAY);
  draw(page, 'www.softline.ru | www.softline.com', 50, 730, font, 8, GRAY);
  const recipientLines = fit(`Куда: ${recipient}`, font, 8, 205);
  recipientLines.forEach((text, index) => draw(page, text, 340, 792 - index * 11, font, 8));
  draw(page, `Исх. № ${procurement.id} от ${date(issuedAt)}`, 340, 792 - recipientLines.length * 11 - 8, font, 8);
  draw(page, 'Уважаемый заказчик!', 235, 675, font, 11);
  draw(page, 'ПАО «Софтлайн» предлагает коммерческое предложение на следующих условиях:', 50, 648, font, 9);
  if (readiness.status === 'draft') {
    page.drawRectangle({ x: 50, y: 608, width: 495, height: 26, color: rgb(1, 0.94, 0.83) });
    draw(page, 'ЧЕРНОВИК — данные, цена и условия требуют проверки', 58, 617, font, 10, RED);
  }
}

function tableHeader(page: PDFPage, font: PDFFont, top: number): number {
  page.drawRectangle({ x: 50, y: top - 30, width: 495, height: 30, color: rgb(0.95, 0.95, 0.95) });
  for (const x of TABLE_XS) line(page, x, top, x, top - 30);
  line(page, 50, top, 545, top); line(page, 50, top - 30, 545, top - 30);
  for (const [text, x] of [['Артикул', 54], ['Наименование', 129], ['Кол-во', 341], ['Цена, руб.', 383], ['Сумма, руб.', 443], ['НДС, руб.', 497]] as const) {
    draw(page, text, x, top - 19, font, 7);
  }
  return top - 30;
}

export function buildQuotationTaxNotes(offer: Offer): {
  vatTotalText: string;
  summaryGrossKopecks: number | null;
  taxParagraph: string;
  vatZeroFootnote: string | null;
} {
  const allPriceUnknown =
    offer.lines.length > 0 && offer.lines.every((l) => l.product.priceKopecks === null);
  if (allPriceUnknown) {
    return {
      vatTotalText: '—',
      summaryGrossKopecks: null,
      taxParagraph: 'Заготовка КП без цен: стоимость лицензий и применимая ставка НДС уточняются менеджером / пресейлом.',
      vatZeroFootnote: null,
    };
  }

  const summaries = offer.lines.map(summarizeLineTax);
  const calculable =
    offer.lines.length > 0 &&
    offer.totalKopecks !== null &&
    offer.lines.every((l) => l.totalKopecks !== null) &&
    offer.lines.reduce((sum, l) => sum + (l.totalKopecks ?? 0), 0) === offer.totalKopecks;

  const allNoVat = offer.lines.length > 0 && summaries.every((s) => s.kind === 'no-vat');
  const allVat0 = offer.lines.length > 0 && summaries.every((s) => s.kind === 'vat-0');
  const hasVat0 = summaries.some((s) => s.kind === 'vat-0');
  const hasNoVat = summaries.some((s) => s.kind === 'no-vat');
  const hasExcludedVat = offer.lines.some((l, index) => summaries[index]?.kind === 'vat' && l.product.taxBasis === 'excluded');

  const vatValues = summaries.map((s) => s.vatKopecks);
  const vatTotal = vatValues.every((value) => value !== null)
    ? vatValues.reduce<number>((sum, value) => sum + (value ?? 0), 0)
    : null;
  const summaryGrossKopecks =
    calculable && summaries.every((s) => s.grossKopecks !== null)
      ? summaries.reduce<number>((sum, s) => sum + (s.grossKopecks ?? 0), 0)
      : null;

  const vatTotalText = !calculable
    ? '—'
    : allNoVat
      ? 'Без НДС'
      : allVat0
        ? '0,00 (0%)'
        : money(vatTotal);

  let taxParagraph: string;
  if (allNoVat) {
    taxParagraph = 'НДС не облагается (цена указана без НДС, с учетом всех обязательных сборов).';
  } else if (allVat0) {
    taxParagraph = 'Ставка НДС 0% (льгота НДС 0% — Реестр российского ПО).';
  } else if (hasVat0 || hasNoVat || hasExcludedVat) {
    taxParagraph = `Цена указана с учетом применимых налоговых режимов (ставки и суммы НДС приведены построчно${hasExcludedVat ? '; к позициям по базе без НДС налог прибавлен в итоговой сумме' : ''}).`;
  } else {
    taxParagraph = 'Цена указана с учетом всех налогов, сборов и обязательных платежей.';
  }

  const vatZeroFootnote =
    !allVat0 && hasVat0
      ? 'Примечание: для позиций со ставкой 0% применена льгота НДС 0% (Реестр российского ПО).'
      : null;

  return { vatTotalText, summaryGrossKopecks, taxParagraph, vatZeroFootnote };
}

export async function generateQuotation(procurement: Procurement, offer: Offer, options: QuotationOptions = {}): Promise<Uint8Array> {
  if (offer.procurementId !== procurement.id) throw new Error('Offer procurement ID does not match');
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const fontPath = options.fontPath ?? fileURLToPath(new URL('./assets/LiberationSans-Regular.ttf', import.meta.url));
  const font = await pdf.embedFont(await readFile(fontPath), { subset: true });
  const readiness = quotationReadiness(procurement, offer, options);
  let page = pdf.addPage([595.32, 841.92]);
  header(page, font, procurement, options.issuedAt ?? procurement.observedAt, options.recipient ?? procurement.customer ?? 'Заказчик не указан', readiness);
  let y = tableHeader(page, font, readiness.status === 'draft' ? 598 : 625);
  for (const item of offer.lines) {
    const name = item.product.packSize === 1 ? item.product.name : `${item.product.name} (упаковка: ${item.product.packSize} ${item.product.unit})`;
    const nameLines = fit(name, font, 8, 200);
    const skuLines = fit(item.product.sku, font, 8, 64);
    const height = Math.max(26, Math.max(nameLines.length, skuLines.length) * 11 + 12);
    if (y - height < 270) {
      page = pdf.addPage([595.32, 841.92]);
      draw(page, `КП по закупке ${procurement.id} — продолжение`, 50, 785, font, 10);
      y = tableHeader(page, font, 760);
    }
    for (const x of TABLE_XS) line(page, x, y, x, y - height);
    nameLines.forEach((text, index) => draw(page, text, 129, y - 14 - index * 11, font, 8));
    skuLines.forEach((text, index) => draw(page, text, 54, y - 14 - index * 11, font, 8));
    draw(page, item.packs > 0 ? String(item.packs) : 'Уточнить', 341, y - 14, font, 8);
    draw(page, item.product.priceKopecks === null ? 'По запросу' : money(item.product.priceKopecks), 383, y - 14, font, 7.2);
    draw(page, money(item.totalKopecks), 443, y - 14, font, 7.2);
    draw(page, summarizeLineTax(item).vatText, 497, y - 14, font, 7.0);
    line(page, 50, y - height, 545, y - height);
    y -= height;
  }
  const confirmed = readiness.status === 'ready';
  const allPriceUnknown = offer.lines.length > 0 && offer.lines.every((l) => l.product.priceKopecks === null);
  const calculable = offer.lines.length > 0 && offer.totalKopecks !== null && offer.lines.every((l) => l.totalKopecks !== null) && offer.lines.reduce((sum, l) => sum + (l.totalKopecks ?? 0), 0) === offer.totalKopecks;
  const taxNotes = buildQuotationTaxNotes(offer);
  if (y - 38 < 245) { page = pdf.addPage([595.32, 841.92]); y = 780; }
  page.drawRectangle({ x: 50, y: y - 35, width: 495, height: 35, color: rgb(0.95, 0.95, 0.95) });
  draw(page, confirmed ? 'Итого, руб.' : calculable ? 'Расчётный итог, руб.' : allPriceUnknown ? 'Итого: по запросу' : 'Итого (уточнить)', 260, y - 22, font, 9);
  draw(page, money(calculable ? taxNotes.summaryGrossKopecks : null), 443, y - 22, font, 8.5);
  draw(page, taxNotes.vatTotalText, 497, y - 22, font, 7.2);
  y -= 65;
  const paragraphs = [
    taxNotes.taxParagraph,
    ...(taxNotes.vatZeroFootnote ? [taxNotes.vatZeroFootnote] : []),
    `Условия оплаты: ${procurement.payment ?? 'требуют уточнения'}.`,
    `Срок поставки: ${procurement.delivery ?? 'требует уточнения'}.`,
    `Срок действия коммерческого предложения — до ${date(procurement.quoteValidUntil)}.`,
  ];
  for (const paragraph of paragraphs) {
    for (const text of fit(paragraph, font, 8.5, 495)) {
      if (y < 55) { page = pdf.addPage([595.32, 841.92]); y = 780; }
      draw(page, text, 50, y, font, 8.5);
      y -= 12;
    }
    y -= 4;
  }
  if (readiness.status === 'draft') for (const reason of readiness.reasons) {
    for (const text of fit(`• ${reason}`, font, 8, 495)) {
      if (y < 55) { page = pdf.addPage([595.32, 841.92]); y = 780; }
      draw(page, text, 50, y, font, 8, RED);
      y -= 12;
    }
  }
  pdf.setTitle(`КП ${procurement.id}${confirmed ? '' : ' — черновик'}`);
  return pdf.save();
}
