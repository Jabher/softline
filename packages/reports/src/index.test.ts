import assert from "node:assert/strict";
import { Readable } from "node:stream";
import test from "node:test";
import ExcelJS from "exceljs";
import {
  procurementSchema,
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
