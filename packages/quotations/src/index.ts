import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import type { Offer, OfferLine, Procurement } from '@forge/domain';

const RED = rgb(0.58, 0.04, 0.16);
const DARK = rgb(0.15, 0.15, 0.16);
const GRAY = rgb(0.42, 0.42, 0.43);

export type QuotationOptions = { issuedAt?: string; recipient?: string; fontPath?: string };
export type QuotationReadiness = { status: 'ready' | 'draft'; reasons: string[] };

function money(kopecks: number | null): string {
  if (kopecks === null) return '—';
  return new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(kopecks / 100);
}

function date(value: string | null): string {
  if (value === null) return 'требует уточнения';
  const parsed = new Date(value);
  return Number.isNaN(parsed.valueOf()) ? 'требует уточнения' : new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Moscow' }).format(parsed);
}

export function quotationReadiness(procurement: Procurement, offer: Offer): QuotationReadiness {
  const reasons: string[] = [];
  if (offer.procurementId !== procurement.id) reasons.push('Предложение относится к другой закупке');
  if (offer.status !== 'ready') reasons.push(...offer.reasons, 'Комплект требует проверки');
  if (offer.lines.length === 0) reasons.push('Нет товарных строк');
  if (offer.lines.some(line => line.totalKopecks === null || line.product.priceKopecks === null)) reasons.push('Цена требует подтверждения');
  if (offer.lines.some(line => line.product.vatRate === null)) reasons.push('Ставка НДС требует подтверждения');
  if (offer.totalKopecks === null) reasons.push('Итоговая цена неизвестна');
  if (procurement.customer === null) reasons.push('Получатель неизвестен');
  if (procurement.provenance !== 'live') reasons.push(`Закупка имеет режим ${procurement.provenance}`);
  if (offer.lines.some(line => line.product.provenance !== 'live')) reasons.push('Каталог содержит replay/mock данные');
  if (procurement.payment === null) reasons.push('Условия оплаты неизвестны');
  if (procurement.delivery === null) reasons.push('Срок поставки неизвестен');
  if (procurement.quoteValidUntil === null) reasons.push('Срок действия КП неизвестен');
  const lineSum = offer.lines.reduce((sum, line) => sum + (line.totalKopecks ?? 0), 0);
  if (offer.totalKopecks !== null && offer.lines.every(line => line.totalKopecks !== null) && lineSum !== offer.totalKopecks) reasons.push('Итог не совпадает с суммой строк');
  if (offer.lines.some(line => line.totalKopecks !== null && line.product.priceKopecks !== null && line.packs * line.product.priceKopecks !== line.totalKopecks)) reasons.push('Цена упаковки и сумма строки не совпадают');
  if (offer.lines.some(line => !Number.isFinite(line.quantity) || line.quantity <= 0 || !Number.isFinite(line.packs) || line.packs <= 0)) reasons.push('Количество требует проверки');
  const expectedItems = new Set(procurement.items.map(item => item.id));
  if (expectedItems.size === 0 || [...expectedItems].some(id => !offer.lines.some(line => line.itemId === id)) || offer.lines.some(line => !expectedItems.has(line.itemId))) reasons.push('Покрытие позиций лота требует проверки');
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
  const xs = [50, 126, 346, 388, 448, 506, 545];
  page.drawRectangle({ x: 50, y: top - 30, width: 495, height: 30, color: rgb(0.95, 0.95, 0.95) });
  for (const x of xs) line(page, x, top, x, top - 30);
  line(page, 50, top, 545, top); line(page, 50, top - 30, 545, top - 30);
  for (const [text, x] of [['Артикул', 55], ['Наименование', 132], ['Кол-во', 352], ['Цена, руб.', 393], ['Сумма, руб.', 452], ['НДС, руб.', 510]] as const) draw(page, text, x, top - 19, font, 7);
  return top - 30;
}

function vat(line: OfferLine): number | null {
  if (line.totalKopecks === null || line.product.vatRate === null) return null;
  return Math.round(line.totalKopecks * line.product.vatRate / (100 + line.product.vatRate));
}

export async function generateQuotation(procurement: Procurement, offer: Offer, options: QuotationOptions = {}): Promise<Uint8Array> {
  if (offer.procurementId !== procurement.id) throw new Error('Offer procurement ID does not match');
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const fontPath = options.fontPath ?? fileURLToPath(new URL('./assets/LiberationSans-Regular.ttf', import.meta.url));
  const font = await pdf.embedFont(await readFile(fontPath), { subset: true });
  const readiness = quotationReadiness(procurement, offer);
  let page = pdf.addPage([595.32, 841.92]);
  header(page, font, procurement, options.issuedAt ?? new Date().toISOString(), options.recipient ?? procurement.customer ?? 'Заказчик не указан', readiness);
  let y = tableHeader(page, font, readiness.status === 'draft' ? 598 : 625);
  for (const item of offer.lines) {
    const name = item.product.packSize === 1 ? item.product.name : `${item.product.name} (упаковка: ${item.product.packSize} ${item.product.unit})`;
    const nameLines = fit(name, font, 8, 210);
    const skuLines = fit(item.product.sku, font, 8, 65);
    const height = Math.max(26, Math.max(nameLines.length, skuLines.length) * 11 + 12);
    if (y - height < 270) {
      page = pdf.addPage([595.32, 841.92]);
      draw(page, `КП по закупке ${procurement.id} — продолжение`, 50, 785, font, 10);
      y = tableHeader(page, font, 760);
    }
    for (const x of [50, 126, 346, 388, 448, 506, 545]) line(page, x, y, x, y - height);
    nameLines.forEach((text, index) => draw(page, text, 132, y - 14 - index * 11, font, 8));
    skuLines.forEach((text, index) => draw(page, text, 55, y - 14 - index * 11, font, 8));
    draw(page, String(item.packs), 352, y - 14, font, 8);
    draw(page, money(item.product.priceKopecks), 393, y - 14, font, 7.4);
    draw(page, money(item.totalKopecks), 452, y - 14, font, 7.4);
    draw(page, money(vat(item)), 510, y - 14, font, 7.4);
    line(page, 50, y - height, 545, y - height);
    y -= height;
  }
  const confirmed = readiness.status === 'ready';
  const calculable = offer.lines.length > 0 && offer.totalKopecks !== null && offer.lines.every(line => line.totalKopecks !== null) && offer.lines.reduce((sum, line) => sum + (line.totalKopecks ?? 0), 0) === offer.totalKopecks;
  const vatValues = offer.lines.map(vat);
  const vatTotal = vatValues.every(value => value !== null) ? vatValues.reduce<number>((sum, value) => sum + (value ?? 0), 0) : null;
  if (y - 38 < 245) { page = pdf.addPage([595.32, 841.92]); y = 780; }
  page.drawRectangle({ x: 50, y: y - 35, width: 495, height: 35, color: rgb(0.95, 0.95, 0.95) });
  draw(page, confirmed ? 'Итого, руб.' : calculable ? 'Расчётный итог, руб.' : 'Итого (уточнить)', 260, y - 22, font, 9);
  draw(page, money(calculable ? offer.totalKopecks : null), 448, y - 22, font, 9);
  draw(page, money(calculable ? vatTotal : null), 510, y - 22, font, 8);
  y -= 65;
  const paragraphs = [
    'Цена указана с учетом всех налогов, сборов и обязательных платежей.',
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
