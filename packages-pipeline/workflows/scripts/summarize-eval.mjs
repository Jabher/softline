import {readFile,writeFile} from 'node:fs/promises';
const root=new URL('../../../',import.meta.url), output=new URL(process.argv[2] ?? 'outputs/arrival-evals/',root);
const full=JSON.parse(await readFile(new URL('all.json',output),'utf8'));
const positions=JSON.parse(await readFile(new URL('positions.json',output),'utf8'));
// Gold is read only by this offline scoring process, never by eval-live.
const gold=(await readFile(new URL('packages-datasets/synthetic-evals/cases.jsonl',root),'utf8')).trim().split('\n').map(JSON.parse);
const group=rows=>({total:rows.length,completed:rows.filter(r=>r.status==='ok').length,errors:rows.filter(r=>r.status==='error').reduce((a,r)=>(a[r.error]=(a[r.error]??0)+1,a),{})});
const assertions=[];
for(const c of gold){
 const r=positions.find(r=>r.id===`${c.id}:1`);
 for(const q of c.expected.requirements.filter(r=>r.feature==='security.edr')){
  const expected={'edr-required':q.importance==='mandatory'&&q.value===true?'yes':'no','edr-forbidden':q.importance==='mandatory'&&q.value===false?'yes':'no','edr-desirable':q.importance==='desirable'&&q.value===true?'yes':'no'};
  for(const [field,value] of Object.entries(expected)) assertions.push({id:c.id,field,expected:value,actual:r?.result?.[field]?.answer??'missing'});
 }
}
const transport=Object.values(JSON.parse(await readFile(new URL('transport-cache.json',output),'utf8')));
const real=JSON.parse(await readFile(new URL('packages-datasets/matching-validation/dataset.json',root),'utf8'));
const counts = full.filter(r=>r.dataset!=='synthetic-catalog').map(row=>{
 const text=row.dataset==='synthetic'?gold.find(g=>g.id===row.id)?.input.text:real.queries.find(q=>q.id===row.id)?.text;
 const extraction=transport.find(c=>c.request?.operation==='extraction'&&c.request.type==='integer'&&c.request.context.position===0&&c.request.context.text===text)?.value;
 return {id:row.id,expected:row.dataset==='synthetic'&&row.id.startsWith('multi-')?2:1,
 actual:extraction?.value??null,evidenceValid:typeof extraction?.quote==='string'&&extraction.quote.trim().length>0&&text?.includes(extraction.quote)===true};
});
const metrics=[];
for(const c of gold){
 const r=positions.find(r=>r.id===`${c.id}:1`);
 for(const [goldKey,field] of [['devices','quantity'],['licenseTerm','license-term']]){
  if(!(goldKey in c.expected.metrics))continue;
  const raw=r?.result?.[field]?.value;
  const actual=Array.isArray(raw)&&raw.length===0?null:raw??null;
  metrics.push({id:c.id,field,expected:c.expected.metrics[goldKey],actual});
 }
}
const residualScopes=[];
for(const c of gold){
 const row=full.find(r=>r.dataset==='synthetic'&&r.id===c.id);
 const found=(row?.result?.positions??[]).flatMap(p=>p.extras?.requirements??p.details?.requirements??[]);
 for(const requirement of c.expected.requirements.filter(r=>['supplier','commercial'].includes(r.scope))){
  const witness=found.find(r=>typeof r.quote==='string' && (r.quote.includes(requirement.quote)||requirement.quote.includes(r.quote)));
  residualScopes.push({id:c.id,expected:requirement.scope,actual:witness?.scope??'missing',quote:requirement.quote});
 }
}
const summary={
 residualScopes:{total:residualScopes.length,correct:residualScopes.filter(x=>x.expected===x.actual).length,assertions:residualScopes,method:'Quote-containment alignment on annotated supplier/commercial requirements, not semantic requirement recall.'},
 positionCounts:{total:counts.length,correct:counts.filter(x=>x.expected===x.actual).length,correctWithEvidence:counts.filter(x=>x.expected===x.actual&&x.evidenceValid).length,failures:counts.filter(x=>x.expected!==x.actual||!x.evidenceValid),annotation:'Fixture count: 3 explicitly numbered multi-* cases have two positions; other inputs are single-position excerpts. Counts come from cached model responses independently of later workflow failure; uncached responses are missing.'},
 extractedMetrics:{total:metrics.length,correct:metrics.filter(x=>x.expected===x.actual).length,assertions:metrics},
 fullProcurement:group(full.filter(r=>r.dataset!=='synthetic-catalog')),
 catalog:group(full.filter(r=>r.dataset==='synthetic-catalog')),
 positionProbe:group(positions),
 edrAssertions:{total:assertions.length,correct:assertions.filter(a=>a.expected===a.actual).length,unknown:assertions.filter(a=>a.actual==='unknown').length,failures:assertions.filter(a=>a.expected!==a.actual)},
 limitations:['Stage tests only; no final matching accuracy computed.','Position probes explicitly bypass counting using fixture positions.','Full run has empty feature profiles: it exercises routing/discovery, not known-feature validation.','Synthetic categories concatenate product descriptions: initial baseline, not tuned class definitions.','Raw Scheme nil appears as [] at JSON egress; do not interpret it as a model list answer.'],
};
await writeFile(new URL('summary.json',output),JSON.stringify(summary,null,2));
console.log(JSON.stringify(summary,null,2));
