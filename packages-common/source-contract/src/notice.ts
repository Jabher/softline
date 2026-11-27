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
  buyer?: string;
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
/** Assemble only explicit adapter facts; absent commercial fields stay unknown. */
export function publicNotices(
  raw: unknown,
  sourceId: string,
  version: string,
  section: string,
  facts: NoticeFacts[],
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
  return observationSchema.parse({
    schemaVersion: 1,
    observationId,
    observedVia: { platform: sourceId, section, tenant: null },
    sourceUrl: input.url,
    observedAt: input.observedAt,
    transport: "http-html",
    provenance: input.provenance,
    parserVersion: version,
    rawArtifact: {
      uri: input.artifactUri,
      sha256: hash,
      mediaType: "text/html",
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
            locator: { kind: "html-selector" as const, value: f.locator },
            quote,
          },
        ] satisfies EvidenceRef[],
      });
      const text = (s: string | null | undefined) =>
        s ? known(s, s) : unknown();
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
            entries: f.buyer
              ? [
                  {
                    role: "buyer",
                    name: text(f.buyer),
                    legalName: unknown(),
                    identifiers: [],
                    address: unknown(),
                  },
                ]
              : [],
          },
          procedure: {
            method: unknown(),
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
                        kind: "html-selector",
                        value: f.purposeEvidence?.locator ?? f.locator,
                      },
                      quote: f.purposeEvidence?.quote ?? f.title,
                    },
                  ],
                }
              : unknown(),
          },
          stage: unknown(),
          rawStatus: unknown(),
          dates: {
            publishedAt: time(f.publishedAt),
            submissionEndsAt: time(f.deadline),
            sourceModifiedAt: unknown(),
            submissionStartsAt: unknown(),
            evaluationAt: unknown(),
            awardAt: unknown(),
            roundId: unknown(),
          },
          prices: unread(),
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
            payment: unknown(),
            delivery: unknown(),
            contract: unknown(),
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
