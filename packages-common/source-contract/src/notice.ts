import { createHash } from "node:crypto";
import { z } from "zod";
import { observationSchema, type EvidenceRef } from "./schema.js";
export const publicHtmlSchema = z.object({
  url: z.url(),
  html: z.string().min(1),
  observedAt: z.iso.datetime(),
  provenance: z.enum(["live", "replay", "mock"]),
  artifactUri: z.string(),
});
export type NoticeFacts = {
  id: string;
  url: string;
  title: string;
  description: string;
  locator: string;
  buyer?: string | null;
  organizer?: string | null;
  method?: string | null;
  stage?:
    | "draft"
    | "accepting"
    | "evaluating"
    | "contracting"
    | "completed"
    | "cancelled"
    | "failed"
    | "archived"
    | "unknown";
  rawStatus?: string | null;
  amount?: string | null;
  currency?: string | null;
  priceKind?: "ceiling" | "initial" | "expected";
  priceQuote?: string;
  payment?: string | null;
  delivery?: string | null;
  contract?: string | null;
  publishedAt?: string | null;
  deadline?: string | null;
  purpose?: "price-research" | "prequalification";
  purposeEvidence?: { quote: string; locator: string };
  items?: {
    id: string;
    name: string;
    description?: string | null;
    quantity?: number | null;
    unit?: string | null;
  }[];
  attachments?: { id: string; name: string; url: string | null }[];
};
export type NoticeArtifactMeta = {
  transport?: "http-html" | "api-json";
  mediaType?: string;
};
/** Assemble only explicit adapter facts; absent commercial fields stay unknown. */
export function publicNotices(
  raw: unknown,
  sourceId: string,
  version: string,
  section: string,
  facts: NoticeFacts[],
  meta: NoticeArtifactMeta = {},
) {
  const input = publicHtmlSchema.parse(raw);
  const hash = createHash("sha256").update(input.html).digest("hex");
  const observationId = createHash("sha256")
    .update([sourceId, input.url, hash, input.observedAt, version].join("\n"))
    .digest("hex");
  const unknown = () => ({
    state: "unknown" as const,
    reason: "not-read" as const,
    evidence: [],
  });
  const unread = () => ({ completeness: "not-read" as const, entries: [] });
  const transport = meta.transport ?? "http-html";
  const locatorKind =
    transport === "api-json"
      ? ("json-pointer" as const)
      : ("html-selector" as const);
  const mediaType =
    meta.mediaType ??
    (transport === "api-json" ? "application/json" : "text/html");
  return observationSchema.parse({
    schemaVersion: 1,
    observationId,
    observedVia: { platform: sourceId, section, tenant: null },
    sourceUrl: input.url,
    observedAt: input.observedAt,
    transport,
    provenance: input.provenance,
    parserVersion: version,
    rawArtifact: {
      uri: input.artifactUri,
      sha256: hash,
      mediaType,
    },
    completeness: {
      listing: "partial",
      detail: "partial",
      items: "partial",
      attachments: "partial",
    },
    issues: [
      {
        code: "partial-public-source",
        path: null,
        message:
          "Only observed public fields; missing values and access-restricted sections remain unknown",
      },
    ],
    records: facts.map((f) => {
      const key = `${sourceId}:${section}:${f.id}`;
      const known = <T>(value: T, quote: string) => ({
        state: "known" as const,
        value,
        evidence: [
          {
            observationId,
            artifactSha256: hash,
            locator: { kind: locatorKind, value: f.locator },
            quote,
          },
        ] satisfies EvidenceRef[],
      });
      const text = (s: string | null | undefined) =>
        s && s.trim() ? known(s.trim(), s.trim()) : unknown();
      const time = (s: string | null | undefined) =>
        s && /(?:Z|[+-]\d\d:\d\d)$/.test(s) && Number.isFinite(Date.parse(s))
          ? known(
              {
                raw: s,
                precision: "second",
                localValue: s,
                timeZone: known("UTC offset in source", s),
                instantUtc: new Date(s).toISOString(),
              },
              s,
            )
          : unknown();
      const parties: {
        role: "buyer" | "organizer";
        name: ReturnType<typeof text>;
        legalName: ReturnType<typeof unknown>;
        identifiers: [];
        address: ReturnType<typeof unknown>;
      }[] = [];
      if (f.buyer && f.buyer.trim()) {
        parties.push({
          role: "buyer",
          name: text(f.buyer),
          legalName: unknown(),
          identifiers: [],
          address: unknown(),
        });
      }
      if (f.organizer && f.organizer.trim()) {
        parties.push({
          role: "organizer",
          name: text(f.organizer),
          legalName: unknown(),
          identifiers: [],
          address: unknown(),
        });
      }
      const cleanAmount = f.amount?.trim() ?? null;
      const cleanCurrency = f.currency?.trim().toUpperCase() ?? null;
      const hasValidPrice =
        Boolean(cleanAmount && /^(0|[1-9]\d*)(\.\d+)?$/.test(cleanAmount)) &&
        Boolean(cleanCurrency && /^[A-Z]{3}$/.test(cleanCurrency));
      return {
        kind: "procurement",
        identity: {
          sourceRecordKey: key,
          originPlatform: known(sourceId, input.url),
          canonicalUrl: known(f.url, f.url),
          identifiers: [
            {
              namespace: `${sourceId}:procedure`,
              value: f.id,
              scope: "procedure",
            },
          ],
          relatedRecords: [],
        },
        data: {
          title: text(f.title),
          description: text(f.description),
          visibility: known("public", input.url),
          direction: unknown(),
          parties: {
            completeness: "partial",
            entries: parties,
          },
          procedure: {
            method: text(f.method),
            legalRegime: unknown(),
            purpose: f.purpose
              ? {
                  state: "known",
                  value: f.purpose,
                  evidence: [
                    {
                      observationId,
                      artifactSha256: hash,
                      locator: {
                        kind: locatorKind,
                        value: f.purposeEvidence?.locator ?? f.locator,
                      },
                      quote: f.purposeEvidence?.quote ?? f.title,
                    },
                  ],
                }
              : unknown(),
          },
          stage: f.stage
            ? known(f.stage, (f.rawStatus ?? f.stage).trim() || f.stage)
            : unknown(),
          rawStatus: text(f.rawStatus),
          dates: {
            publishedAt: time(f.publishedAt),
            submissionEndsAt: time(f.deadline),
            sourceModifiedAt: unknown(),
            submissionStartsAt: unknown(),
            evaluationAt: unknown(),
            awardAt: unknown(),
            roundId: unknown(),
          },
          prices: hasValidPrice
            ? {
                completeness: "partial" as const,
                entries: [
                  {
                    kind: f.priceKind ?? ("initial" as const),
                    scope: { kind: "procedure" as const, id: key },
                    amount: known(
                      cleanAmount!,
                      (f.priceQuote ?? cleanAmount!).trim(),
                    ),
                    currency: known(cleanCurrency!, cleanCurrency!),
                    tax: unknown(),
                    quantityBasis: unknown(),
                  },
                ],
              }
            : unread(),
          lots: unread(),
          unassignedItems: {
            completeness: "partial",
            entries: (f.items ?? []).map((item) => ({
              id: item.id,
              title: text(item.name),
              description: text(item.description),
              quantity:
                item.quantity != null && item.quantity >= 0
                  ? known(String(item.quantity), String(item.quantity))
                  : unknown(),
              unit: item.unit
                ? known({ raw: item.unit, code: null, system: null }, item.unit)
                : unknown(),
              classifications: unread(),
              prices: unread(),
              attributes: [],
            })),
          },
          terms: {
            payment: text(f.payment),
            delivery: text(f.delivery),
            contract: text(f.contract),
            quoteValidity: unknown(),
          },
          submission: {
            channel: unknown(),
            url: unknown(),
            electronicSignature: unknown(),
            partialAllowed: unknown(),
            alternativesAllowed: unknown(),
            requiredDocuments: unread(),
          },
          restrictions: [],
          attachments: {
            completeness: "partial",
            entries: (f.attachments ?? []).map((a) => ({
              id: a.id,
              url: text(a.url),
              name: text(a.name),
              role: unknown(),
              scope: { kind: "procedure", id: key },
              readState: "not-read",
              artifactSha256: null,
            })),
          },
          sourceAttributes: [],
        },
      };
    }),
  });
}
