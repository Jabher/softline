import { appendOpportunityReview } from './opportunity-review.js';
import type { OpportunityAssessment } from '@forge/domain';
export * from './opportunity-review.js';
import ExcelJS from "exceljs";
import type {
  FeatureDefinition,
  FeatureValue,
  ReportInput,
} from "@forge/domain";

const UNKNOWN = "Неизвестно";
const NOT_APPLICABLE = "Неприменимо";

function dateCell(value: string | null): Date | string {
  if (value === null) return UNKNOWN;
  const parsed = new Date(value);
  return Number.isNaN(parsed.valueOf()) ? UNKNOWN : parsed;
}

function rubles(kopecks: number | null): number | string {
  return kopecks === null ? UNKNOWN : kopecks / 100;
}

function nullable(
  value: string | number | boolean | null,
): string | number | boolean {
  return value === null ? UNKNOWN : value;
}

function featureCell(
  definition: FeatureDefinition,
  value: FeatureValue | undefined,
): string | number | boolean | Date {
  if (value === undefined || value.status === "unknown") return UNKNOWN;
  if (value.status === "not-applicable") return NOT_APPLICABLE;
  if (value.value === null) return UNKNOWN;
  if (definition.type === "date")
    return typeof value.value === "string" ? dateCell(value.value) : UNKNOWN;
  if (definition.type === "number")
    return typeof value.value === "number" ? value.value : UNKNOWN;
  if (definition.type === "boolean")
    return typeof value.value === "boolean" ? value.value : UNKNOWN;
  return typeof value.value === "string" ? value.value : UNKNOWN;
}

const HEADER_ROW = 5;
const palette = {
  ink: "FF243247",
  muted: "FF526174",
  header: "FF26364A",
  stripe: "FFF3F6F9",
  line: "FFDCE3EA",
  accent: "FF80142D",
};
const eligibilityLabels = {
  eligible: "Подходит",
  "needs-review": "Нужно уточнить",
  rejected: "Не подходит",
};
const offerLabels = {
  ready: "Комплект подобран",
  "needs-review": "Проверить комплект",
  unmatched: "Не подобран",
};

function sheet(
  workbook: ExcelJS.Workbook,
  name: string,
  headers: string[],
): ExcelJS.Worksheet {
  const result = workbook.addWorksheet(name, {
    views: [
      {
        state: "frozen",
        ySplit: HEADER_ROW,
        xSplit: name === "Закупки" ? 2 : 1,
        showGridLines: false,
        zoomScale: 90,
      },
    ],
    properties: {
      defaultRowHeight: 24,
      tabColor: { argb: name === "Закупки" ? palette.accent : "FFB4BFCC" },
    },
  });
  result.getCell("A1").value = name === "Закупки" ? "Закупки ПО" : name;
  result.getCell("A1").font = {
    name: "Arial",
    size: 14,
    bold: true,
    color: { argb: palette.ink },
  };
  result.getRow(1).height = 30;
  result.getRow(2).height = 22;
  result.getRow(3).height = 22;
  result.getRow(4).height = 8;
  result.getRow(HEADER_ROW).values = headers;
  headers.forEach((label, index) => {
    const textColumn =
      /Название|Позиция$|Товар$|Цитата|Причин|Детали|Изменение|Оплата|Договор|Поставка/.test(
        label,
      );
    result.getColumn(index + 1).width = textColumn
      ? 46
      : /URL/.test(label)
        ? 28
        : 22;
  });
  result.pageSetup = {
    orientation: "landscape",
    paperSize: 9,
    printTitlesRow: "5:5",
  };
  return result;
}

