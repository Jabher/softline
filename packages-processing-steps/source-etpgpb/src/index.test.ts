import test from "node:test";
import assert from "node:assert/strict";
import { discover, normalizeHtml, plugin } from "./index.js";

const listingHtml = `
<html><body>
  <a href="/procedures/etp/701145-litsenzii-na-programmnoe-obespechenie-programmnye-kompleksy/">Лицензии на ПО</a>
  <a href="/procedures/etp/631195-postavka-programmnogo-obespecheniya/">Поставка ПО</a>
  <a href="/procedures/">Все процедуры</a>
</body></html>`;

const detailHtml = `
<html><body>
  <h1 class="procedureIdPage__title">Лицензии на программное обеспечение; Программные комплексы</h1>
  <dl class="procedureCardDl">
    <dt class="procedureCardDl__value--name">Секция ЭТП</dt>
    <dd class="procedureCardDl__value--desc">Закупки корпоративных заказчиков</dd>
    <dt>Номер извещения</dt>
    <dd>АП030653</dd>
    <dt>Начальная цена</dt>
    <dd>350 000,00</dd>
    <dt>Валюта процедуры</dt>
    <dd>RUB</dd>
    <dt>Способ закупки</dt>
    <dd>Запрос предложений</dd>
    <dt>Дата публикации</dt>
    <dd><span>27.11.2026 08:35</span> <span class="procedureCardDl__tz">Z</span></dd>
    <dt>Наименование организации</dt>
    <dd>ООО Газпром бурение</dd>
    <dt>Текущий статус</dt>
    <dd>Прием заявок</dd>
    <dt>Дата и время окончания срока приема заявок</dt>
    <dd><span>05.12.2026 13:00</span> <span class="procedureCardDl__tz">Z</span></dd>
  </dl>
  <div class="procedureCardUnitList__item procedureCardUnitList__item--headItem">Шапка</div>
  <div class="procedureCardUnitList__item">
    <div class="procedureCardUnitList__itemTd--name">Лицензия ПО Kaspersky</div>
    <div class="procedureCardUnitList__itemTd--quantity">15</div>
    <div class="procedureCardUnitList__itemTd--okei">шт</div>
  </div>
  <a href="https://etp.gpb.ru/file/get/t/LotDocuments/id/3025529/name/tz.xlsx">Спецификация.xlsx</a>
  <a href="https://cdn-open.etpgpb.ru/docs/1870/personal-data-policy.pdf">Политика</a>
</body></html>`;

test("etpgpb discover and normalizeHtml parse SSR procedure cards and filter boilerplate docs", () => {
  const disc = discover({
    url: "https://etpgpb.ru/procedures/?search=ПО",
    html: listingHtml,
    observedAt: "2026-11-27T18:00:00Z",
    provenance: "replay",
  });
  assert.equal(disc.links.length, 2);
  assert.equal(disc.links[0]?.externalId, "701145");

  const obs = normalizeHtml({
    url: "https://etpgpb.ru/procedures/etp/701145-litsenzii-na-programmnoe-obespechenie-programmnye-kompleksy/",
    html: detailHtml,
    observedAt: "2026-11-27T18:00:00Z",
    provenance: "replay",
    artifactUri: "fixtures/etpgpb.html",
  });
  const rec = obs.records[0];
  assert.ok(rec?.kind === "procurement");
  assert.equal(
    rec.data.prices.entries[0]?.amount.state === "known" &&
      rec.data.prices.entries[0].amount.value,
    "350000.00",
  );
  assert.equal(
    rec.data.stage.state === "known" && rec.data.stage.value,
    "accepting",
  );
  assert.equal(
    rec.data.dates.submissionEndsAt.state === "known" &&
      rec.data.dates.submissionEndsAt.value.instantUtc,
    "2026-12-05T13:00:00.000Z",
  );
  assert.equal(rec.data.unassignedItems.entries.length, 1);
  assert.equal(rec.data.attachments.entries.length, 1);
  assert.equal(
    rec.data.attachments.entries[0]?.url.state === "known" &&
      rec.data.attachments.entries[0].url.value,
    "https://etp.gpb.ru/file/get/t/LotDocuments/id/3025529/name/tz.xlsx",
  );
  assert.equal(plugin.id, "etpgpb");
});

test("etpgpb rejects invalid URLs and empty pages", () => {
  assert.throws(() =>
    normalizeHtml({
      url: "https://etpgpb.ru/other",
      html: detailHtml,
      observedAt: "2026-11-27T18:00:00Z",
      provenance: "replay",
      artifactUri: "x",
    }),
  );
  assert.throws(() =>
    normalizeHtml({
      url: "https://etpgpb.ru/procedures/etp/701145-test/",
      html: "<html>empty</html>",
      observedAt: "2026-11-27T18:00:00Z",
      provenance: "replay",
      artifactUri: "x",
    }),
  );
});
