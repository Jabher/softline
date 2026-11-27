import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { normalizeHtml, discover } from "./index.js";
const input = {
  url: "https://rostelecom.roseltorg.ru/reestr",
  html: await readFile(
    new URL("../src/fixtures/registry.html", import.meta.url),
    "utf8",
  ),
  observedAt: "2026-11-27T02:00:00Z",
  provenance: "replay" as const,
  artifactUri: "fixtures/registry.html",
};
test("public registry retains all rows as prequalification, never as a priced purchase", () => {
  const o = normalizeHtml(input);
  assert.equal(o.records.length, 112);
  for (const r of o.records) {
    assert.ok(r.kind === "procurement");
    assert.equal(
      r.data.procedure.purpose.state === "known" &&
        r.data.procedure.purpose.value,
      "prequalification",
    );
    assert.equal(r.data.prices.completeness, "not-read");
  }
  assert.equal(discover(input).links.length, 112);
});
test("unverified Roseltorg sections and error pages fail closed", () => {
  assert.throws(() =>
    normalizeHtml({ ...input, url: "https://www.roseltorg.ru/procedures" }),
  );
  assert.throws(() => normalizeHtml({ ...input, html: "login" }));
});

test("main roseltorg search and procedure card normalize price, deadline, units and docs", () => {
  const listing = discover({
    url: "https://www.roseltorg.ru/procedures/search?query_field=%D0%9F%D0%9E",
    html: '<a href="/procedure/0173200001426002566/1">Поставка ПО</a>',
    observedAt: "2026-11-27T18:00:00Z",
    provenance: "replay",
  });
  assert.equal(listing.links.length, 1);
  assert.equal(listing.links[0]?.externalId, "0173200001426002566");

  const cardHtml = `
  <html><body>
    <span class="lot-header-title__platform">Государственные закупки (44-ФЗ)</span>
    <h1>Поставка программного обеспечения</h1>
    <div class="lot-item__sum lot-price">
      <p>52 426 080<sub>,</sub><sub>00</sub></p>
      <meta itemprop="price" content="52 426 080.00">
      <meta itemprop="priceCurrency" content="RUB">
    </div>
    <div>Публикация извещения 26.11.26 17:19 (МСК) Прием заявок до 04.12.26 10:00 (МСК) Идет прием заявок</div>
    <div class="customer-item"><div class="customer-name"><a>ДИТ ГОРОДА МОСКВЫ</a></div></div>
    <div class="lot-unit">
      <div class="lot-unit__name">Название не указано</div>
      <div class="lot-unit__okpd-name">58.29.11.000 Системы операционные</div>
      <div class="lot-unit__quantity">10</div>
      <div class="lot-unit__okei">Штука</div>
    </div>
    <a class="lot-docs__file" href="https://zakupki.gov.ru/44fz/filestore/public/1.0/download/priz/file.html?uid=123" title="ТЗ.docx"><span>ТЗ.docx</span></a>
  </body></html>`;
  const obs = normalizeHtml({
    url: "https://www.roseltorg.ru/procedure/0173200001426002566/1",
    html: cardHtml,
    observedAt: "2026-11-27T18:00:00Z",
    provenance: "replay",
    artifactUri: "fixtures/roseltorg-card.html",
  });
  const rec = obs.records[0];
  assert.ok(rec?.kind === "procurement");
  assert.equal(
    rec.data.prices.entries[0]?.amount.state === "known" &&
      rec.data.prices.entries[0].amount.value,
    "52426080.00",
  );
  assert.equal(
    rec.data.dates.submissionEndsAt.state === "known" &&
      rec.data.dates.submissionEndsAt.value.instantUtc,
    "2026-12-04T07:00:00.000Z",
  );
  assert.equal(rec.data.unassignedItems.entries[0]?.title.state === "known" && rec.data.unassignedItems.entries[0].title.value, "58.29.11.000 Системы операционные");
  assert.equal(rec.data.attachments.entries.length, 1);
});
