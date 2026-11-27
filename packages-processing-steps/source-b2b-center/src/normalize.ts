import { createHash } from 'node:crypto';
import { load } from 'cheerio';
import { z } from 'zod';
import { observationSchema, type Observation, type EvidenceRef, type SourceTime } from '@forge/source-contract';
export const parserVersion = '0.4.0';
export const htmlSnapshotSchema = z.strictObject({ url: z.url(), html: z.string().min(1), observedAt: z.iso.datetime(), provenance: z.enum(['live', 'replay', 'mock']), artifactUri: z.string().min(1) });
const clean = (value: string) => value.replace(/\s+/gu, ' ').trim();
export function decimal(value: string): string | null {
  const normalized = value.replace(/[\s\u00a0]/gu, '').replace(',', '.');
  return /^(0|[1-9]\d*)(\.\d+)?$/u.test(normalized) ? normalized : null;
}
export function identifyCard(url: URL): string | null {
  if (url.protocol !== 'https:' || url.hostname !== 'www.b2b-center.ru' || url.username || url.password) return null;
  const native = /^\/market\/[^/]+\/tender-(\d+)\/?$/u.exec(url.pathname)?.[1];
  if (native) return native;
  const aggregate = /^\/search\/number\/([a-zA-Z0-9-]+)\/?$/u.exec(url.pathname)?.[1];
  return aggregate ? `aggregate:${aggregate}` : null;
}

