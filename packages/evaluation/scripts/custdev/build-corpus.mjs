import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { hash } from './diagnostics.mjs';
const root=new URL('../../../../',import.meta.url),dir=new URL('outputs/custdev-v1/',root);
await mkdir(dir,{recursive:true});
const read=async path=>JSON.parse(await readFile(new URL(path,root),'utf8'));
const source=await read('outputs/custdev-v1/source/dataset.json'),old=await read('outputs/b2b-live/dataset.json');
const normalize=s=>s.toLocaleLowerCase().replace(/\s+/g,' ').trim();
const group=p=>hash(normalize(p.title).replace(/\d+/g,'#'));
const oldIds=new Set(old.procurements.map(p=>p.id)),oldGroups=new Set(old.procurements.map(group));
const groups=new Map(),seen=new Set(),records=[],rejected=[];
for(const p of source.procurements){
 if(p.documentId==='unread'||p.features.some(f=>f.featureId==='scan.read-error')){rejected.push({id:p.id,reason:'source-unread'});continue;}
 const text=[p.title,...p.items.map((x,i)=>`Позиция ${i+1}: ${x.name}. Количество: ${x.quantity??'не указано'} ${x.unit??''}`),...new Set(p.features.flatMap(f=>f.evidence.map(e=>e.quote)).filter(Boolean))].join('\n');
 const fingerprint=hash(normalize(text)),g=group(p);
 if(seen.has(fingerprint)){rejected.push({id:p.id,reason:'duplicate-document',fingerprint});continue;}seen.add(fingerprint);
 const seenBefore=oldIds.has(p.id)||oldGroups.has(g);
 const split=seenBefore?'prior-exposure':parseInt(g.slice(0,8),16)%5===0?'holdout':'development';
 groups.set(g,split);
 records.push({id:p.id,sourceUrl:p.url,documentHash:fingerprint,group:g,split,source:'b2b-center',observedAt:p.observedAt,documentId:p.documentId,origin:p.features.find(f=>f.featureId==='source.origin')?.value??'unknown',stratum:p.items.length===0?'no-items':p.items.length===1?'single':p.items.length<=5?'small-lot':'large-lot',qualityFlags:[...(p.items.some(i=>i.name==='Неизвестно')?['placeholder-items']:[]),...(p.items.some(i=>i.quantity===null)?['unknown-quantity']:[])],text,procurement:p});
}
const buckets=new Map();
for(const row of records.filter(r=>r.split==='development').sort((a,b)=>a.documentHash.localeCompare(b.documentHash))){const bucket=buckets.get(row.stratum)??[];bucket.push(row);buckets.set(row.stratum,bucket);}
const selected=[];
while(selected.length<100&&[...buckets.values()].some(b=>b.length))for(const bucket of buckets.values()){if(bucket.length&&selected.length<100)selected.push(bucket.shift());}
const selectedIds=new Set(selected.map(r=>r.id));
assert.equal(selectedIds.size,selected.length,'duplicate selected identity');
assert(selected.every(r=>r.split==='development'&&!oldIds.has(r.id)&&!oldGroups.has(r.group)),'prior/holdout leakage');
for(const r of records) assert.equal(groups.get(r.group),r.split,'group crosses split');
await writeFile(new URL('corpus.jsonl',dir),records.map(({procurement,...r})=>JSON.stringify({...r,selected:selectedIds.has(r.id),labelStatus:'unannotated'})).join('\n')+'\n');
await writeFile(new URL('selected-dataset.json',dir),JSON.stringify({...source,procurements:selected.map(r=>r.procurement)},null,2));
const manifest={version:1,createdAt:new Date().toISOString(),sourceSnapshotHash:hash(source),inputRecords:source.procurements.length,uniqueReadable:records.length,uniqueGroups:groups.size,selected:selected.length,selectedGroups:new Set(selected.map(r=>r.group)).size,selectedHash:hash(selected.map(r=>({id:r.id,hash:r.documentHash}))),splitCounts:Object.fromEntries(['development','holdout','prior-exposure'].map(s=>[s,records.filter(r=>r.split===s).length])),strata:Object.fromEntries([...new Set(selected.map(r=>r.stratum))].map(s=>[s,selected.filter(r=>r.stratum===s).length])),placeholderDocuments:selected.filter(r=>r.qualityFlags.includes('placeholder-items')).length,rejected,limitation:'One public aggregator, not independent source platforms. No semantic gold yet. Holdout not sent to models.'};
await writeFile(new URL('corpus-manifest.json',dir),JSON.stringify(manifest,null,2));console.log(JSON.stringify(manifest));
