import assert from "node:assert/strict";
import { Readable } from "node:stream";
import test from "node:test";
import ExcelJS from "exceljs";
import {
  procurementSchema,
  productSchema,
  featureSchema,
  type ReportInput,
} from "@forge/domain";
import { generateReport } from "./index.js";

test("XLSX retains rejected rows, typed values, positions, evidence and coverage", async () => {
  const procurement = procurementSchema.parse({
    id: "p-1",
    externalId: "ext-1",
    sourceId: "market",
    url: "https://example.test/p-1",
    title: "Лицензии",
    customer: "Заказчик",
    observedAt: "2026-11-26T09:00:00Z",
    publishedAt: null,
    deadline: "2026-12-01T12:00:00Z",
    provenance: "mock",
    documentId: "doc-1",
    status: "open",
    amountKopecks: 250_001,
    currency: "RUB",
    isSoftware: true,
    simplified: null,
    mspOnly: false,
    hasSpecification: null,
    payment: null,
    contract: null,
    delivery: null,
    quoteValidUntil: null,
    features: [
      {
        featureId: "seats",
        status: "known",
        value: 25,
        evidence: [
          {
            sourceUrl: "https://example.test/p-1",
            quote: "25 лицензий",
            observedAt: "2026-11-26T09:00:00Z",
            documentId: "doc-1",
          },
        ],
      },
      {
        featureId: "support",
        status: "not-applicable",
        value: null,
        evidence: [],
      },
    ],
    items: [
      {
        id: "i-1",
        name: "Лицензии",
        quantity: 25,
        unit: "шт",
        requirements: [],
      },
    ],
  });
  const input: ReportInput = {
    id: "release-1",
    createdAt: "2026-11-26T10:00:00Z",
    schema: [
      featureSchema.parse({
        id: "seats",
        label: "Места",
        type: "number",
        unit: "шт",
      }),
      featureSchema.parse({
        id: "support",
        label: "Поддержка",
        type: "boolean",
        unit: null,
      }),
    ],
    rows: [
      {
        procurement,
        eligibility: {
          kind: "needs-review",
          reasons: ["Упрощённое КП неизвестно"],
        },
        offer: null,
      },
    ],
    coverage: [
      {
        sourceId: "market",
        url: "https://example.test",
        checkedAt: "2026-11-26T09:00:00Z",
        status: "partial",
        discovered: 2,
        read: 1,
        detail: "Одна карточка недоступна",
        provenance: "mock",
      },
    ],
    changes: [{ procurementId: "p-1", description: "Изменился срок" }],
  };
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.read(Readable.from([await generateReport(input)]));
  const main = workbook.getWorksheet("Закупки");
  assert.ok(main);
  assert.equal(main.rowCount, 7);
  assert.equal(main.getCell("D6").value, 2500.01);
  assert.ok(main.getCell("C6").value instanceof Date);
  assert.equal(main.getCell("A6").value, "Нужно уточнить");
  assert.equal(main.getCell("AB5").value, "Места");
  assert.equal(main.getCell("AC5").value, "Поддержка");
  assert.equal(main.getCell("AB6").value, 25);
  assert.equal(main.getCell("AC6").value, "Неприменимо");
  assert.ok(main.getTable("Procurements"));
  assert.equal(main.getTable("Procurements").totalsRow, true);
  assert.equal(main.getCell("D7").formula, "SUBTOTAL(109,Procurements[НМЦ, ₽])");
  assert.equal(main.getCell("D7").result, 2500.01);
  assert.match(main.getCell("A3").formula, /SUBTOTAL\(103,Procurements/);
  assert.equal(main.getColumn(11).hidden, true);
  assert.equal(main.getColumn(21).outlineLevel, 2);
  assert.equal(main.pageSetup.printArea, "A1:E7");
  assert.equal(main.views[0]?.showGridLines, false);
  const view = main.views[0];
  assert.ok(view?.state === "frozen");
  assert.equal(view.xSplit, 2);
  assert.equal(view.ySplit, 5);
  assert.equal(main.getCell("B6").alignment.wrapText, true);
  assert.equal(main.getCell("D6").alignment.horizontal, "right");
  assert.equal(main.views[0]?.state, "frozen");
  assert.equal(workbook.getWorksheet("Позиции")?.getCell("D6").value, 25);
  assert.equal(
    workbook.getWorksheet("Основания")?.getCell("F6").value,
    "25 лицензий",
  );
  assert.equal(
    workbook.getWorksheet("Основания")?.getCell("F7").value,
    "Нет проверенной цитаты",
  );
  assert.equal(
    workbook.getWorksheet("Изменения")?.getCell("B6").value,
    "Изменился срок",
  );
  assert.equal(
    workbook.getWorksheet("Источники")?.getCell("D6").value,
    "Частичное",
  );
});

test("XLSX appends margin estimation columns to Позиции and adds Экономика и маржа sheet", async () => {
  const procurement = procurementSchema.parse({
    id: "p-margin",
    externalId: "ext-margin",
    sourceId: "market",
    url: "https://example.test/p-margin",
    title: "Лицензии с оценкой маржи",
    customer: "Заказчик",
    observedAt: "2026-11-26T09:00:00Z",
    publishedAt: null,
    deadline: "2026-12-01T12:00:00Z",
    provenance: "live",
    documentId: "doc-m",
    status: "open",
    amountKopecks: 500_000,
    currency: "RUB",
    isSoftware: true,
    simplified: true,
    mspOnly: false,
    hasSpecification: true,
    payment: null,
    contract: null,
    delivery: null,
    quoteValidUntil: null,
    features: [],
    items: [
      {
        id: "i-1",
        name: "Лицензия ПО",
        quantity: 2,
        unit: "шт",
        requirements: [],
      },
    ],
  });
  const product = productSchema.parse({
    id: "softline:SKU-M1",
    sku: "SKU-M1",
    name: "Лицензия ПО",
    url: "https://store.softline.ru/sku-m1/",
    category: "astra",
    licenseKind: "new",
    unit: "шт",
    packSize: 1,
    priceKopecks: 200_000,
    vatRate: 22,
    taxTreatment: "vat",
    taxBasis: "included",
    observedAt: "2026-11-26T09:00:00Z",
    provenance: "live",
    features: [],
  });
  const input: ReportInput = {
    id: "release-margin",
    createdAt: "2026-11-26T10:00:00Z",
    schema: [],
    rows: [
      {
        procurement,
        eligibility: { kind: "eligible", reasons: ["ОК"] },
        offer: {
          procurementId: "p-margin",
          status: "ready",
          lines: [
            {
              itemId: "i-1",
              product,
              packs: 2,
              quantity: 2,
              totalKopecks: 400_000,
              reasons: [],
            },
          ],
          totalKopecks: 400_000,
          reasons: [],
        },
      },
    ],
    coverage: [],
    changes: [],
  };
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.read(Readable.from([await generateReport(input)]));

  const positions = workbook.getWorksheet("Позиции");
  assert.ok(positions);
  assert.equal(positions.getCell("K6").value, 4000);
  assert.equal(positions.getCell("M5").value, "Цена витрины Softline, ₽");
  assert.equal(positions.getCell("N5").value, "Скидка вендора, % (ввод)");
  assert.equal(positions.getCell("O5").value, "Оценка себестоимости, ₽");
  assert.equal(positions.getCell("P5").value, "Оценка маржи, ₽");
  assert.equal(positions.getCell("Q5").value, "Маржа, %");
  assert.equal(positions.getCell("M6").formula, 'IF(ISNUMBER(K6),K6,"Неизвестно")');
  assert.equal(positions.getCell("M6").result, 4000);
  assert.equal(positions.getColumn(14).numFmt, "0.0%");
  assert.equal(
    positions.getCell("O6").formula,
    'IF(AND(ISNUMBER(M6),ISNUMBER(N6)),M6*(1-N6),"")',
  );
  assert.equal(positions.getCell("P6").formula, 'IF(ISNUMBER(O6),M6-O6,"")');
  assert.equal(
    positions.getCell("Q6").formula,
    'IF(AND(ISNUMBER(P6),M6>0),P6/M6,"")',
  );

  const margin = workbook.getWorksheet("Экономика и маржа");
  assert.ok(margin);
  assert.ok(margin.getTable("MarginEconomics"));
  assert.match(String(margin.getCell("A3").value), /store\.softline\.ru/);
  assert.equal(margin.getCell("A6").value, "p-margin");
  assert.equal(margin.getCell("C6").formula, 'IF(ISNUMBER(Закупки!D6),Закупки!D6,"Неизвестно")');
  assert.equal(margin.getCell("C6").result, 5000);
  assert.match(margin.getCell("D6").formula, /SUMIF\(Позиции!\$A\$6:\$A\$6,A6,Позиции!\$M\$6:\$M\$6\)/);
  assert.equal(margin.getCell("D6").result, 4000);
  assert.equal(
    margin.getCell("E6").formula,
    'IF(AND(ISNUMBER(C6),ISNUMBER(D6)),C6-D6,"")',
  );
  assert.equal(margin.getCell("E6").result, 1000);
  assert.equal(
    margin.getCell("F6").formula,
    'IF(AND(ISNUMBER(E6),C6>0),E6/C6,"")',
  );
  assert.equal(margin.getCell("F6").result, 0.2);
  assert.equal(margin.getColumn(7).numFmt, "0.0%");
  assert.equal(
    margin.getCell("H6").formula,
    'IF(AND(ISNUMBER(D6),ISNUMBER(G6)),D6*G6,"")',
  );
  assert.equal(
    margin.getCell("I6").formula,
    'IF(AND(ISNUMBER(H6),D6>0),H6/D6,"")',
  );
});
