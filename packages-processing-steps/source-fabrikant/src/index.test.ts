import test from "node:test";
import assert from "node:assert/strict";
import { discover, normalizeHtml, plugin } from "./index.js";

const detailHtml = `
<html><body>
  <div>Прием заявок</div>
  <div data-slot="field-root">
    <label data-slot="field-label">Номер извещения</label>
    <div data-slot="field-text">0114500000826002701</div>
  </div>
  <div data-slot="field-root">
    <label data-slot="field-label">Способ определения поставщика</label>
    <div data-slot="field-text">Электронный аукцион</div>
  </div>
  <div data-slot="field-root">
    <label data-slot="field-label">Наименование закупки</label>
    <div data-slot="field-text">Внедрение модуля в ПО АСГОР</div>
  </div>
  <div data-slot="field-root">
    <label data-slot="field-label">Валюта</label>
    <div data-slot="field-text">Российский рубль</div>
  </div>
  <div data-slot="field-root">
    <label data-slot="field-label">Начальная (максимальная) цена</label>
    <div data-slot="field-text">220 000.00</div>
  </div>
  <div data-slot="field-root">
    <label data-slot="field-label">Наименование организации</label>
    <div data-slot="field-text">КОМИТЕТ ГОСУДАРСТВЕННОГО ЗАКАЗА</div>
  </div>
  <div data-slot="field-root">
    <label data-slot="field-label">Дата и время окончания срока подачи заявок</label>
    <div data-slot="field-text">07.12.2026 • 09:00 (МСК+00:00)</div>
  </div>
</body></html>`;

const docsHtml = `
<html><body>
  <a href="https://zakupki.gov.ru/44fz/filestore/public/1.0/download/priz/file.html?uid=01A217524D3A7">НМЦК.xlsx</a>
</body></html>`;

const itemsHtml = `
<html><body>
  <table><tbody>
    <tr><td>58.29.50.000</td><td>Услуга</td><td>Условная единица</td><td>Модуль ПО АСГОР</td><td>1</td></tr>
  </tbody></table>
</body></html>`;

test("fabrikant discover and normalizeHtml parse 44.fabrikant.ru cards, items and docs", () => {
  const disc = discover({
    url: "https://www.fabrikant.ru/procedure/search?query=%D0%9F%D0%9E",
    html: '<a href="https://44.fabrikant.ru/44/procedure/ea21/0114500000826002701">card</a>',
    observedAt: "2026-11-27T18:00:00Z",
    provenance: "replay",
  });
  assert.equal(disc.links.length, 1);
  assert.equal(disc.links[0]?.externalId, "0114500000826002701");

  const obs = normalizeHtml({
    url: "https://44.fabrikant.ru/44/procedure/ea21/0114500000826002701",
    html: detailHtml,
    documentationHtml: docsHtml,
    itemsHtml,
    observedAt: "2026-11-27T18:00:00Z",
    provenance: "replay",
    artifactUri: "fixtures/fabrikant.html",
  });
  const rec = obs.records[0];
  assert.ok(rec?.kind === "procurement");
  assert.equal(
    rec.data.prices.entries[0]?.amount.state === "known" &&
      rec.data.prices.entries[0].amount.value,
    "220000.00",
  );
  assert.equal(
    rec.data.dates.submissionEndsAt.state === "known" &&
      rec.data.dates.submissionEndsAt.value.instantUtc,
    "2026-12-07T06:00:00.000Z",
  );
  assert.equal(rec.data.unassignedItems.entries.length, 1);
  assert.equal(rec.data.attachments.entries.length, 1);
  assert.equal(plugin.id, "fabrikant");
});
