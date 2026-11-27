import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { normalizeHtml } from '../../../../packages-processing-steps/source-b2b-center/dist/normalize.js';
import { projectObservation } from '../../../../packages-pipeline/pipeline/dist/normalized-projection.js';
import { procurementSourceText } from '../../../../packages-pipeline/workflows/dist/source-text.js';
const root=new URL('../../../../',import.meta.url),out=new URL('outputs/custdev-source-v2/',root);
await mkdir(out,{recursive:true});
const state=JSON.parse(await readFile(new URL('outputs/custdev-v1/source/state.json',root),'utf8'));
const previous=JSON.parse(await readFile(new URL('outputs/custdev-v1/selected-dataset.json',root),'utf8'));
const rows=[],procurements=[];
for(const old of previous.procurements){
 const entry=state.entries[old.url];
 if(!entry)throw new Error(`Missing snapshot ${old.id}`);
 const source=entry.observation;
 const html=await readFile(source.rawArtifact.uri,'utf8');
 const observation=normalizeHtml({url:source.sourceUrl,html,observedAt:source.observedAt,provenance:'replay',artifactUri:source.rawArtifact.uri});
 const parsed=projectObservation(observation)[0];if(!parsed)throw new Error('Empty projection');
 procurements.push(parsed);
 rows.push({id:old.id,sourceUrl:old.url,oldItems:old.items.length,items:parsed.items.length,oldUnnamed:old.items.filter(i=>i.name==='Неизвестно').length,unnamed:parsed.items.filter(i=>i.name==='Неизвестно').length,text:procurementSourceText(parsed)});
}
const summary={documents:rows.length,changed:rows.filter(r=>r.oldItems!==r.items).length,oldItems:rows.reduce((n,r)=>n+r.oldItems,0),items:rows.reduce((n,r)=>n+r.items,0),oldUnnamed:rows.reduce((n,r)=>n+r.oldUnnamed,0),unnamed:rows.reduce((n,r)=>n+r.unnamed,0)};
await writeFile(new URL('dataset.json',out),JSON.stringify({procurements},null,2));
await writeFile(new URL('replay.json',out),JSON.stringify({summary,rows},null,2));
console.log(JSON.stringify(summary));
