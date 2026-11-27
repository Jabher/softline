import { readFile } from "node:fs/promises";
import { z } from "zod";
import {
  procurementSchema,
  productSchema,
  featureSchema,
  coverageSchema,
} from "@forge/domain";

export const datasetSchema = z.object({
  schema: z.array(featureSchema),
  procurements: z.array(procurementSchema),
  products: z.array(productSchema),
  coverage: z.array(coverageSchema),
});
export type Dataset = z.infer<typeof datasetSchema>;
export async function loadDataset(path: string): Promise<Dataset> {
  return datasetSchema.parse(JSON.parse(await readFile(path, "utf8")));
}

/** An explicitly synthetic corpus; relative deadlines keep the demo useful after the hackathon. */
export function demoDataset(now: Date): Dataset {
  const observedAt = now.toISOString();
  const deadline = new Date(now.getTime() + 2 * 86400000).toISOString();
  const evidence = {
    sourceUrl: "https://example.invalid/mock/procurement",
    quote: "100 устройств, новая лицензия, срок 12 месяцев",
    observedAt,
    documentId: "mock-doc-1",
  };
  const schema = [
    { id: "license_kind", label: "Тип лицензии", type: "text", unit: null },
    {
      id: "term_months",
      label: "Срок лицензии",
      type: "number",
      unit: "месяцев",
    },
  ];
  const known = (featureId: string, value: string | number | boolean) => ({
    featureId,
    status: "known",
    value,
    evidence: [evidence],
  });
  const requirements = [
    {
      id: "r1",
      featureId: "license_kind",
      itemId: "i1",
      importance: "mandatory",
      operator: "eq",
      value: "new",
      evidence: [evidence],
    },
    {
      id: "r2",
      featureId: "term_months",
      itemId: "i1",
      importance: "mandatory",
      operator: "gte",
      value: 12,
      evidence: [evidence],
    },
  ];
  const base = {
    externalId: "MOCK-001",
    sourceId: "mock-market",
    url: "https://example.invalid/mock/procurement",
    title: "Демонстрация: защита 100 рабочих мест",
    customer: "Демонстрационный заказчик",
    observedAt,
    publishedAt: observedAt,
    deadline,
    provenance: "mock",
    documentId: "mock-doc-1",
    status: "open",
    amountKopecks: 48_000_000,
    currency: "RUB",
    isSoftware: true,
    simplified: true,
    mspOnly: false,
    hasSpecification: true,
    payment: "Постоплата 30 дней",
    contract: "По шаблону заказчика",
    delivery: "Электронная поставка в течение 3 дней",
    quoteValidUntil: new Date(now.getTime() + 7 * 86400000).toISOString(),
    features: [
      known("license_kind", "new"),
      known("term_months", 12),
      known("extraction.complete", true),
    ],
    items: [
      {
        id: "i1",
        name: "Демонстрационный продукт Endpoint",
        quantity: 100,
        unit: "device",
        requirements,
      },
    ],
  };
  const productBase = {
    name: "Демонстрационный продукт Endpoint",
    url: "https://example.invalid/mock/product",
    category: "endpoint",
    unit: "device",
    packSize: 50,
    vatRate: 22,
    taxTreatment: "vat",
    taxBasis: "included",
    observedAt,
    provenance: "mock",
  };
  return datasetSchema.parse({
    schema,
    procurements: [
      { ...base, id: "mock-p1" },
      {
        ...base,
        id: "mock-p2",
        externalId: "MOCK-002",
        title: "Демонстрация: закупка только МСП",
        mspOnly: true,
      },
      {
        ...base,
        id: "mock-p3",
        externalId: "MOCK-003",
        title: "Демонстрация: неизвестен способ подачи",
        simplified: null,
      },
    ],
    products: [
      {
        ...productBase,
        id: "sku-new",
        sku: "DEMO-NEW-50",
        licenseKind: "new",
        priceKopecks: 12_000_000,
        features: [known("license_kind", "new"), known("term_months", 12)],
      },
      {
        ...productBase,
        id: "sku-renew",
        sku: "DEMO-RENEW-50",
        licenseKind: "renewal",
        priceKopecks: 8_000_000,
        features: [known("license_kind", "renewal"), known("term_months", 12)],
      },
    ],
    coverage: [
      {
        sourceId: "mock-market",
        url: "https://example.invalid/mock",
        checkedAt: observedAt,
        status: "complete",
        discovered: 3,
        read: 3,
        detail:
          "Синтетический пример, не результаты мониторинга реальной площадки",
        provenance: "mock",
      },
    ],
  });
}
