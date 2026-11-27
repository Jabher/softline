import test from "node:test";
import assert from "node:assert/strict";
import { discover, normalizeHtml, plugin } from "./index.js";

const detailHtml = `
<html><body>
<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
  props: {
    pageProps: {
      procedureItem: {
        id: 20382482,
        registryNumber: "ЗП26112138",
        title: "Поставка лицензий на программное обеспечение",
        organizerName: "ГАУЗ СО НИЖНЕТАГИЛЬСКАЯ ОБЛАСТНАЯ БОЛЬНИЦА",
        statusName: "Приём заявок",
        typeName: "Запрос котировок",
        sumPrice: "4547190 ₽",
        sectionAlias: "zakupki",
        dates: {
          datePublished: "2026-11-20T14:31:51+03:00",
          dateEndRegistration: "2026-11-30T06:00:00+03:00",
        },
        lots: [
          {
            id: 23871138,
            subject: "Поставка лицензий ПО",
            startPrice: "4547190 ₽",
            smallBizOnly: true,
            customers: [{ fullName: "ГАУЗ СО НИЖНЕТАГИЛЬСКАЯ ОБЛАСТНАЯ БОЛЬНИЦА" }],
          },
        ],
        documents: [
          {
            id: 20924656,
            filename: "tz.zip",
            httpLink: "https://api.tektorg.ru/open-api/documents/procedure/20924656",
          },
        ],
      },
    },
  },
})}</script>
<a href="/documents/soglasie.pdf">Игнорировать</a>
</body></html>`;

test("tektorg discover and normalizeHtml parse Next data procedureItem and attachments", () => {
  const disc = discover({
    url: "https://www.tektorg.ru/procedures?name=%D0%9F%D0%9E",
    html: '<a href="/223-fz/procedures/20382482">proc</a><a href="/market/procedures/20129060">mkt</a>',
    observedAt: "2026-11-27T18:00:00Z",
    provenance: "replay",
  });
  assert.equal(disc.links.length, 2);

  const obs = normalizeHtml({
    url: "https://www.tektorg.ru/223-fz/procedures/20382482",
    html: detailHtml,
    observedAt: "2026-11-27T18:00:00Z",
    provenance: "replay",
    artifactUri: "fixtures/tektorg.html",
  });
  const rec = obs.records[0];
  assert.ok(rec?.kind === "procurement");
  assert.equal(
    rec.data.prices.entries[0]?.amount.state === "known" &&
      rec.data.prices.entries[0].amount.value,
    "4547190",
  );
  assert.equal(
    rec.data.stage.state === "known" && rec.data.stage.value,
    "accepting",
  );
  assert.equal(rec.data.attachments.entries.length, 1);
  assert.equal(plugin.id, "tektorg");
});
