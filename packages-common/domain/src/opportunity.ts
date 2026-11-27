import { z } from 'zod';

const valueSchema = z.union([z.string(), z.number().finite(), z.boolean()]);
const evidenceSchema = z.object({ documentId: z.string().min(1), quote: z.string().min(1) });
const unknownReasonSchema = z.enum(['missing-evidence', 'unread-document', 'low-confidence', 'conflicting-evidence', 'new-condition', 'stale-evidence']);
export const conditionSchema = z.object({
  id: z.string().min(1), fact: z.string().min(1), label: z.string().min(1),
  operator: z.enum(['eq', 'gte', 'lte', 'contains']), expected: valueSchema,
  nextAction: z.string().min(1), impact: z.string().min(1),
});
type Condition = z.infer<typeof conditionSchema>;
export type Rule = { kind: 'condition'; condition: Condition } | { kind: 'all' | 'any'; rules: Rule[] } | { kind: 'not'; rule: Rule };
export const ruleSchema: z.ZodType<Rule> = z.lazy(() => z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('condition'), condition: conditionSchema }),
  z.object({ kind: z.enum(['all', 'any']), rules: z.array(ruleSchema).min(1).max(100) }),
  z.object({ kind: z.literal('not'), rule: ruleSchema }),
]));
const factSchema = z.discriminatedUnion('status', [
  z.object({ key: z.string(), status: z.literal('known'), value: valueSchema, confidence: z.number().min(0).max(1), evidence: z.array(evidenceSchema).min(1) }),
  z.object({ key: z.string(), status: z.literal('unknown'), reason: unknownReasonSchema, evidence: z.array(evidenceSchema) }),
]);
export const opportunityInputSchema = z.object({
  opportunityId: z.string().min(1), offerId: z.string().min(1), revision: z.string().min(1),
  asOf: z.iso.date(), policyStatus: z.enum(['reviewed', 'candidate']), minConfidence: z.number().min(0).max(1),
  documents: z.array(z.object({ id: z.string().min(1), text: z.string(), read: z.boolean() })),
  facts: z.array(factSchema), rule: ruleSchema,
  quantity: z.number().int().positive().safe().nullable(), packSize: z.number().int().positive().safe(),
  price: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('confirmed'), amountKopecksPerPack: z.number().int().nonnegative().safe(), validThrough: z.iso.date(), evidence: z.array(evidenceSchema).min(1) }),
    z.object({ kind: z.literal('quote-required') }),
  ]),
});
export type OpportunityInput = z.infer<typeof opportunityInputSchema>;
export const managerResolutionSchema = z.object({
  id: z.string().min(1), opportunityId: z.string().min(1), offerId: z.string().min(1), revision: z.string().min(1),
  conditionId: z.string().min(1), inputDigest: z.string().regex(/^[a-f0-9]{64}$/), actor: z.string().min(1), at: z.iso.datetime(),
  action: z.enum(['confirm', 'reject', 'accept-risk']), evidence: z.array(evidenceSchema), comment: z.string(),
}).refine(r => r.action === 'accept-risk' ? r.comment.trim().length > 0 : r.evidence.length > 0, 'Confirmation/rejection requires evidence; risk acceptance requires explanation');
export type ManagerResolution = z.infer<typeof managerResolutionSchema>;
type Evidence = z.infer<typeof evidenceSchema>;
type Check = { conditionId: string; status: 'pass' | 'fail' | 'unknown'; reason: z.infer<typeof unknownReasonSchema> | null; evidence: Evidence[]; label: string; nextAction: string; impact: string };
export type OpportunityAssessment = {
  opportunityId: string; offerId: string; revision: string; inputDigest: string;
  status: 'ready' | 'needs-review' | 'blocked'; eligibility: Check['status']; totalKopecks: number | null;
  checks: Check[]; questions: (Check & { id: string; blocks: string[] })[];
  pending: string[]; staleResolutions: string[]; resolutionConflicts: string[]; acceptedRisks: string[]; fingerprint: string;
};
