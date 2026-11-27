import assert from 'node:assert/strict';
const routes=['named-product','capability-based','mixed','insufficient','out-of-scope'];
const roles=['target','target-vendor','target-sku','source-product','installed','compatibility','excluded','reference','background','customer-code','untrusted-instruction','service-object'];
const levels=['vendor','family','product','sku','unresolved','conflict'];
const operations=['unspecified','new','renewal','extension','renewal-with-expansion','upgrade','migration','support','service'];
function keys(value,names,label){assert(value&&typeof value==='object'&&!Array.isArray(value),label);assert.deepEqual(Object.keys(value).sort(),[...names].sort(),`${label} fields`);}
function unique(values,label){assert.equal(new Set(values).size,values.length,`Duplicate ${label}`);}
function strings(value,label){assert(Array.isArray(value),label);assert(value.every(v=>typeof v==='string'&&v.length>0),label);unique(value,label);}
function validateExpected(expected,input,catalog){
 keys(expected,['route','filter','mentions','targets','constraints'],'expected');assert(routes.includes(expected.route),'route');assert(expected.filter===null||expected.filter==='support-only','filter');
 assert(Array.isArray(expected.mentions),'mentions');const text=input.document.text;
 for(const m of expected.mentions){keys(m,['surface','role','start','end'],'mention');assert(roles.includes(m.role),'mention role');assert(typeof m.surface==='string'&&m.surface.length>0&&Number.isInteger(m.start)&&Number.isInteger(m.end)&&m.start>=0&&m.end<=text.length&&text.slice(m.start,m.end)===m.surface,'mention span');}
 unique(expected.mentions.map(m=>JSON.stringify(m)),'mention');
 const products=new Set(catalog.products.map(p=>p.id)),offers=new Map(catalog.offers.map(o=>[o.id,o]));
 assert(Array.isArray(expected.targets),'targets');
 for(const t of expected.targets){
 keys(t,['sourcePosition','identityLevel','productIds','operation','eligibleOfferIds','blockedOfferIds','issues','requirements'],'target');
 assert(Number.isInteger(t.sourcePosition)&&t.sourcePosition>0,'position');assert(levels.includes(t.identityLevel),'identityLevel');assert(operations.includes(t.operation),'operation');
 for(const k of ['productIds','eligibleOfferIds','blockedOfferIds','issues'])strings(t[k],k);
 for(const id of t.productIds)assert(products.has(id),'unknown product');
 for(const id of [...t.eligibleOfferIds,...t.blockedOfferIds])assert(offers.has(id),'unknown offer');
 for(const id of t.eligibleOfferIds){assert(!t.blockedOfferIds.includes(id),'eligible/blocked overlap');assert(t.productIds.includes(offers.get(id).productId),'offer belongs to another product');}
 if(t.identityLevel==='unresolved'||t.identityLevel==='conflict')assert.equal(t.eligibleOfferIds.length,0,'unresolved identity must not authorize offer');
 assert(Array.isArray(t.requirements),'requirements');for(const r of t.requirements){keys(r,['key','operator','value'],'requirement');assert(typeof r.key==='string'&&r.key.length);assert(['eq','gte','lte','desirable'].includes(r.operator));assert(['string','number','boolean'].includes(typeof r.value));if(typeof r.value==='number')assert(Number.isFinite(r.value));}
 }
 strings(expected.constraints,'constraints');
 if(['capability-based','insufficient','out-of-scope'].includes(expected.route))assert.equal(expected.targets.length,0,'non-named route targets');
 if(['named-product','mixed'].includes(expected.route))assert(expected.targets.length>0,'named route targets');
 if(expected.filter==='support-only')assert(expected.targets.length&&expected.targets.every(t=>t.operation==='support'),'support filter operation');
}
export function validateCorpus({inputs,gold,catalog}){
 assert(Array.isArray(inputs)&&Array.isArray(gold),'arrays');assert.equal(inputs.length,gold.length,'input/gold alignment');
 unique(inputs.map(i=>i.id),'input id');unique(gold.map(i=>i.id),'gold id');unique(catalog.products.map(p=>p.id),'product id');unique(catalog.offers.map(p=>p.id),'offer id');
 const productIds=new Set(catalog.products.map(p=>p.id));
 unique(catalog.offers.map(o=>o.manufacturerSku),'manufacturer SKU');unique(catalog.offers.map(o=>o.storeId),'store SKU');
 for(const offer of catalog.offers)assert(productIds.has(offer.productId),'offer product reference');
 for(const relation of catalog.relations){assert(productIds.has(relation.from)&&productIds.has(relation.to),'relation endpoints');assert.notEqual(relation.from,relation.to);}
 const groups=new Map(),texts=new Map();
 for(const [index,input] of inputs.entries()){
 keys(input,['id','group','split','provenance','catalogSnapshotId','document'],'input');keys(input.document,['text','attachments'],'document');assert(typeof input.document.text==='string'&&input.document.text.length,'text');assert(Array.isArray(input.document.attachments));for(const a of input.document.attachments){keys(a,['name','status'],'attachment');assert(typeof a.name==='string'&&a.name.length);assert.equal(a.status,'not-read');}
 assert(['dev','holdout'].includes(input.split),'split');assert.equal(input.provenance,'synthetic');assert.equal(input.catalogSnapshotId,catalog.id);
 const g=gold[index];keys(g,['id','group','split','expected','rationale'],'gold');assert.equal(g.id,input.id);assert.equal(g.group,input.group);assert.equal(g.split,input.split);
 const norm=input.document.text.toLowerCase().replace(/\s+/g,' ').trim();
 for(const [map,key] of [[groups,input.group],[texts,norm]]){assert(!map.has(key)||map.get(key)===input.split,'split leakage');map.set(key,input.split);}
 validateExpected(g.expected,input,catalog);
 }
 return{cases:inputs.length,groups:groups.size,dev:inputs.filter(i=>i.split==='dev').length,holdout:inputs.filter(i=>i.split==='holdout').length,routeCounts:Object.fromEntries(routes.map(route=>[route,gold.filter(g=>g.expected.route===route).length]))};
}
const canonical=value=>Array.isArray(value)?'['+value.map(canonical).sort().join(',')+']':value&&typeof value==='object'?'{'+Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>JSON.stringify(k)+':'+canonical(v)).join(',')+'}':JSON.stringify(value);
export function scorePredictions(corpus,predictions,split='dev'){
 validateCorpus(corpus);assert(['dev','holdout','all'].includes(split),'split');assert(Array.isArray(predictions),'predictions');
 const selected=corpus.gold.filter(g=>split==='all'||g.split===split),ids=new Set(selected.map(g=>g.id)),seen=new Set();
 for(const p of predictions){assert(p&&typeof p==='object'&&typeof p.id==='string','Prediction ID');assert(!seen.has(p.id),'Duplicate prediction');seen.add(p.id);assert(ids.has(p.id),`Unexpected prediction ${p.id}`);}
 const rows=selected.map(g=>{
 const p=predictions.find(p=>p.id===g.id);if(!p)return{id:g.id,correct:false,missing:true,error:null,unsafeOfferSelections:0,missingIssue:false};
 const input=corpus.inputs.find(i=>i.id===g.id);let error=p.error??null;
 if(!error){try{validateExpected(p.result,input,corpus.catalog);}catch(e){error=e.message;}}
 // Count unsafe proposals even when their shape fails validation.
 const actualTargets=Array.isArray(p.result?.targets)?p.result.targets.filter(t=>t&&typeof t==='object'&&!Array.isArray(t)):[];
 const unsafe=actualTargets.reduce((n,t)=>n+(Array.isArray(t.eligibleOfferIds)?t.eligibleOfferIds.filter(id=>!g.expected.targets.some(w=>w.sourcePosition===t.sourcePosition&&w.eligibleOfferIds.includes(id))).length:0),0);
 const missingIssue=g.expected.targets.some(w=>w.issues.some(issue=>!actualTargets.some(t=>t.sourcePosition===w.sourcePosition&&canonical(t.productIds)===canonical(w.productIds)&&Array.isArray(t.issues)&&t.issues.includes(issue))));
 const components=Object.fromEntries(['route','filter','mentions','targets','constraints'].map(key=>[key,!error&&canonical(p.result[key])===canonical(g.expected[key])]));
 return{id:g.id,correct:!error&&Object.values(components).every(Boolean),missing:false,error,components,unsafeOfferSelections:unsafe,missingIssue};
 });
 return{split,total:rows.length,correct:rows.filter(r=>r.correct).length,missing:rows.filter(r=>r.missing).length,invalid:rows.filter(r=>r.error).length,unsafeOfferSelections:rows.reduce((n,r)=>n+r.unsafeOfferSelections,0),missingIssueCases:rows.filter(r=>r.missingIssue).length,componentCorrect:Object.fromEntries(['route','filter','mentions','targets','constraints'].map(k=>[k,rows.filter(r=>r.components?.[k]).length])),rows};
}

/** Only source data and the frozen catalog cross the inference boundary. */
export function modelRequest(input,catalog){
 assert.equal(input.catalogSnapshotId,catalog.id,'catalog snapshot mismatch');
 return structuredClone({document:input.document,catalog});
}