/** Formatting is bounded to the table; status colour always has a text label. */
function finishSheet(worksheet: ExcelJS.Worksheet, context: string): void {
  worksheet.getCell("A2").value = context;
  for (const row of [2, 3])
    worksheet.getCell(row, 1).font = {
      name: "Arial",
      size: 11,
      color: { argb: palette.muted },
    };
  for (let rowIndex = HEADER_ROW; rowIndex <= worksheet.rowCount; rowIndex++) {
    const row = worksheet.getRow(rowIndex);
    let lines = 1;
    row.eachCell({ includeEmpty: true }, (cell, column) => {
      const header = rowIndex === HEADER_ROW;
      const hyperlink =
        typeof cell.value === "object" &&
        cell.value !== null &&
        "hyperlink" in cell.value;
      const numeric =
        typeof cell.value === "number" ||
        cell.value instanceof Date ||
        (typeof cell.value === "object" &&
          cell.value !== null &&
          "formula" in cell.value &&
          (typeof cell.value.result === "number" || cell.value.result === ""));
      cell.font = {
        name: "Arial",
        size: 11,
        bold: header,
        color: {
          argb: header ? "FFFFFFFF" : hyperlink ? "FF175C9C" : palette.ink,
        },
        ...(hyperlink ? { underline: true } : {}),
      };
      cell.alignment = {
        vertical: "middle",
        horizontal: header ? "center" : numeric ? "right" : "left",
        wrapText: true,
        indent: header ? 0 : 1,
      };
      if (header)
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: palette.header },
        };
      if (header)
        cell.border = { right: { style: "thin", color: { argb: "FFFFFFFF" } } };
      const width = Math.max(8, (worksheet.getColumn(column).width ?? 22) - 3);
      // ExcelJS has no font-metric autofit; reserve space for wrapped Cyrillic and long URLs.
      const text = cell.value instanceof Date ? "26.11.2026 15:00" : cell.text;
      if (worksheet.getCell(HEADER_ROW, column).text.startsWith('Требования JSON') && !header) {
        cell.alignment = { ...cell.alignment, wrapText: false };
        return;
      }
      lines = Math.max(
        lines,
        ...text
          .split("\n")
          .map((part) => Math.ceil(part.length / (width * 0.85))),
      );
    });
    row.height =
      rowIndex === HEADER_ROW
        ? Math.max(36, lines * 16 + 12)
        : Math.min(409, Math.max(36, lines * 16 + 12));
  }
}

/** Real ListObjects own filters and row stripes; direct fills must not mask table styles. */
function nativeTable(worksheet: ExcelJS.Worksheet, name: string): void {
  const count = worksheet.columnCount;
  const lastDataRow = worksheet.rowCount;
  const main = name === "Procurements";
  const rows: ExcelJS.CellValue[][] = [];
  for (let row = HEADER_ROW + 1; row <= lastDataRow; row++) {
    rows.push(
      Array.from(
        { length: count },
        (_, column) => worksheet.getCell(row, column + 1).value,
      ),
    );
  }
  if (rows.length > 0)
    worksheet.addTable({
      name,
      ref: `A${HEADER_ROW}`,
      headerRow: true,
      totalsRow: main && rows.length > 0,
      style: { theme: "TableStyleMedium2", showRowStripes: true },
      columns: Array.from({ length: count }, (_, column) => ({
        name: worksheet.getCell(HEADER_ROW, column + 1).text,
        filterButton: true,
        ...(main && column === 0 ? { totalsRowLabel: "Итого по фильтру" } : {}),
        ...(main && column === 3 ? { totalsRowFunction: "sum" as const } : {}),
      })),
      rows,
    });
  if (main && rows.length > 0) {
    const sum = rows.reduce(
      (total, row) => total + (typeof row[3] === "number" ? row[3] : 0),
      0,
    );
    const cell = worksheet.getCell(lastDataRow + 1, 4);
    cell.value = { formula: "SUBTOTAL(109,Procurements[НМЦ, ₽])", result: sum };
    const total = worksheet.getRow(lastDataRow + 1);
    total.height = 30;
    total.eachCell((cell) => {
      cell.font = {
        name: "Arial",
        size: 11,
        bold: true,
        color: { argb: palette.ink },
      };
      cell.border = { top: { style: "thin", color: { argb: palette.line } } };
    });
  }
  worksheet.pageSetup = {
    ...worksheet.pageSetup,
    paperSize: 9,
    fitToPage: main,
    fitToWidth: 1,
    fitToHeight: 0,
    scale: 90,
    printArea: `A1:${main ? "E" : worksheet.getColumn(count).letter}${worksheet.rowCount}`,
    printTitlesColumn: main ? "A:B" : "A:A",
    margins: {
      left: 0.25,
      right: 0.25,
      top: 0.4,
      bottom: 0.4,
      header: 0.15,
      footer: 0.15,
    },
  };
  worksheet.headerFooter.oddFooter = "&LSoftline Forge&C&A&RСтраница &P из &N";
}

