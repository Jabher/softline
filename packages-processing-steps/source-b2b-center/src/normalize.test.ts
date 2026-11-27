import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { load } from 'cheerio';
import { normalizeHtml, parseListing } from './index.js';
const urls = { native: 'https://www.b2b-center.ru/market/software/tender-4649309/', unknown: 'https://www.b2b-center.ru/market/software/tender-4459987/', aggregate: 'https://www.b2b-center.ru/search/number/l15466656-3-9-1/' };
async function fixture(name: keyof typeof urls) { return { url: urls[name], html: await readFile(new URL(`../src/fixtures/${name}.html`, import.meta.url), 'utf8'), observedAt: '2026-11-26T14:00:00Z', provenance: 'replay', artifactUri: `fixtures/${name}.html` }; }
test('real native/aggregate shapes preserve money, tax, dates and evidence', async () => {
  for (const name of ['native', 'aggregate'] as const) {
    const input = await fixture(name); const o = normalizeHtml(input); const r = o.records[0]; assert.ok(r?.kind === 'procurement');
    const price = r.data.prices.entries[0]; assert.equal(price?.amount.state, 'known');
    assert.deepEqual(price?.amount.state === 'known' ? price.amount.value : null, name === 'native' ? '587650.00' : '1298267.67');
    const deadline = r.data.dates.submissionEndsAt; assert.ok(deadline.state === 'known');
    assert.equal(deadline.value.instantUtc, name === 'native' ? '2026-10-29T08:00:00.000Z' : '2026-11-30T13:21:00.000Z');
    const $ = load(input.html);
    for (const field of [r.data.title, price?.amount, deadline]) if (field?.state === 'known') for (const e of field.evidence) assert.ok($(e.locator.value).length, `Missing evidence selector ${e.locator.value}`);
  }
});
test('unknown price is never zero and changed/challenge pages fail closed', async () => {
  const input = await fixture('unknown'); const o = normalizeHtml(input); const r = o.records[0]; assert.ok(r?.kind === 'procurement');
  assert.equal(r.data.prices.entries[0]?.amount.state, 'unknown');
  assert.throws(() => normalizeHtml({ ...input, html: '<h1>Проверка браузера</h1>' }), /markup/);
  assert.throws(() => normalizeHtml({ ...input, url: urls.native }), /ID/);
});
test('aggregate without positions can identify itself by canonical URL', async () => {
  const input = await fixture('aggregate');
  const $ = load(input.html); $('#Card_CardId').remove();
  $('head').append(`<link rel="canonical" href="${input.url}">`);
  assert.equal(normalizeHtml({ ...input, html: $.html() }).records.length, 1);
  $('link[rel="canonical"]').attr('href', 'https://www.b2b-center.ru/search/number/different/');
  assert.throws(() => normalizeHtml({ ...input, html: $.html() }), /ID/);
});
test('pagination requires explicit metadata and carries the actual page parameter', () => {
  const listing = { url: 'https://www.b2b-center.ru/search/industry/programmnoe-obespechenie-it/', html: '<input id="Page" value="1"><input id="PageSize" value="10"><input id="AllCount" value="20"><a href="/search/number/l123/">x</a>', observedAt: '2026-11-26T14:00:00Z', provenance: 'replay' };
  assert.equal(new URL(parseListing(listing).nextUrl ?? '').searchParams.get('page'), '2');
  assert.throws(() => parseListing({ ...listing, html: '<h1>captcha</h1>' }), /metadata/);
});
test('oversized position collections fail before per-position extraction', async () => {
  const input = await fixture('aggregate');
  input.html += '<table>' + '<tr class="card-table__position"><td>Large</td></tr>'.repeat(201) + '</table>';
  assert.throws(() => normalizeHtml(input), /exceeds 200 positions/);
});

test('KTRU details stay with their item without shifting later positions or dropping unnamed items', async () => {
  const input = await fixture('aggregate');
  const $ = load(input.html);
  $('.card-table__position').after('<tr class="card-table__position card-table--dropdown-details"><td colspan="3">Обязательное шифрование</td></tr><tr class="card-table__position"><td><meta itemprop="name" content="Второй продукт">Второй продукт</td><td>2</td><td>шт</td></tr><tr class="card-table__position"><td>Товар без метаданных</td><td>3</td><td>шт</td></tr>');
  const result = normalizeHtml({ ...input, html: $.html() });
  const record = result.records[0]; assert.ok(record?.kind === 'procurement');
  const items = record.data.unassignedItems.entries;
  assert.equal(items.length, 3);
  assert.ok(items[0]?.description.state === 'known');
  assert.match(items[0].description.value, /Обязательное шифрование/);
  assert.ok(items[1]?.title.state === 'known');
  assert.equal(items[1].title.value, 'Второй продукт');
  assert.ok(items[1].id.endsWith(':position:2'));
  assert.equal(items[2]?.title.state, 'unknown');
  for (const evidence of items[0].description.evidence) assert.ok($(evidence.locator.value).length);
});

