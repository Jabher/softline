import { z } from 'zod';

export const sourceIdSchema = z.string().regex(/^[a-z][a-z0-9-]*$/);
export const evidenceRefSchema = z.strictObject({
  observationId: z.string().min(1), artifactSha256: z.string().regex(/^[a-f0-9]{64}$/),
  locator: z.strictObject({ kind: z.enum(['json-pointer', 'html-selector', 'pdf-page', 'text-span']), value: z.string() }),
  quote: z.string().optional(),
});
export function fieldSchema<T extends z.ZodType>(value: T) {
  return z.discriminatedUnion('state', [
    z.strictObject({ state: z.literal('known'), value, evidence: z.array(evidenceRefSchema).min(1) }),
    z.strictObject({ state: z.literal('unknown'), reason: z.enum(['not-published', 'not-read', 'access-denied', 'parse-error', 'ambiguous']), evidence: z.array(evidenceRefSchema) }),
    z.strictObject({ state: z.literal('not-applicable'), evidence: z.array(evidenceRefSchema).min(1) }),
    z.strictObject({ state: z.literal('conflict'), candidates: z.array(z.strictObject({ value, evidence: z.array(evidenceRefSchema).min(1) })).min(2) }),
  ]);
}
const text = fieldSchema(z.string());
const boolean = fieldSchema(z.boolean());
export const decimalSchema = z.string().regex(/^(0|[1-9]\d*)(\.\d+)?$/);
export const completenessSchema = z.enum(['complete', 'partial', 'not-read']);
export function collectionSchema<T extends z.ZodType>(item: T) {
  return z.strictObject({ completeness: completenessSchema, entries: z.array(item) }).refine(
    value => value.completeness !== 'not-read' || value.entries.length === 0,
    'An unread collection cannot contain entries',
  );
}
export const sourceTimeSchema = z.strictObject({
  raw: z.string(), precision: z.enum(['date', 'minute', 'second']), localValue: z.string(),
  timeZone: text, instantUtc: z.iso.datetime().nullable(),
}).refine(value => value.instantUtc === null || value.timeZone.state === 'known', 'UTC conversion requires a known timezone');
const time = fieldSchema(sourceTimeSchema);
export const priceSchema = z.strictObject({
  kind: z.enum(['ceiling', 'expected', 'initial', 'unit', 'line-total', 'awarded', 'catalog', 'unknown']),
  scope: z.strictObject({ kind: z.enum(['procedure', 'lot', 'item']), id: z.string().min(1) }),
  amount: fieldSchema(decimalSchema), currency: fieldSchema(z.string().regex(/^[A-Z]{3}$/)),
  tax: fieldSchema(z.strictObject({ basis: z.enum(['included', 'excluded', 'exempt']), ratePercent: decimalSchema.nullable() })),
  quantityBasis: fieldSchema(z.enum(['fixed-volume', 'per-unit', 'maximum-volume'])),
});
export const identitySchema = z.strictObject({
  sourceRecordKey: z.string().min(1), originPlatform: fieldSchema(sourceIdSchema), canonicalUrl: fieldSchema(z.url()),
  identifiers: z.array(z.strictObject({ namespace: z.string().min(1), value: z.string().min(1), scope: z.enum(['procedure', 'lot', 'item']) })).min(1),
  relatedRecords: z.array(z.strictObject({ relation: z.enum(['duplicate-candidate', 'revision-of', 'reissue-of']), key: z.string().min(1) })),
});
export const attributeSchema = z.strictObject({ namespace: z.string().min(1), name: z.string().min(1), value: fieldSchema(z.json()) });
export const partySchema = z.strictObject({
  role: z.enum(['buyer', 'organizer', 'publisher', 'recipient', 'seller']), name: text, legalName: text,
  identifiers: z.array(z.strictObject({ namespace: z.string().min(1), value: text })), address: text,
});
export const itemSchema = z.strictObject({
  id: z.string().min(1), title: text, description: text, quantity: fieldSchema(decimalSchema),
  unit: fieldSchema(z.strictObject({ raw: z.string(), code: z.string().nullable(), system: z.string().nullable() })),
  classifications: collectionSchema(z.strictObject({ system: z.string(), code: text })),
  prices: collectionSchema(priceSchema), attributes: z.array(attributeSchema),
});
export const attachmentSchema = z.strictObject({
  id: z.string().min(1), url: fieldSchema(z.url()), name: text,
  role: fieldSchema(z.enum(['specification', 'contract-template', 'notice', 'protocol', 'other'])),
  scope: z.strictObject({ kind: z.enum(['procedure', 'lot', 'item', 'order']), id: z.string().min(1) }),
  readState: z.enum(['not-read', 'read', 'access-denied', 'failed']),
  artifactSha256: z.string().regex(/^[a-f0-9]{64}$/).nullable(),
});
const stage = fieldSchema(z.enum(['draft', 'accepting', 'evaluating', 'contracting', 'completed', 'cancelled', 'failed', 'archived', 'unknown']));
const terms = z.strictObject({ payment: text, delivery: text, contract: text, quoteValidity: text });
export const procurementNoticeSchema = z.strictObject({
  title: text, description: text, visibility: fieldSchema(z.enum(['public', 'invited', 'account-scoped'])),
  direction: fieldSchema(z.enum(['buy', 'sell'])), parties: collectionSchema(partySchema),
  procedure: z.strictObject({ method: text, legalRegime: text, purpose: fieldSchema(z.enum(['purchase', 'price-research', 'prequalification', 'registry'])) }),
  stage, rawStatus: text,
  dates: z.strictObject({ publishedAt: time, sourceModifiedAt: time, submissionStartsAt: time, submissionEndsAt: time, evaluationAt: time, awardAt: time, roundId: text }),
  prices: collectionSchema(priceSchema),
  lots: collectionSchema(z.strictObject({ id: z.string().min(1), title: text, parties: collectionSchema(partySchema), stage, submissionEndsAt: time, prices: collectionSchema(priceSchema), terms, items: collectionSchema(itemSchema) })),
  unassignedItems: collectionSchema(itemSchema), terms,
  submission: z.strictObject({ channel: text, url: fieldSchema(z.url()), electronicSignature: boolean, partialAllowed: boolean, alternativesAllowed: boolean, requiredDocuments: collectionSchema(text) }),
  restrictions: z.array(attributeSchema), attachments: collectionSchema(attachmentSchema), sourceAttributes: z.array(attributeSchema),
});
export const catalogProductSchema = z.strictObject({
  title: text, description: text, vendor: text,
  priceRange: fieldSchema(z.strictObject({ low: decimalSchema, high: decimalSchema, currency: z.string().regex(/^[A-Z]{3}$/), offerCount: z.number().int().nonnegative().nullable() })),
  variants: collectionSchema(itemSchema), attributes: z.array(attributeSchema),
});
export const normalizedRecordSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('catalog-product'), identity: identitySchema, data: catalogProductSchema }),
  z.strictObject({ kind: z.literal('procurement'), identity: identitySchema, data: procurementNoticeSchema }),
  z.strictObject({ kind: z.literal('catalog-offer'), identity: identitySchema, data: z.strictObject({ item: itemSchema, seller: partySchema, availability: text, validUntil: time, delivery: text }) }),
  z.strictObject({ kind: z.literal('order'), identity: identitySchema, data: z.strictObject({ parties: collectionSchema(partySchema), items: collectionSchema(itemSchema), prices: collectionSchema(priceSchema), createdAt: time, deliveryAt: time, fulfillmentStatus: text, relatedProcurementKeys: z.array(z.string()) }) }),
  z.strictObject({ kind: z.literal('unclassified'), identity: identitySchema, description: text }),
]);
export const observationSchema = z.strictObject({
  schemaVersion: z.literal(1), observationId: z.string().min(1),
  observedVia: z.strictObject({ platform: sourceIdSchema, section: z.string().nullable(), tenant: z.string().nullable() }),
  sourceUrl: z.url(), observedAt: z.iso.datetime(), transport: z.enum(['http-html', 'browser-dom', 'api-json', 'file']),
  provenance: z.enum(['live', 'replay', 'mock']), parserVersion: z.string().min(1),
  rawArtifact: z.strictObject({ uri: z.string().min(1), sha256: z.string().regex(/^[a-f0-9]{64}$/), mediaType: z.string().min(1) }),
  completeness: z.strictObject({ listing: completenessSchema, detail: completenessSchema, items: completenessSchema, attachments: completenessSchema }),
  records: z.array(normalizedRecordSchema), issues: z.array(z.strictObject({ code: z.string(), path: z.string().nullable(), message: z.string() })),
});
export type Observation = z.infer<typeof observationSchema>;
export type NormalizedRecord = z.infer<typeof normalizedRecordSchema>;
export type ProcurementNotice = z.infer<typeof procurementNoticeSchema>;
export type Price = z.infer<typeof priceSchema>;
export type EvidenceRef = z.infer<typeof evidenceRefSchema>;
export type SourceTime = z.infer<typeof sourceTimeSchema>;
export type SourceIdentity = z.infer<typeof identitySchema>;
export type SourceParty = z.infer<typeof partySchema>;
export type SourceItem = z.infer<typeof itemSchema>;
export type SourceAttachment = z.infer<typeof attachmentSchema>;
export type SourceAttribute = z.infer<typeof attributeSchema>;
