import { z } from "zod";

export const provenanceSchema = z.enum(["live", "replay", "mock"]);
export const evidenceSchema = z.object({
  sourceUrl: z.string(),
  quote: z.string(),
  observedAt: z.string(),
  documentId: z.string(),
});
export const featureSchema = z.object({
  id: z.string(),
  label: z.string(),
  type: z.enum(["text", "number", "boolean", "date"]),
  unit: z.string().nullable(),
});
export const featureValueSchema = z.discriminatedUnion("status", [
  z.object({
    featureId: z.string(),
    status: z.literal("known"),
    value: z.union([z.string(), z.number(), z.boolean()]),
    evidence: z.array(evidenceSchema),
  }),
  z.object({
    featureId: z.string(),
    status: z.enum(["unknown", "not-applicable"]),
    value: z.null(),
    evidence: z.array(evidenceSchema),
  }),
]);
export const requirementSchema = z.object({
  id: z.string(),
  featureId: z.string(),
  itemId: z.string(),
  importance: z.enum(["mandatory", "desirable", "optional", "unknown"]),
  operator: z.enum(["eq", "gte", "lte", "contains"]),
  value: z.union([z.string(), z.number(), z.boolean()]),
  evidence: z.array(evidenceSchema),
});
export const itemSchema = z.object({
  id: z.string(),
  name: z.string(),
  quantity: z.number().positive().nullable(),
  unit: z.string().nullable(),
  requirements: z.array(requirementSchema),
});
export const procurementSchema = z.object({
  id: z.string(),
  externalId: z.string(),
  sourceId: z.string(),
  url: z.string(),
  title: z.string(),
  customer: z.string().nullable(),
  observedAt: z.string(),
  publishedAt: z.string().nullable(),
  deadline: z.string().nullable(),
  provenance: provenanceSchema,
  documentId: z.string(),
  status: z.enum(["open", "closed", "unknown"]),
  amountKopecks: z.number().int().nonnegative().nullable(),
  currency: z.string().nullable(),
  isSoftware: z.boolean().nullable(),
  simplified: z.boolean().nullable(),
  mspOnly: z.boolean().nullable(),
  hasSpecification: z.boolean().nullable(),
  attachments: z.array(z.object({ id: z.string(), name: z.string(), url: z.string().nullable() })).default([]),
  payment: z.string().nullable(),
  contract: z.string().nullable(),
  delivery: z.string().nullable(),
  quoteValidUntil: z.string().nullable(),
  features: z.array(featureValueSchema),
  items: z.array(itemSchema),
});
export const documentSchema = z.object({
  id: z.string(),
  url: z.string(),
  text: z.string(),
  observedAt: z.string(),
  contentHash: z.string(),
  provenance: provenanceSchema,
  attachments: z.array(
    z.object({
      url: z.string(),
      name: z.string(),
      text: z.string().nullable(),
    }),
  ),
});
export const productSchema = z.object({
  id: z.string(),
  sku: z.string(),
  name: z.string(),
  url: z.string(),
  category: z.string(),
  licenseKind: z.string(),
  unit: z.string(),
  packSize: z.number().positive(),
  priceKopecks: z.number().int().nonnegative().nullable(),
  vatRate: z.number().min(0).max(100).nullable(),
  observedAt: z.string(),
  provenance: provenanceSchema,
  features: z.array(featureValueSchema),
});
export const coverageSchema = z.object({
  sourceId: z.string(),
  url: z.string(),
  checkedAt: z.string(),
  status: z.enum(["complete", "partial", "failed"]),
  discovered: z.number().int().nonnegative(),
  read: z.number().int().nonnegative(),
  detail: z.string(),
  provenance: provenanceSchema,
});
export type Procurement = z.infer<typeof procurementSchema>;
export type SourceDocument = z.infer<typeof documentSchema>;
export type Product = z.infer<typeof productSchema>;
export type FeatureDefinition = z.infer<typeof featureSchema>;
export type FeatureValue = z.infer<typeof featureValueSchema>;
export type Requirement = z.infer<typeof requirementSchema>;
export type Coverage = z.infer<typeof coverageSchema>;
export type Evidence = z.infer<typeof evidenceSchema>;
export type Eligibility = {
  kind: "eligible" | "rejected" | "needs-review";
  reasons: string[];
};
export type OfferLine = {
  itemId: string;
  product: Product;
  packs: number;
  quantity: number;
  totalKopecks: number | null;
  reasons: string[];
};
export type Offer = {
  procurementId: string;
  status: "ready" | "needs-review" | "unmatched";
  lines: OfferLine[];
  totalKopecks: number | null;
  reasons: string[];
};
export type ReportRow = {
  procurement: Procurement;
  eligibility: Eligibility;
  offer: Offer | null;
};
export type ReportInput = {
  id: string;
  createdAt: string;
  schema: FeatureDefinition[];
  rows: ReportRow[];
  coverage: Coverage[];
  changes: { procurementId: string; description: string }[];
};
export type Artifact = {
  id: string;
  filename: string;
  path: string;
  sha256: string;
  mediaType: string;
};
export function qualify(p: Procurement, now: Date): Eligibility {
  const failures: string[] = [];
  const unknowns: string[] = [];
  for (const [label, value, wanted] of [
    ["Программное обеспечение", p.isSoftware, true],
    ["Упрощённая подача КП", p.simplified, true],
    ["Только МСП", p.mspOnly, false],
  ] as const) {
    if (value === null) unknowns.push(`${label}: неизвестно`);
    else if (value !== wanted) failures.push(`${label}: критерий не выполнен`);
  }
  if (p.status === "closed") failures.push("Приём закрыт");
  else if (p.status === "unknown") unknowns.push("Статус приёма неизвестен");
  if (p.amountKopecks === null || p.currency === null)
    unknowns.push("НМЦ или валюта неизвестны");
  else if (p.currency !== "RUB" || p.amountKopecks > 100_000_000)
    failures.push("НМЦ не соответствует пределу 1 млн RUB");
  if (p.deadline === null || !Number.isFinite(Date.parse(p.deadline)))
    unknowns.push("Срок подачи неизвестен");
  else if (Date.parse(p.deadline) <= now.getTime())
    failures.push("Срок подачи истёк");
  return failures.length
    ? { kind: "rejected", reasons: failures }
    : unknowns.length
      ? { kind: "needs-review", reasons: unknowns }
      : {
          kind: "eligible",
          reasons: ["Обязательные критерии закупки подтверждены"],
        };
}

export * from "./opportunity.js";