test('item money follows explicit column labels, preserves unit versus total, and keeps tax unknown', async () => {
  const input = await fixture('aggregate'); const $ = load(input.html);
  $('.card-table > tbody > tr').first().append('<th>Сумма</th><th>Цена</th>');
  $('.card-table__position').first().append('<td>24 000,00 ₽</td><td>12 000,00 ₽</td>');
  const record = normalizeHtml({ ...input, html: $.html() }).records[0]; assert.ok(record?.kind === 'procurement');
  const prices = record.data.unassignedItems.entries[0]?.prices.entries;
  const unit = prices?.find(p => p.kind === 'unit'), total = prices?.find(p => p.kind === 'line-total');
  assert.ok(unit?.amount.state === 'known' && total?.amount.state === 'known');
  assert.equal(unit.amount.value, '12000.00'); assert.equal(total.amount.value, '24000.00');
  assert.equal(total.scope.kind, 'item'); assert.equal(total.tax.state, 'unknown');
  assert.ok(total.amount.evidence[0]?.quote?.includes('24 000'));
});

test('aggregate script-based attachments preserve documentId and fileId download routes', async () => {
 const input = await fixture('aggregate');
 const html = (input.html + '<div class="button-helpers"><noindex><a id="123" href="javascript:void(0);">ТЗ.docx</a></noindex></div><div class="attachment-container"><noindex><a id="456" href="javascript:void(0);">Цена.xlsx<i class="attachment-preview"></i></a></noindex></div>');
 const record = normalizeHtml({...input, html}).records[0]; assert.ok(record?.kind === 'procurement');
 const files = record.data.attachments.entries;
 const urls = files.flatMap(file => file.url.state === 'known' ? [file.url.value] : []);
 assert.ok(urls.some(url => url.includes('documentId=123')));
 assert.ok(urls.some(url => url.includes('fileId=456')));
 assert.ok(urls.every(url => !url.startsWith('javascript:')));
});

test('malformed anchor hrefs in HTML do not crash card normalization', async () => {
 const input = await fixture('aggregate');
 const record = normalizeHtml({ ...input, html: input.html + '<a href="http://[invalid">broken</a>' }).records[0];
 assert.ok(record?.kind === 'procurement');
});

test('aggregate status Подача заявок maps to accepting and organization blocks yield buyer and organizer without suffix noise', async () => {
 const input = await fixture('aggregate');
 const $ = load(input.html);
 $('.card-item__properties-cell').each((_, el) => {
  if ($(el).find('.card-item__properties-name').text().trim() === 'Статус') {
   $(el).find('.card-item__properties-desc').text('Подача заявок');
  }
 });
 const orgHtml = `
  <div><div class="card-item__organization-title">Организатор:</div><div class="card-item__organization-main"><p><a class="text--bold" href="/org/1">ГАУЗ КО «Стоматологическая поликлиника» <span class="show_statistic_organizer">(все закупки)</span></a></p></div></div>
  <div><div class="card-item__organization-title">Заказчик:</div><div class="card-item__organization-main"><p><span class="text--bold">ГАУЗ КО «Стоматологическая поликлиника»</span></p></div></div>
 `;
 $('body').append(orgHtml);
 const fullHtml = $.html();
 const record = normalizeHtml({ ...input, html: fullHtml }).records[0];
 assert.ok(record?.kind === 'procurement');
 assert.equal(record.data.stage.state === 'known' && record.data.stage.value, 'accepting');
 const buyer = record.data.parties.entries.find(p => p.role === 'buyer');
 const organizer = record.data.parties.entries.find(p => p.role === 'organizer');
 assert.ok(buyer?.name.state === 'known' && organizer?.name.state === 'known');
 assert.equal(buyer.name.value, 'ГАУЗ КО «Стоматологическая поликлиника»');
 assert.equal(organizer.name.value, 'ГАУЗ КО «Стоматологическая поликлиника»');
 const $check = load(fullHtml);
 for (const ev of [...buyer.name.evidence, ...organizer.name.evidence]) {
  assert.ok($check(ev.locator.value).length > 0);
 }
});
