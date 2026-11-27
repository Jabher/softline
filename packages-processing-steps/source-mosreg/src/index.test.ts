import test from "node:test";
import assert from "node:assert/strict";
import { discover, normalizeHtml, plugin } from "./index.js";

const listingJson = JSON.stringify({
  totalpages: 1,
  currpage: 1,
  totalrecords: 1,
  invdata: [
    {
      TradeState: 15,
      TradeStateName: "Прием предложений",
      CustomerFullName:
        'ГОСУДАРСТВЕННОЕ БЮДЖЕТНОЕ УЧРЕЖДЕНИЕ ГОРОДА МОСКВЫ "ОКРУЖНОЙ ОБЩЕСТВЕННЫЙ ЦЕНТР ИМЕНИ МОССОВЕТА"',
      TradeName:
        "ТОВАРЫ ИНФОРМАЦИОННО-ТЕХНОЛОГИЧЕСКИЕ, СРЕДСТВА СВЯЗИ, ОРГТЕХНИКА, ЭЛЕКТРОНИКА (ВКЛЮЧАЯ ПРОГРАММНОЕ ОБЕСПЕЧЕНИЕ)",
      Id: 3806033,
      InitialPrice: 177800.0,
      IsInitialPriceDefined: true,
      FillingApplicationEndDate: "2026-11-30T11:11:01.107Z",
      PublicationDate: "2026-11-27T11:15:00Z",
    },
  ],
});

const viewTradeHtml = `
<html><body>
  <div class="currentStatus active"><span>Статус:&nbsp;Прием предложений</span></div>
  <div class="informationAboutCustomer__data-infoBlock infoBlock">
    <span class="infoBlock__label">Полное наименование: </span>
    <a class="infoBlock__link" href="https://old.zakupki.mos.ru/">ГБУ МОССОВЕТА</a>
  </div>
  <div class="informationAboutCustomer__data-infoBlock infoBlock">
    <span class="infoBlock__label">Адрес места нахождения: </span>
    <p class="infoBlock__text">107061, город Москва, Преображенская площадь, дом 12</p>
  </div>
  <div class="informationAboutCustomer__informationPurchase-infoBlock infoBlock">
    <span class="infoBlock__label">Наименование:</span>
    <p class="infoBlock__text">Приобретение антивирусного программного обеспечения</p>
  </div>
  <div class="informationAboutCustomer__informationPurchase-infoBlock infoBlock">
    <span class="infoBlock__label">Дата окончания подачи предложений:</span>
    <p class="infoBlock__text localize_datetime_seconds">2026-11-30T11:11:01.107Z</p>
  </div>
  <div class="informationAboutCustomer__informationPurchase-infoBlock infoBlock">
    <span class="infoBlock__label">МЦК, ₽:</span>
    <p class="infoBlock__text price">177&#160;800,00</p>
  </div>
</body></html>`;

const docsJson = JSON.stringify([
  {
    Id: "abbbfdbf-26b1-448a-b302-3f229e2acb67",
    FileName: "Техническое задание (1)",
    Url: "https://api.zakupki.mos.ru/api/v2/queries/DownloadFile?query=%7B%22id%22%3A288515702%7D",
    UserFileNameFromOuterSystem: "Техническое задание.docx",
    Type: "Наименование",
  },
]);

test("mosreg discover and normalizeHtml parse API listing, ViewTrade HTML and TradeDocuments", () => {
  const disc = discover({
    url: "https://api.market.mosreg.ru/api/Trade/GetTradesForParticipantOrAnonymous",
    html: listingJson,
    observedAt: "2026-11-27T18:00:00Z",
    provenance: "replay",
  });
  assert.equal(disc.links.length, 1);
  assert.equal(
    disc.links[0]?.url,
    "https://market.mosreg.ru/Trade/ViewTrade/3806033",
  );

  const obs = normalizeHtml({
    url: "https://market.mosreg.ru/Trade/ViewTrade/3806033",
    html: viewTradeHtml,
    docsJson,
    observedAt: "2026-11-27T18:00:00Z",
    provenance: "replay",
    artifactUri: "fixtures/3806033.html",
  });
  const rec = obs.records[0];
  assert.ok(rec?.kind === "procurement");
  assert.equal(
    rec.data.title.state === "known" && rec.data.title.value,
    "Приобретение антивирусного программного обеспечения",
  );
  assert.equal(rec.data.parties.entries[0]?.role, "buyer");
  assert.equal(
    rec.data.parties.entries[0]?.name.state === "known" &&
      rec.data.parties.entries[0].name.value,
    "ГБУ МОССОВЕТА",
  );
  assert.equal(
    rec.data.stage.state === "known" && rec.data.stage.value,
    "accepting",
  );
  assert.equal(
    rec.data.prices.entries[0]?.amount.state === "known" &&
      rec.data.prices.entries[0].amount.value,
    "177800.00",
  );
  assert.equal(
    rec.data.dates.submissionEndsAt.state === "known" &&
      rec.data.dates.submissionEndsAt.value.instantUtc,
    "2026-11-30T11:11:01.107Z",
  );
  assert.equal(rec.data.attachments.entries.length, 1);
  assert.equal(
    rec.data.attachments.entries[0]?.name.state === "known" &&
      rec.data.attachments.entries[0].name.value,
    "Техническое задание.docx",
  );
  assert.equal(plugin.id, "mosreg");
});

test("mosreg rejects unsupported URLs and empty HTML", () => {
  assert.throws(() =>
    normalizeHtml({
      url: "https://market.mosreg.ru/Other",
      html: viewTradeHtml,
      observedAt: "2026-11-27T18:00:00Z",
      provenance: "replay",
      artifactUri: "x",
    }),
  );
  assert.throws(() =>
    normalizeHtml({
      url: "https://market.mosreg.ru/Trade/ViewTrade/3806033",
      html: "<html>empty</html>",
      observedAt: "2026-11-27T18:00:00Z",
      provenance: "replay",
      artifactUri: "x",
    }),
  );
});
