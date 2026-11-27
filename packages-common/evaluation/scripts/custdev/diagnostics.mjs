import { createHash } from 'node:crypto';
export const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function diagnose(request, value, error) {
  if (!error) return { cluster: 'passed-contract', verdict: 'semantic-unreviewed' };
  if (/HTTP|timeout|fetch failed/.test(error)) return { cluster: 'transport', verdict: 'not-evaluated' };
  if (/Position count/.test(error)) return { cluster: value?.value === null ? 'count-returned-null' : 'count-outside-budget', verdict: 'contract-rejected' };
  if (/Discovery repeated/.test(error)) return { cluster: 'residual-repeated', verdict: 'contract-rejected' };
  if (/needs evidence/.test(error)) return { cluster: 'missing-evidence', verdict: 'contract-rejected' };
  const quotes = request.operation === 'extraction' ? [value?.quote] : request.operation === 'product' ? value?.capabilities?.map(r=>r.quote) : request.operation === 'position' ? value?.map(r=>r.quote) : [value?.requirement?.quote];
  const missing = (quotes ?? []).filter(q=>typeof q==='string'&&!request.context.text.includes(q));
  if (missing.length) {
    const text = request.context.text;
    const whitespace = s=>s.replace(/\s+/g,' ').trim();
    const cluster = missing.every(q=>text.toLocaleLowerCase().includes(q.toLocaleLowerCase())) ? 'quote-case-only'
      : missing.every(q=>whitespace(text).includes(whitespace(q))) ? 'quote-whitespace-only' : missing.every(q=>/\.\.\.|…/.test(q)) ? 'quote-elision-suspected' : 'quote-not-in-source';
    return { cluster, verdict: 'contract-rejected', unsupportedQuotes: missing };
  }
  return { cluster: 'other-contract', verdict: 'contract-rejected' };
}
export function episode(request, row, model, artifact) {
  const diagnosis = diagnose(request, row.value, row.error);
  return { diagnosticVersion: 2, id: hash([model, request]), model, family: model.startsWith('qwen') ? 'qwen' : model.startsWith('levanto') ? 'sage' : model==='gigachat' ? 'gigachat' : 'unknown', sourceHash: hash(request.context.text),
    stage: request.operation === 'extraction' && request.question.startsWith('Сколько отдельных') ? 'position-count' : request.operation,
    intent: { declaredBy: 'host', task: request.question ?? request.operation },
    request, firstAttempt: row.value ?? null, validatorError: row.error ?? null, ...diagnosis, artifact,
    status: 'observed', auditFlags: request.operation==='extraction'&&row.value?.value!==null&&row.value?.value!==undefined&&row.value?.quote===''?['empty-evidence-accepted-by-validator']:[], postmortemIsGroundTruth: false };
}
export function clusterEpisodes(episodes) {
  return [...new Set(episodes.map(e=>e.cluster))].map(cluster=>{
    const rows=episodes.filter(e=>e.cluster===cluster);
    const families=[...new Set(rows.map(e=>e.family))];
    return {cluster,events:rows.length,uniqueDocuments:new Set(rows.map(e=>e.sourceHash)).size,models:[...new Set(rows.map(e=>e.model))],families,
      signal:cluster==='passed-contract'?'control':families.length>1?'cross-family-contract-mismatch':'within-family-observation'};
  }).sort((a,b)=>b.uniqueDocuments-a.uniqueDocuments);
}

/** Replay the observable contract, not a semantic correctness judgment. */
export function contractError(request, value) {
  const text=request.context.text;
  if(request.operation==='yesno') return null;
  if(request.operation==='tags'){
    const ids=new Set(request.tags.map(t=>t.id));
    if(!Array.isArray(value?.tags)||value.tags.length!==ids.size||new Set(value.tags.map(t=>t.id)).size!==ids.size||value.tags.some(t=>!ids.has(t.id)||typeof t.probability!=='number'||!Number.isFinite(t.probability)||t.probability<0||t.probability>1||(t.applies!==undefined&&t.applies!==null&&typeof t.applies!=='boolean')))return 'Invalid tags result or option IDs';
    return null;
  }
  if(request.operation==='extraction'){
    if(value.quote!==null&&(typeof value.quote!=='string'||value.quote.trim().length===0||!text.includes(value.quote)))return 'Extraction quote absent from source';
    if(value.value!==null&&value.quote===null)return 'Extraction value needs evidence';
    if(request.type==='integer'&&request.question.startsWith('Сколько отдельных')&&(typeof value.value!=='number'||value.value<0||value.value>30))return 'Position count unknown or outside budget';
  }else{
    const requirements=request.operation==='product'?value.capabilities:request.operation==='position'?value:value.kind==='requirement'?[value.requirement]:[];
    if(requirements.some(r=>typeof r.quote!=='string'||r.quote.trim().length===0||!text.includes(r.quote)))return 'Requirement quote absent from source';
    if(request.operation==='discover'&&value.kind==='requirement'&&request.collected.some(r=>r.scope===value.requirement.scope&&r.text===value.requirement.text))return 'Discovery repeated a requirement';
  }
  return null;
}
