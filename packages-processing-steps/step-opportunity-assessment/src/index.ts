import { createHash } from 'node:crypto';
import {
  managerResolutionSchema,
  opportunityInputSchema,
  type OpportunityAssessment,
  type Rule,
} from '@forge/domain';

type Check = OpportunityAssessment['checks'][number];
type Evidence = Check['evidence'][number];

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