function statusFormat(
  worksheet: ExcelJS.Worksheet,
  column: number,
  rules: { label: string; ink: string; fill: string }[],
): void {
  if (worksheet.rowCount <= HEADER_ROW) return;
  const letter = worksheet.getColumn(column).letter;
  worksheet.addConditionalFormatting({
    ref: `${letter}${HEADER_ROW + 1}:${letter}${worksheet.rowCount}`,
    rules: rules.map(({ label, ink, fill }, index) => ({
      type: "expression",
      priority: index + 1,
      formulae: [`${letter}${HEADER_ROW + 1}="${label}"`],
      style: {
        font: { bold: true, color: { argb: ink } },
        fill: { type: "pattern", pattern: "solid", fgColor: { argb: fill } },
      },
    })),
  });
}

function link(
  worksheet: ExcelJS.Worksheet,
  row: number,
  column: number,
  url: string,
): void {
  if (!/^https?:\/\//iu.test(url)) return;
  const cell = worksheet.getCell(row, column);
  cell.value = { text: new URL(url).hostname, hyperlink: url };
  cell.font = { color: { argb: "FF0563C1" }, underline: true };
}

function styleMoney(worksheet: ExcelJS.Worksheet, columns: number[]): void {
  for (const column of columns)
    worksheet.getColumn(column).numFmt = '#,##0.00 "₽"';
}

function stylePercent(worksheet: ExcelJS.Worksheet, columns: number[]): void {
  for (const column of columns)
    worksheet.getColumn(column).numFmt = "0.0%";
}

function styleDate(worksheet: ExcelJS.Worksheet, columns: number[]): void {
  for (const column of columns)
    worksheet.getColumn(column).numFmt = 'dd"."mm"."yyyy hh:mm';
}

export async function generateReport(input: ReportInput, assessments: readonly OpportunityAssessment[] = []): Promise<Uint8Array> {
  const definitions = [...input.schema].sort((a, b) =>
    a.id.localeCompare(b.id),
  );
  if (
    new Set(definitions.map((feature) => feature.id)).size !==
    definitions.length
  )
    throw new Error("Duplicate feature IDs in report schema");
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Softline Forge";
  workbook.created = new Date(input.createdAt);

  const fixedHeaders = [
    "Квалификация",
    "Название",
    "Срок подачи",
    "НМЦ, ₽",
    "Подбор для КП",
    "Заказчик",
    "Источник",
    "URL",
    "Причины",
    "Причины КП",
    "Оплата",
    "Договор",
    "Поставка",
    "Срок действия КП",
    "ТЗ приложено",
    "ПО",
    "Упрощённое КП",
    "Только МСП",
    "Статус",
    "Происхождение",
    "Внешний ID",
    "ID закупки",
    "Обнаружено",
    "Опубликовано",
    "Валюта",
    "Число позиций",
    "Документ ID",
  ];
  const fixedHeaderSet = new Set(fixedHeaders);
  const labelCounts = new Map<string, number>();
  for (const feature of definitions) {
    labelCounts.set(feature.label, (labelCounts.get(feature.label) ?? 0) + 1);
  }
  const mainHeaders = [
    ...fixedHeaders,
    ...definitions.map((feature) =>
      fixedHeaderSet.has(feature.label) || (labelCounts.get(feature.label) ?? 0) > 1
        ? `${feature.label} [${feature.id}]`
        : feature.label,
    ),
  ];
  const main = sheet(workbook, "Закупки", mainHeaders);
  const positions = sheet(workbook, "Позиции", [
    "ID закупки",
    "ID позиции",
    "Позиция",
    "Количество",
    "Единица",
    "Требования",
    "SKU предложения",
    "Товар",
    "Упаковок",
    "Количество в КП",
    "Сумма, ₽",
    "Причины",
    "Цена витрины Softline, ₽",
    "Скидка вендора, % (ввод)",
    "Оценка себестоимости, ₽",
    "Оценка маржи, ₽",
    "Маржа, %",
  ]);
  const margin = sheet(workbook, "Экономика и маржа", [
    "ID закупки",
    "Название",
    "НМЦ, ₽",
    "Сумма по витрине Softline, ₽",
    "Запас к НМЦ, ₽",
    "Запас к НМЦ, %",
    "Скидка вендора, % (ввод)",
    "Оценка маржи, ₽",
    "Оценка маржи, %",
  ]);
  const evidence = sheet(workbook, "Основания", [
    "ID закупки",
    "ID позиции",
    "ID признака",
    "Тип",
    "Значение / требование",
    "Цитата",
    "URL источника",
    "Документ ID",
    "Наблюдалось",
  ]);
  const changes = sheet(workbook, "Изменения", ["ID закупки", "Изменение"]);
  const sources = sheet(workbook, "Источники", [
    "Источник",
    "URL",
    "Проверено",
    "Статус покрытия",
    "Найдено",
    "Прочитано",
    "Детали",
    "Происхождение",
  ]);
  const schema = sheet(workbook, "Схема признаков", [
    "ID",
    "Название",
    "Тип",
    "Единица",
  ]);

  for (const feature of definitions)
    schema.addRow([
      feature.id,
      feature.label,
      { text: "Текст", number: "Число", boolean: "Да/нет", date: "Дата" }[
        feature.type
      ],
      feature.unit ?? NOT_APPLICABLE,
    ]);
  for (const row of input.rows) {
    const p = row.procurement;
    const values = new Map(p.features.map((value) => [value.featureId, value]));
    const number = main.addRow([
      eligibilityLabels[row.eligibility.kind],
      p.title,
      dateCell(p.deadline),
      rubles(p.amountKopecks),
      row.offer ? offerLabels[row.offer.status] : "Не оценивалось",
      nullable(p.customer),
      p.sourceId,
      p.url,
      row.eligibility.reasons.join("; "),
      row.offer?.reasons.join("; ") || "—",
      nullable(p.payment),
      nullable(p.contract),
      nullable(p.delivery),
      dateCell(p.quoteValidUntil),
      nullable(p.hasSpecification),
      nullable(p.isSoftware),
      nullable(p.simplified),
      nullable(p.mspOnly),
      { open: "Приём открыт", closed: "Приём закрыт", unknown: UNKNOWN }[
        p.status
      ],
      p.provenance,
      p.externalId,
      p.id,
      dateCell(p.observedAt),
      dateCell(p.publishedAt),
      nullable(p.currency),
      p.items.length,
      p.documentId,
      ...definitions.map((definition) =>
        featureCell(definition, values.get(definition.id)),
      ),
    ]).number;
    link(main, number, 8, p.url);

    for (const item of p.items) {
      const lines =
        row.offer?.lines.filter((line) => line.itemId === item.id) ?? [];
      const addPositionRow = (
        baseCells: ExcelJS.CellValue[],
        knownRubles: number | string,
      ) => {
        const r = positions.rowCount + 1;
        positions.addRow([
          ...baseCells,
          { formula: `IF(ISNUMBER(K${r}),K${r},"Неизвестно")`, result: knownRubles },
          null,
          { formula: `IF(AND(ISNUMBER(M${r}),ISNUMBER(N${r})),M${r}*(1-N${r}),"")`, result: "" },
          { formula: `IF(ISNUMBER(O${r}),M${r}-O${r},"")`, result: "" },
          { formula: `IF(AND(ISNUMBER(P${r}),M${r}>0),P${r}/M${r},"")`, result: "" },
        ]);
      };
      if (lines.length === 0) {
        addPositionRow(
          [
            p.id,
            item.id,
            item.name,
            item.quantity ?? UNKNOWN,
            item.unit ?? UNKNOWN,
            item.requirements.length,
            UNKNOWN,
            UNKNOWN,
            UNKNOWN,
            UNKNOWN,
            UNKNOWN,
            UNKNOWN,
          ],
          UNKNOWN,
        );
      } else {
        for (const line of lines) {
          const lineRubles = rubles(line.totalKopecks);
          addPositionRow(
            [
              p.id,
              item.id,
              item.name,
              item.quantity ?? UNKNOWN,
              item.unit ?? UNKNOWN,
              item.requirements.length,
              line.product.sku,
              line.product.name,
              line.packs,
              line.quantity,
              lineRubles,
              line.reasons.join("; "),
            ],
            lineRubles,
          );
        }
      }
      for (const requirement of item.requirements) {
        if (requirement.evidence.length === 0)
          evidence.addRow([
            p.id,
            item.id,
            requirement.featureId,
            {
              mandatory: "Обязательное",
              desirable: "Желательное",
              optional: "Опциональное",
              unknown: "Важность неизвестна",
            }[requirement.importance],
            `${requirement.operator} ${requirement.value}`,
            "Нет проверенной цитаты",
            UNKNOWN,
            p.documentId,
            dateCell(p.observedAt),
          ]);
        for (const proof of requirement.evidence) {
          const evidenceRow = evidence.addRow([
            p.id,
            item.id,
            requirement.featureId,
            {
              mandatory: "Обязательное",
              desirable: "Желательное",
              optional: "Опциональное",
              unknown: "Важность неизвестна",
            }[requirement.importance],
            `${requirement.operator} ${requirement.value}`,
            proof.quote,
            proof.sourceUrl,
            proof.documentId,
            dateCell(proof.observedAt),
          ]).number;
          link(evidence, evidenceRow, 7, proof.sourceUrl);
        }
      }
    }
    for (const value of p.features) {
      if (value.evidence.length === 0)
        evidence.addRow([
          p.id,
          NOT_APPLICABLE,
          value.featureId,
          {
            known: "Значение установлено",
            unknown: "Неизвестно",
            "not-applicable": "Неприменимо",
          }[value.status],
          value.value ?? UNKNOWN,
          "Нет проверенной цитаты",
          UNKNOWN,
          p.documentId,
          dateCell(p.observedAt),
        ]);
      for (const proof of value.evidence) {
        const evidenceRow = evidence.addRow([
          p.id,
          NOT_APPLICABLE,
          value.featureId,
          {
            known: "Значение установлено",
            unknown: "Неизвестно",
            "not-applicable": "Неприменимо",
          }[value.status],
          value.value ?? UNKNOWN,
          proof.quote,
          proof.sourceUrl,
          proof.documentId,
          dateCell(proof.observedAt),
        ]).number;
        link(evidence, evidenceRow, 7, proof.sourceUrl);
      }
    }
  }
  const lastPositionRow = positions.rowCount;
  for (const row of input.rows) {
    const p = row.procurement;
    const r = margin.rowCount + 1;
    const nmcRubles = rubles(p.amountKopecks);
    const offerRubles =
      row.offer?.totalKopecks !== null && row.offer?.totalKopecks !== undefined
        ? row.offer.totalKopecks / 100
        : null;
    const showcaseCell: ExcelJS.CellValue =
      lastPositionRow >= HEADER_ROW + 1
        ? {
            formula: `IF(COUNTIFS(Позиции!$A$6:$A$${lastPositionRow},A${r},Позиции!$K$6:$K$${lastPositionRow},">=0")>0,SUMIF(Позиции!$A$6:$A$${lastPositionRow},A${r},Позиции!$M$6:$M$${lastPositionRow}),"")`,
            result: offerRubles ?? "",
          }
        : "";
    const reserveRubles =
      typeof nmcRubles === "number" && offerRubles !== null
        ? nmcRubles - offerRubles
        : "";
    const reservePct =
      typeof nmcRubles === "number" &&
      nmcRubles > 0 &&
      typeof reserveRubles === "number"
        ? reserveRubles / nmcRubles
        : "";
    margin.addRow([
      p.id,
      p.title,
      {
        formula: `IF(ISNUMBER(Закупки!D${r}),Закупки!D${r},"Неизвестно")`,
        result: nmcRubles,
      },
      showcaseCell,
      {
        formula: `IF(AND(ISNUMBER(C${r}),ISNUMBER(D${r})),C${r}-D${r},"")`,
        result: reserveRubles,
      },
      {
        formula: `IF(AND(ISNUMBER(E${r}),C${r}>0),E${r}/C${r},"")`,
        result: reservePct,
      },
      null,
      {
        formula: `IF(AND(ISNUMBER(D${r}),ISNUMBER(G${r})),D${r}*G${r},"")`,
        result: "",
      },
      {
        formula: `IF(AND(ISNUMBER(H${r}),D${r}>0),H${r}/D${r},"")`,
        result: "",
      },
    ]);
  }
  for (const change of input.changes)
    changes.addRow([change.procurementId, change.description]);
  for (const coverage of input.coverage) {
    const number = sources.addRow([
      coverage.sourceId,
      coverage.url,
      dateCell(coverage.checkedAt),
      { complete: "Полное", partial: "Частичное", failed: "Ошибка" }[
        coverage.status
      ],
      coverage.discovered,
      coverage.read,
      coverage.detail,
      coverage.provenance,
    ]).number;
    link(sources, number, 2, coverage.url);
  }
  styleMoney(main, [4]);
  styleDate(main, [3, 14, 23, 24]);
  definitions.forEach((definition, index) => {
    if (definition.type === "date") styleDate(main, [28 + index]);
  });
  styleMoney(positions, [11, 13, 15, 16]);
  stylePercent(positions, [14, 17]);
  styleMoney(margin, [3, 4, 5, 8]);
  stylePercent(margin, [6, 7, 9]);
  styleDate(evidence, [9]);
  styleDate(sources, [3]);
  [22, 48, 23, 18, 26, 36].forEach((width, index) => {
    main.getColumn(index + 1).width = width;
  });
  positions.getColumn(3).width = 44;
  margin.getColumn(2).width = 48;
  evidence.getColumn(6).width = 66;
  changes.getColumn(2).width = 80;
  sources.getColumn(7).width = 66;
  schema.getColumn(2).width = 40;
  const modes = [
    ...new Set([
      ...input.rows.map((row) => row.procurement.provenance),
      ...input.coverage.map((source) => source.provenance),
    ]),
  ];
  const provenance =
    modes.length === 0
      ? "Нет данных об источниках."
      : modes.includes("mock")
        ? "Есть демонстрационные данные (mock)."
        : modes.includes("replay")
          ? "Есть данные из снимков (replay)."
          : "Данные публичных источников (live).";
  const context = `Срез ${new Date(input.createdAt).toLocaleDateString("ru-RU", { timeZone: "UTC" })}. ${provenance} Даты и время: UTC.`;
  main.getCell("A3").value =
    `Всего: ${input.rows.length}. Подходит: ${input.rows.filter((row) => row.eligibility.kind === "eligible").length}. Нужно уточнить: ${input.rows.filter((row) => row.eligibility.kind === "needs-review").length}. Не подходит: ${input.rows.filter((row) => row.eligibility.kind === "rejected").length}.`;
  positions.getCell("A3").value =
    "Состав лотов и подобранные SKU. Количество в КП учитывает размер упаковки.";
  margin.getCell("A3").value =
    "Оценка по публичным ценам витрины store.softline.ru; введите скидку вендора в столбец «Скидка вендора, % (ввод)» для расчёта маржи.";
  evidence.getCell("A3").value =
    "Цитаты и ссылки для проверки признаков и требований.";
  changes.getCell("A3").value = input.changes.length
    ? "Изменения относительно предыдущего среза."
    : "Сравнение с предыдущим срезом не предоставлено.";
  sources.getCell("A3").value =
    "Покрытие относится к собранным страницам, а не ко всей площадке.";
  schema.getCell("A3").value =
    "Неизвестно — значение не установлено. Неприменимо — признак не относится к позиции.";
  for (const worksheet of workbook.worksheets) finishSheet(worksheet, context);
  statusFormat(main, 1, [
    { label: "Подходит", ink: "FF21583E", fill: "FFE8F3EC" },
    { label: "Нужно уточнить", ink: "FF78520A", fill: "FFFFF1D7" },
    { label: "Не подходит", ink: "FF526174", fill: "FFE8ECF1" },
  ]);
  statusFormat(main, 5, [
    { label: "Комплект подобран", ink: "FF21583E", fill: "FFE8F3EC" },
    { label: "Проверить комплект", ink: "FF78520A", fill: "FFFFF1D7" },
  ]);
  statusFormat(sources, 4, [
    { label: "Частичное", ink: "FF78520A", fill: "FFFFF1D7" },
    { label: "Ошибка", ink: "FF9C2634", fill: "FFFCE8EB" },
  ]);
  const tableNames = [
    "Procurements",
    "Items",
    "MarginEconomics",
    "Evidence",
    "Changes",
    "Sources",
    "FeatureSchema",
  ];
  workbook.worksheets.forEach((worksheet, index) =>
    nativeTable(worksheet, tableNames[index]),
  );
  if (input.rows.length > 0) {
    const missing = input.rows.filter(
      (row) => row.procurement.amountKopecks === null,
    ).length;
    main.getCell("A3").value = {
      formula:
        '"Показано: "&SUBTOTAL(103,Procurements[ID закупки])&" из "&COUNTA(Procurements[ID закупки])&". Без НМЦ: "&(SUBTOTAL(103,Procurements[ID закупки])-SUBTOTAL(102,Procurements[НМЦ, ₽]))&". Итог учитывает только известные НМЦ."',
      result: `Показано: ${input.rows.length} из ${input.rows.length}. Без НМЦ: ${missing}. Итог учитывает только известные НМЦ.`,
    };
    const cutoff = new Date(input.createdAt).getTime() / 86400000 + 25569;
    main.addConditionalFormatting({
      ref: `C6:C${HEADER_ROW + input.rows.length}`,
      rules: [
        {
          type: "expression",
          priority: 10,
          formulae: [
            `AND(ISNUMBER(C6),C6>=${cutoff},C6<=${cutoff + 2},$S6<>"Приём закрыт")`,
          ],
          style: {
            font: { bold: true, color: { argb: "FF78520A" } },
            fill: {
              type: "pattern",
              pattern: "solid",
              fgColor: { argb: "FFFFF1D7" },
            },
          },
        },
      ],
    });
  }
  main.properties.outlineLevelCol = 2;
  main.properties.outlineProperties = {
    summaryRight: false,
    summaryBelow: true,
  };
  for (let column = 11; column <= 18; column++) {
    main.getColumn(column).outlineLevel = 1;
    main.getColumn(column).hidden = true;
  }
  for (let column = 21; column <= main.columnCount; column++)
    main.getColumn(column).outlineLevel = 1;
  for (let column = 21; column <= 27; column++) {
    main.getColumn(column).outlineLevel = 2;
    main.getColumn(column).hidden = true;
  }
  workbook.calcProperties.fullCalcOnLoad = true;
  if (assessments.length) appendOpportunityReview(workbook, assessments);
  const bytes = await workbook.xlsx.writeBuffer();
  return new Uint8Array(bytes);
}
