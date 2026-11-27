import { createHash } from 'node:crypto';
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

function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).sort().join(',') + ']';
  if (value !== null && typeof value === 'object') return '{' + Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>JSON.stringify(k)+':'+canonical(v)).join(',') + '}';
  return JSON.stringify(value) ?? 'null';
}

/** Binds human decisions to immutable input content even if a caller forgets to bump revision. */
export function opportunityInputDigest(raw: unknown): string {
  return createHash('sha256').update(canonical(opportunityInputSchema.parse(raw))).digest('hex');
}

/** Evaluate one offer. Facts stay immutable; manager decisions are evidence-backed overlays. */
export function assessOpportunity(raw: unknown, rawResolutions: unknown = []): OpportunityAssessment {
  const input = opportunityInputSchema.parse(raw);
  const resolutions = managerResolutionSchema.array().parse(rawResolutions);
  const inputDigest = opportunityInputDigest(input);
  const documents = new Map(input.documents.map(d => [d.id, d]));
  if (documents.size !== input.documents.length) throw new Error('Duplicate document ID');
  const validateEvidence = (evidence: Evidence[]) => {
    for (const e of evidence) {
      const doc = documents.get(e.documentId);
      if (!doc?.read || !doc.text.includes(e.quote)) throw new Error('Evidence absent from readable source');
    }
  };
  for (const fact of input.facts) validateEvidence(fact.evidence);
  if (input.price.kind === 'confirmed') validateEvidence(input.price.evidence);
  const resolutionConflicts: string[] = [], staleResolutions: string[] = [], acceptedRisks: string[] = [];
  const ids = new Set<string>();
  function evaluate(rule: Rule): { status: Check['status']; checks: Check[]; unresolved: Check[] } {
    if (rule.kind === 'not') {
      const nested = evaluate(rule.rule);
      return { ...nested, unresolved: nested.status === 'unknown' ? nested.unresolved : [], status: nested.status === 'pass' ? 'fail' : nested.status === 'fail' ? 'pass' : 'unknown' };
    }
    if (rule.kind === 'all' || rule.kind === 'any') {
      const children = rule.rules.map(evaluate);
      const statuses = children.map(c => c.status);
      const status = rule.kind === 'all'
        ? statuses.includes('fail') ? 'fail' : statuses.includes('unknown') ? 'unknown' : 'pass'
        : statuses.includes('pass') ? 'pass' : statuses.includes('unknown') ? 'unknown' : 'fail';
      return { status, checks: children.flatMap(c => c.checks), unresolved: status === 'unknown' ? children.flatMap(c => c.unresolved) : [] };
    }
    if (rule.kind !== 'condition') throw new Error('Unsupported rule');
    const c = rule.condition;
    if (ids.has(c.id)) throw new Error(`Duplicate condition ID: ${c.id}`);
    ids.add(c.id);
    const facts = input.facts.filter(f => f.key === c.fact);
    const evidence = facts.flatMap(f => f.evidence);
    let status: Check['status'] = 'unknown';
    let reason: Check['reason'] = 'missing-evidence';
    const known = facts.filter(f => f.status === 'known');
    if (new Set(known.map(f => JSON.stringify(f.value))).size > 1) reason = 'conflicting-evidence';
    else if (facts.some(f => f.status === 'unknown')) {
      const priority: Check['reason'][] = ['conflicting-evidence','unread-document','stale-evidence','new-condition','low-confidence','missing-evidence'];
      reason = priority.find(r => facts.some(f => f.status === 'unknown' && f.reason === r)) ?? 'missing-evidence';
    }
    else if (known.length) {
      if (known.some(f => f.confidence < input.minConfidence)) reason = 'low-confidence';
      else {
        const actual = known[0].value;
        const validType = c.operator === 'eq' ? typeof actual === typeof c.expected
          : c.operator === 'contains' ? typeof actual === 'string' && typeof c.expected === 'string'
          : typeof actual === 'number' && typeof c.expected === 'number';
        if (validType) {
          const pass = c.operator === 'eq' ? actual === c.expected
            : c.operator === 'contains' ? String(actual).includes(String(c.expected))
            : c.operator === 'gte' ? Number(actual) >= Number(c.expected) : Number(actual) <= Number(c.expected);
          status = pass ? 'pass' : 'fail'; reason = null;
        } else reason = 'new-condition';
      }
    }
    const decisions = resolutions.filter(r => r.conditionId === c.id && r.opportunityId === input.opportunityId && r.offerId === input.offerId);
    const current = decisions.filter(r => r.revision === input.revision && r.inputDigest === inputDigest);
    staleResolutions.push(...decisions.filter(r => r.revision !== input.revision || r.inputDigest !== inputDigest).map(r => r.id));
    for (const r of current) validateEvidence(r.evidence);
    const determinations = current.filter(r => r.action !== 'accept-risk');
    if (new Set(determinations.map(r => r.action)).size > 1 || (status === 'fail' && determinations.some(r => r.action === 'confirm')) || (status === 'pass' && determinations.some(r => r.action === 'reject'))) {
      resolutionConflicts.push(...determinations.map(r => r.id));
      if (status !== 'fail') { status = 'unknown'; reason = 'conflicting-evidence'; }
    } else if (determinations.length && reason !== 'conflicting-evidence') {
      status = determinations[0].action === 'confirm' ? 'pass' : 'fail'; reason = null;
      evidence.push(...determinations.flatMap(r => r.evidence));
    }
    acceptedRisks.push(...current.filter(r => r.action === 'accept-risk').map(r => r.id));
    const check: Check = { conditionId: c.id, status, reason, evidence, label: c.label, nextAction: c.nextAction, impact: c.impact };
    return { status, checks: [check], unresolved: status === 'unknown' ? [check] : [] };
  }
  const evaluated = evaluate(input.rule);
  const pending: string[] = [];
  if (input.policyStatus !== 'reviewed') pending.push('policy-review');
  if (input.documents.some(d => !d.read)) pending.push('unread-document');
  if (input.quantity === null) pending.push('quantity');
  if (input.price.kind === 'quote-required') pending.push('price');
  else if (input.price.validThrough < input.asOf) pending.push('stale-price');
  if (resolutionConflicts.length) pending.push('resolution-conflict');
  const packs = input.quantity === null ? null : Math.ceil(input.quantity / input.packSize);
  const amount = input.price.kind === 'confirmed' && input.price.validThrough >= input.asOf && packs !== null ? packs * input.price.amountKopecksPerPack : null;
  if (amount !== null && !Number.isSafeInteger(amount)) throw new Error('Amount exceeds safe integer range');
  const status: OpportunityAssessment['status'] = evaluated.status === 'fail' ? 'blocked' : evaluated.status === 'unknown' || pending.length ? 'needs-review' : 'ready';
  const questions = evaluated.unresolved.map(c => ({ ...c, id: `${input.opportunityId}/${input.offerId}/${c.conditionId}`, blocks: [input.offerId] }));
  const result = { opportunityId: input.opportunityId, offerId: input.offerId, revision: input.revision, inputDigest, status, eligibility: evaluated.status,
    totalKopecks: status === 'ready' ? amount : null, checks: evaluated.checks, questions, pending, staleResolutions: [...new Set(staleResolutions)].sort(), resolutionConflicts: [...new Set(resolutionConflicts)].sort(), acceptedRisks: [...new Set(acceptedRisks)].sort() };
  // Notification identity ignores evidence ordering and repeated computation, but includes material outcomes.
  const fingerprint = createHash('sha256').update(JSON.stringify({ ...result, checks: result.checks.map(c => ({ ...c, evidence: [...new Map(c.evidence.map(e => [JSON.stringify(e), e])).values()].sort((a,b) => JSON.stringify(a).localeCompare(JSON.stringify(b))) })).sort((a,b) => a.conditionId.localeCompare(b.conditionId)), questions: questions.map(q => ({id:q.id,reason:q.reason})).sort((a,b)=>a.id.localeCompare(b.id)) })).digest('hex');
  return { ...result, fingerprint };
}
