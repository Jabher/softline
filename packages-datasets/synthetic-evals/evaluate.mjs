import {readFile,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const base=new URL('./',import.meta.url);
const cases=(await readFile(new URL('cases.jsonl',base),'utf8')).trim().split('\n').map(JSON.parse);
const catalog=JSON.parse(await readFile(new URL('catalog.json',base),'utf8'));
const ids=new Set(),groups=new Map();
const labels=['covered','covered-with-extra','contradicted','needs-review'];
for(const c of cases){
 assert.equal(c.provenance,'synthetic');assert.ok(!ids.has(c.id));ids.add(c.id);
 assert.ok(labels.includes(c.expected.decision));
 const split=groups.get(c.group);assert.ok(!split||split===c.split,'Scenario siblings leaked between splits');groups.set(c.group,c.split);
 for(const id of c.input.candidateIds)assert.ok(catalog.products.some(p=>p.id===id),`Missing candidate ${id}`);
 for(const r of c.expected.requirements){assert.ok(c.input.text.includes(r.quote),`Absent evidence in ${c.id}: ${r.quote}`);assert.ok(['mandatory','desirable','optional','unknown'].includes(r.importance));}
 for(const [key,value] of Object.entries(c.expected.metrics))if(typeof value==='number')assert.ok(Number.isFinite(value),key);
}
if(!process.argv[2]){console.log(JSON.stringify({validatedCases:cases.length,products:catalog.products.length,groups:groups.size}));process.exit(0);}
// Predictions must be generated from inputs.jsonl + catalog.json, without cases.jsonl.
const predictions=(await readFile(process.argv[2],'utf8')).trim().split('\n').map(JSON.parse);
const byId=new Map();for(const p of predictions){assert.ok(ids.has(p.id));assert.ok(!byId.has(p.id),'Duplicate prediction');assert.ok(labels.includes(p.decision));byId.set(p.id,p);}
const matrix=Object.fromEntries(labels.map(l=>[l,Object.fromEntries([...labels,'missing'].map(k=>[k,0]))]));
let correct=0,falseAcceptance=0,unsafeCount=0,metricCorrect=0,metricTotal=0,extraFound=0,extraTotal=0;
const failures=[];
for(const c of cases){
 const p=byId.get(c.id);matrix[c.expected.decision][p?.decision??'missing']++;
 if(p?.decision===c.expected.decision)correct++;else failures.push({id:c.id,expected:c.expected.decision,actual:p?.decision??'missing'});
 if(['contradicted','needs-review'].includes(c.expected.decision)){unsafeCount++;if(['covered','covered-with-extra'].includes(p?.decision))falseAcceptance++;}
 for(const [k,v] of Object.entries(c.expected.metrics)){metricTotal++;if(JSON.stringify(p?.metrics?.[k])===JSON.stringify(v))metricCorrect++;}
 for(const e of c.expected.additionalRequirements){extraTotal++;if(p?.additionalRequirements?.some(a=>a.scope===e.scope&&a.feature===e.feature&&a.verification===e.verification))extraFound++;}
}
const result={cases:cases.length,predictions:byId.size,decisionAccuracy:correct/cases.length,falseAcceptanceRate:falseAcceptance/unsafeCount,falseAcceptance,metricExactMatch:{correct:metricCorrect,total:metricTotal},extraRequirementMatch:{correct:extraFound,total:extraTotal},confusionMatrix:matrix,failures};
console.log(JSON.stringify(result,null,2));
if(process.argv[3])await writeFile(process.argv[3],JSON.stringify(result,null,2));
