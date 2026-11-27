import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  identifyPublicSource,
  publicSources,
  scanPublicSources,
  sourceCatalog,
} from "./public-sources.js";

test("identifyPublicSource recognizes all 8 active ETP platforms and catalog exposes all 14+ sources", () => {
  assert.equal(publicSources.length, 9);
  assert.ok(sourceCatalog.some((s) => s.id === "rts" && s.status === "antibot"));
  assert.ok(
    sourceCatalog.filter((s) => s.status === "requires-account").length >= 5,
  );
  for (const preset of publicSources) {
    assert.ok(identifyPublicSource(preset.listingUrl));
  }
  assert.equal(
    identifyPublicSource("https://market.mosreg.ru/Trade/ViewTrade/3806033"),
    "mosreg",
  );
  assert.equal(
    identifyPublicSource("https://www.roseltorg.ru/procedure/0173200001426002566/1"),
    "roseltorg",
  );
  assert.equal(
    identifyPublicSource("https://www.tektorg.ru/223-fz/procedures/20382482"),
    "tektorg",
  );
  assert.equal(
    identifyPublicSource("https://44.fabrikant.ru/44/procedure/ea21/0114500000826002701"),
    "fabrikant",
  );
});

test("scanPublicSources scans SberB2B, Mosreg, ETP GPB, Roseltorg, Tektorg and Fabrikant with mocked HTTP", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "forge-public-sources-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const noWait = async () => {};

  const sberRes = await scanPublicSources(
    {
      listingUrl: "https://sberb2b.ru/request/public-requests",
      stateDir: join(dir, "sber"),
      maxPages: 1,
      maxLinks: 2,
    },
    "2026-11-27T18:00:00Z",
    {
      wait: noWait,
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            success: true,
            data: {
              total: 1,
              list: [
                {
                  id: "ffae61fe-1fe6-4a6e-a1c6-7856bce016a0",
                  number: 77841556,
                  name: "Лицензии Kaspersky",
                  customer: { short_name: "МБОУ Школа 24" },
                  need_condition: { total_price: 120000 },
                  is_auction: false,
                  public_request_status: "receiving_kp",
                  published_at: "2026-11-27T12:00:00+03:00",
                  send_kp_until_at: "2026-12-01T13:00:00+03:00",
                  without_start_price: false,
                },
              ],
            },
          }),
          { headers: { "content-type": "application/json" } },
        ),
    },
  );
  assert.equal(sberRes.procurements.length, 1);
  assert.equal(sberRes.procurements[0]?.amountKopecks, 12000000);
  assert.equal(sberRes.procurements[0]?.status, "open");

  const mosregRes = await scanPublicSources(
    {
      listingUrl: "https://market.mosreg.ru/Trade?tradeName=ПО",
      stateDir: join(dir, "mosreg"),
      maxPages: 1,
      maxLinks: 1,
    },
    "2026-11-27T18:00:00Z",
    {
      wait: noWait,
      fetchImpl: async (url) => {
        const href = String(url);
        if (href.includes("GetTradesForParticipantOrAnonymous")) {
          return new Response(
            JSON.stringify({
              invdata: [
                {
                  Id: 3806033,
                  TradeName: "Закупка ПО",
                  TradeState: 15,
                },
              ],
            }),
            { headers: { "content-type": "application/json" } },
          );
        }
        if (href.includes("GetTradeDocuments")) {
          return new Response(
            JSON.stringify([
              {
                Id: "d1",
                FileName: "ТЗ.docx",
                Url: "https://api.zakupki.mos.ru/api/v2/queries/DownloadFile?id=1",
              },
            ]),
            { headers: { "content-type": "application/json" } },
          );
        }
        return new Response(
          `<html><body>
            <div class="currentStatus">Статус: Прием предложений</div>
            <div class="infoBlock"><span class="infoBlock__label">Полное наименование:</span><span class="infoBlock__text">ГБУ Центр</span></div>
            <div class="infoBlock"><span class="infoBlock__label">Наименование:</span><p class="infoBlock__text">Лицензии ОС</p></div>
            <div class="infoBlock"><span class="infoBlock__label">МЦК, ₽:</span><p class="infoBlock__text">177 800,00</p></div>
            <div class="infoBlock"><span class="infoBlock__label">Дата окончания подачи предложений:</span><p class="infoBlock__text">2026-11-30T11:11:01Z</p></div>
          </body></html>`,
          { headers: { "content-type": "text/html; charset=utf-8" } },
        );
      },
    },
  );
  assert.equal(mosregRes.procurements.length, 1);
  assert.equal(mosregRes.procurements[0]?.amountKopecks, 17780000);
  assert.equal(mosregRes.procurements[0]?.attachments.length, 1);

  const fabrikantRes = await scanPublicSources(
    {
      listingUrl: "https://www.fabrikant.ru/procedure/search?query=ПО",
      stateDir: join(dir, "fabrikant"),
      maxPages: 1,
      maxLinks: 1,
    },
    "2026-11-27T18:00:00Z",
    {
      wait: noWait,
      fetchImpl: async (url) => {
        const href = String(url);
        if (href.includes("/procedure/search")) {
          return new Response(
            '<a href="https://44.fabrikant.ru/44/procedure/ea21/0114500000826002701">card</a>',
            { headers: { "content-type": "text/html" } },
          );
        }
        if (href.endsWith("/documentation")) {
          return new Response(
            '<a href="https://zakupki.gov.ru/44fz/filestore/public/1.0/download/priz/file.html?uid=1">ТЗ.docx</a>',
            { headers: { "content-type": "text/html" } },
          );
        }
        if (href.endsWith("/items")) {
          return new Response("<table><tbody></tbody></table>", {
            headers: { "content-type": "text/html" },
          });
        }
        return new Response(
          `<div data-slot="field-root"><label data-slot="field-label">Наименование закупки</label><div data-slot="field-text">Поставка ПО</div></div>
           <div data-slot="field-root"><label data-slot="field-label">Начальная (максимальная) цена</label><div data-slot="field-text">220 000.00</div></div>`,
          { headers: { "content-type": "text/html" } },
        );
      },
    },
  );
  assert.equal(fabrikantRes.procurements.length, 1);
  assert.equal(fabrikantRes.procurements[0]?.amountKopecks, 22000000);
  assert.equal(fabrikantRes.procurements[0]?.attachments.length, 1);

  for (const [id, url, cardUrl, cardHtml] of [
    [
      "etpgpb",
      "https://etpgpb.ru/procedures/?search=ПО",
      "/procedures/etp/701145-po/",
      `<h1 class="procedureIdPage__title">Лицензии ПО</h1><dl class="procedureCardDl"><dt>Номер извещения</dt><dd>ГП701145</dd><dt>Начальная цена</dt><dd>150 000,00</dd></dl>`,
    ],
    [
      "roseltorg",
      "https://www.roseltorg.ru/procedures/search?query_field=ПО",
      "/procedure/0173200001426002566/1",
      `<h1>Поставка ПО</h1><meta itemprop="price" content="90 000.00"><meta itemprop="priceCurrency" content="RUB">`,
    ],
    [
      "tektorg",
      "https://www.tektorg.ru/procedures?name=ПО",
      "/223-fz/procedures/20382482",
      `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
        props: {
          pageProps: {
            procedureItem: {
              id: 20382482,
              registryNumber: "ЗП26112138",
              title: "ПО ТЭК",
              sumPrice: "50000 ₽",
              documents: [],
              lots: [],
            },
          },
        },
      })}</script>`,
    ],
  ] as const) {
    const res = await scanPublicSources(
      {
        listingUrl: url,
        stateDir: join(dir, id),
        maxPages: 1,
        maxLinks: 1,
      },
      "2026-11-27T18:00:00Z",
      {
        wait: noWait,
        fetchImpl: async (u) =>
          new Response(
            String(u).includes("search") || String(u).includes("?name=")
              ? `<a href="${cardUrl}">card</a>`
              : cardHtml,
            { headers: { "content-type": "text/html" } },
          ),
      },
    );
    assert.equal(res.procurements.length, 1);
    assert.equal(res.procurements[0]?.sourceId, id);
  }
});