export function normalizeHtml(raw: unknown): Observation {
  const input = htmlSnapshotSchema.parse(raw);
  const id = identifyCard(new URL(input.url));
  if (!id) throw new Error('Not a supported B2B-Center card URL');
  const $ = load(input.html);
  $('script, style, .floathint-container').remove();
  const aggregate = id.startsWith('aggregate:');
  const hash = createHash('sha256').update(input.html).digest('hex');
  const observationId = createHash('sha256').update(`${input.url}\n${hash}\n${input.observedAt}\n${parserVersion}`).digest('hex');
  const key = `b2b-center:${id}`;
  const unknown = () => ({ state: 'unknown' as const, reason: 'not-read' as const, evidence: [] });
  const unread = () => ({ completeness: 'not-read' as const, entries: [] });
  const evidence = (selector: string): EvidenceRef[] => [{ observationId, artifactSha256: hash, locator: { kind: 'html-selector', value: selector }, quote: clean($(selector).first().attr('content') ?? $(selector).first().text()).slice(0, 700) }];
  const known = <T>(value: T, selector: string) => ({ state: 'known' as const, value, evidence: evidence(selector) });
  const text = (selector: string) => { const value = clean($(selector).first().text()); return value ? known(value, selector) : unknown(); };
  const rows = new Map<string, string>();
  $('td.fname').each((_, element) => {
    const label = clean($(element).text()).replace(/:$/u, '');
    const tr = $(element).parent();
    const index = $('tr').index(tr);
    tr.attr('data-forge-row', String(index));
    rows.set(label, `[data-forge-row="${index}"] > td:nth-child(2)`);
  });
  // Evidence selectors must resolve against the original artifact, not synthetic attributes.
  function row(label: string): string {
    const synthetic = rows.get(label);
    if (!synthetic) return ':not(*)';
    const cell = $(synthetic).first();
    const chain: string[] = [];
    let node = cell;
    while (node.length && node[0]?.type === 'tag') {
      const tag = node[0].name;
      chain.unshift(`${tag}:nth-of-type(${node.prevAll(tag).length + 1})`);
      node = node.parent();
    }
    return chain.join(' > ');
  }
  function prop(label: string): string {
    const cells = $('.card-item__properties-cell');
    const index = cells.toArray().findIndex(e => clean($(e).find('.card-item__properties-name').text()) === label);
    if (index < 0) return ':not(*)';
    const cell = cells.eq(index).find('.card-item__properties-desc').first();
    const chain: string[] = [];
    let node = cell;
    while (node.length && node[0]?.type === 'tag') { const tag = node[0].name; chain.unshift(`${tag}:nth-of-type(${node.prevAll(tag).length + 1})`); node = node.parent(); }
    return chain.join(' > ');
  }
  const titleSelector = aggregate ? 'h1.main-title' : $('h2 .expandable-text.full .value').length ? 'h2 .expandable-text.full .value' : 'h2';
  if (!clean($(titleSelector).first().text()) || (aggregate ? !$('.card-item__properties-cell').length : !$('#trade-info-lot-price').length)) throw new Error('Unrecognized card markup or access challenge');
  if (aggregate) {
    const declaredId = $('#Card_CardId').attr('value');
    const canonical = $('link[rel="canonical"]').attr('href');
    if (declaredId ? declaredId !== id.slice('aggregate:'.length) : !canonical || identifyCard(new URL(canonical, input.url)) !== id) throw new Error('Card ID does not match URL');
  }
  if (!aggregate && !$('h1').text().includes(id)) throw new Error('Procedure ID does not match URL');
  function date(selector: string, unix?: string) {
    const el = $(selector).first();
    const raw = el.attr('datetime') ?? clean(el.text());
    const match = /(\d{2})\.(\d{2})\.(\d{4})\s+(\d{2}):(\d{2})(?::(\d{2}))?(?:\s+([+-]\d{2}:\d{2}))?/u.exec(raw);
    if (!match) return unknown();
    const localValue = `${match[3]}-${match[2]}-${match[1]}T${match[4]}:${match[5]}:${match[6] ?? '00'}`;
    const offset = match[7];
    let instantUtc: string | null = null;
    if (offset) { const ms = Date.parse(localValue + offset); if (Number.isFinite(ms)) instantUtc = new Date(ms).toISOString(); }
    if (unix && /^\d{10}$/u.test(unix)) instantUtc = new Date(Number(unix) * 1000).toISOString();
    let timeZone = offset ? known(offset, selector) : unknown();
    if (!offset && unix && instantUtc) {
      const minutes = (Date.parse(localValue + 'Z') - Date.parse(instantUtc)) / 60000;
      if (!Number.isInteger(minutes) || Math.abs(minutes) > 14 * 60) throw new Error('Source timestamp disagrees with displayed deadline');
      const magnitude = Math.abs(minutes);
      timeZone = known(`${minutes >= 0 ? '+' : '-'}${String(Math.floor(magnitude / 60)).padStart(2, '0')}:${String(magnitude % 60).padStart(2, '0')}`, '#trade_info_date_end');
    }
    const value: SourceTime = { raw, precision: match[6] ? 'second' : 'minute', localValue, timeZone, instantUtc };
    return known(value, unix ? '#trade_info_date_end' : selector);
  }
  const priceSelector = aggregate ? prop('Начальная цена') : '#trade-info-lot-price > td:nth-child(2)';
  const priceText = clean($(priceSelector).text());
  const amount = decimal(/^[\d\s.,]+/u.exec(priceText)?.[0] ?? '');
  const price = {
    kind: 'initial', scope: { kind: 'procedure', id: key },
    amount: amount === null ? (/Без указания цены/u.test(priceText) ? { state: 'unknown', reason: 'not-published', evidence: evidence(priceSelector) } : unknown()) : known(amount, priceSelector),
    currency: /руб|₽|RUB/iu.test(priceText) ? known('RUB', priceSelector) : /руб/u.test($('#trade-info-lot-price-currency').text()) ? known('RUB', '#trade-info-lot-price-currency') : unknown(),
    tax: /без НДС/iu.test(priceText) ? known({ basis: 'excluded', ratePercent: null }, priceSelector) : /с НДС/iu.test(priceText) ? known({ basis: 'included', ratePercent: null }, priceSelector) : unknown(),
    quantityBasis: unknown(),
  };
  const statusSelector = aggregate ? prop('Статус') : 'body';
  const statusText = aggregate ? clean($(statusSelector).text()) : /Процедура находится в архиве/u.test($('body').text()) ? 'Процедура находится в архиве' : '';
  const stage = /архив/iu.test(statusText) ? known('archived', statusSelector) : /(?:при[её]м|подач[аи])\s+(?:заявок|предложений)/iu.test(statusText) ? known('accepting', statusSelector) : /отмен/iu.test(statusText) ? known('cancelled', statusSelector) : unknown();
  const items: unknown[] = [];
  const positionRows = $('.card-table__position').not('.card-table--dropdown-details');
  if (positionRows.length > 200) throw new Error('Card exceeds 200 positions; requires separate large-card processing');
  if (aggregate) positionRows.each((index, el) => {
    const chain: string[] = [];
    let node = $(el);
    while (node.length && node[0]?.type === 'tag') { const tag = node[0].name; chain.unshift(`${tag}:nth-of-type(${node.prevAll(tag).length + 1})`); node = node.parent(); }
    const selector = chain.join(' > ');
    const cells = $(el).children('td');
    const name = $(el).find('meta[itemprop="name"]').attr('content');
    const q = decimal(clean(cells.eq(1).text()));
    // KTRU expansion rows describe the preceding item; they are not extra purchases.
    const details = $(el).next('.card-table--dropdown-details');
    const description = text(selector);
    if (description.state === 'known' && details.length) {
      const detailSelector = `${selector} + .card-table--dropdown-details`;
      description.value = clean(`${description.value} ${details.text()}`);
      description.evidence.push(...evidence(detailSelector));
    }
    const headers = $(el).closest('table').children('tbody').children('tr').first().children('th').map((_, cell) => clean($(cell).text())).get();
    const itemPrices: unknown[] = [];
    for (const [label, kind] of [['Цена', 'unit'], ['Сумма', 'line-total']] as const) {
      const column = headers.indexOf(label);
      if (column < 0) continue;
      const priceCell = `${selector} > td:nth-child(${column + 1})`;
      const rawPrice = clean(cells.eq(column).text());
      const itemAmount = decimal(/^[\d\s.,]+/u.exec(rawPrice)?.[0] ?? '');
      if (itemAmount !== null) itemPrices.push({ kind, scope: { kind: 'item', id: `${key}:position:${index + 1}` }, amount: known(itemAmount, priceCell), currency: /₽|RUB|руб/iu.test(rawPrice) ? known('RUB', priceCell) : unknown(), tax: unknown(), quantityBasis: unknown() });
    }
    items.push({ id: `${key}:position:${index + 1}`, title: name ? known(clean(load(name).text()), `${selector} meta[itemprop="name"]`) : unknown(), description, quantity: q ? known(q, selector) : unknown(), unit: clean(cells.eq(2).text()) ? known({ raw: clean(cells.eq(2).text()), code: null, system: null }, selector) : unknown(), classifications: unread(), prices: { completeness: 'partial', entries: itemPrices }, attributes: [] });
  });
  if (!aggregate) {
    const quantitySelector = row('Количество');
    const m = /^([\d\s.,]+)\s+(.+)$/u.exec(clean($(quantitySelector).text()));
    if (m && decimal(m[1])) items.push({ id: `${key}:summary`, title: text(titleSelector), description: unknown(), quantity: known(decimal(m[1]), quantitySelector), unit: known({ raw: m[2], code: null, system: null }, quantitySelector), classifications: unread(), prices: unread(), attributes: [] });
  }
  const methodSelector = aggregate ? '.card-item__tag-container .card-item__tag-item:last-child' : row('Способ закупки, согласно положению');
  function orgParty(label: 'Заказчик' | 'Организатор') {
    const titles = $('.card-item__organization-title');
    const idx = titles.toArray().findIndex(e => clean($(e).text()).replace(/:$/u, '') === label);
    if (idx < 0) return unknown();
    const main = titles.eq(idx).next('.card-item__organization-main');
    const target = main.find('.text--bold').first();
    if (!target.length) return unknown();
    const cloned = target.clone();
    cloned.find('.show_statistic_organizer').remove();
    const value = clean(cloned.text());
    if (!value) return unknown();
    const chain: string[] = [];
    let node = target;
    while (node.length && node[0]?.type === 'tag') {
      const tag = node[0].name;
      chain.unshift(`${tag}:nth-of-type(${node.prevAll(tag).length + 1})`);
      node = node.parent();
    }
    return known(value, chain.join(' > '));
  }
  const organizerSelector = aggregate ? prop('Организатор') : '#trade-info-organizer-name > td:nth-child(2)';
  const organizerFromOrgBlock = aggregate ? orgParty('Организатор') : unknown();
  const organizer = organizerFromOrgBlock.state === 'known' ? organizerFromOrgBlock : text(organizerSelector);
  const buyer = aggregate ? orgParty('Заказчик') : unknown();
  const partiesEntries = [
    ...(buyer.state === 'known' ? [{ role: 'buyer' as const, name: buyer, legalName: unknown(), identifiers: [], address: unknown() }] : []),
    ...(organizer.state === 'known' ? [{ role: 'organizer' as const, name: organizer, legalName: unknown(), identifiers: [], address: text(row('Местонахождение заказчика')) }] : []),
  ];
  const originLink = $('.card-item__tag-container a[href]').first();
  const originUrl = originLink.attr('href');
  let origin: string | null = aggregate ? null : 'b2b-center';
  if (originUrl) { try { const host = new URL(originUrl).hostname; if (host.endsWith('.rts-tender.ru')) origin = 'rts'; else if (host === 'sberb2b.ru' || host.endsWith('.sberb2b.ru')) origin = 'sberb2b'; } catch { /* Unknown source URL remains unknown. */ } }
  const attachments: unknown[] = [];
  $('a[href]').each((_, el) => { const href = $(el).attr('href'); if (!href) return; let url: URL; try { url = new URL(href, input.url); } catch { return; } if (url.hostname !== 'www.b2b-center.ru' || url.pathname !== '/download.html') return; const selector = `a[href=${JSON.stringify(href)}]`; attachments.push({ id: createHash('sha256').update(url.href).digest('hex'), url: known(url.href, selector), name: text(selector), role: unknown(), scope: { kind: 'procedure', id: key }, readState: 'not-read', artifactSha256: null }); });
  $('.button-helpers > noindex > a[id], .attachment-container > noindex > a[id]').each((_, el) => {
    const anchor = $(el); const fileId = anchor.attr('id');
    if (!fileId || !/^\d+$/.test(fileId)) return;
    const url = new URL('/search/documentLink', input.url);
    url.searchParams.set('purchaseId', new URL(input.url).pathname.split('/').filter(Boolean).at(-1) ?? '');
    url.searchParams.set(anchor.find('.attachment-preview').length ? 'fileId' : 'documentId', fileId);
    const selector = `a[id="${fileId}"]`;
    attachments.push({ id: createHash('sha256').update(url.href).digest('hex'), url: known(url.href, selector), name: text(selector), role: unknown(), scope: { kind: 'procedure', id: key }, readState: 'not-read', artifactSha256: null });
  });
  return observationSchema.parse({
    schemaVersion: 1, observationId, observedVia: { platform: 'b2b-center', section: aggregate ? 'aggregator' : 'market', tenant: null }, sourceUrl: input.url, observedAt: input.observedAt, transport: 'http-html', provenance: input.provenance, parserVersion,
    rawArtifact: { uri: input.artifactUri, sha256: hash, mediaType: 'text/html' }, completeness: { listing: 'not-read', detail: 'partial', items: 'partial', attachments: 'partial' },
    records: [{ kind: 'procurement', identity: { sourceRecordKey: key, originPlatform: origin ? known(origin, aggregate ? '.card-item__tag-container' : 'h1') : unknown(), identifiers: [{ namespace: 'b2b-center:record', value: id, scope: 'procedure' }], canonicalUrl: known(input.url, 'head'), relatedRecords: [] }, data: {
      title: text(titleSelector), description: unknown(), visibility: known('public', titleSelector), direction: unknown(), parties: { completeness: 'partial', entries: partiesEntries },
      procedure: { method: text(methodSelector), legalRegime: aggregate ? text('.card-item__tag-container .card-item__tag-item:first-child') : unknown(), purpose: unknown() }, stage, rawStatus: statusText ? known(statusText, statusSelector) : unknown(),
      dates: { publishedAt: date(aggregate ? '.card-item__info-main time' : '#trade_info_date_begin > td:nth-child(2)'), sourceModifiedAt: date(row('Дата последнего редактирования')), submissionStartsAt: unknown(), submissionEndsAt: date(aggregate ? '.card-item__info-end-date time' : '#trade_info_date_end > td:nth-child(2)', aggregate ? undefined : $('#trade_info_date_end').attr('data-end-date')), evaluationAt: unknown(), awardAt: unknown(), roundId: unknown() },
      prices: { completeness: 'partial', entries: [price] }, lots: unread(), unassignedItems: { completeness: 'partial', entries: items }, terms: { payment: text(row('Условия оплаты')), delivery: text(row('Условия поставки')), contract: unknown(), quoteValidity: unknown() },
      submission: { channel: unknown(), url: unknown(), electronicSignature: unknown(), partialAllowed: unknown(), alternativesAllowed: unknown(), requiredDocuments: unread() }, restrictions: [], attachments: { completeness: 'partial', entries: attachments }, sourceAttributes: [{ namespace: 'b2b-center', name: 'source-platform-label', value: text('.card-item__tag-container a') }],
    } }], issues: [{ code: 'partial-card', path: null, message: 'Only recognized public HTML fields parsed; attachments, lot structure and access-restricted fields are not complete' }],
  });
}
