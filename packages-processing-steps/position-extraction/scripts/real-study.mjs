import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {exec} from '@here.build/arrival';
import {schemaCapability} from '@here.build/arrival/capabilities/schema';
import {tagToJsonSchema} from '@here.build/arrival/schema-tag';
import {z} from 'zod';
const [tag]=await exec(await readFile(new URL('../programs/registry.schema.scm',import.meta.url),'utf8'),{capabilities:[schemaCapability]});
const schema=tagToJsonSchema(tag);
async function extractPositionDescriptions(input,config){
 const start=Date.now();const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
 const html='<html><body>'+input.blocks.map((b,i)=>`<section id="block-${i+1}"><pre>${escape(b.text)}</pre></section>`).join('\n')+'</body></html>';
 const request={model:config.model,temperature:0,max_tokens:2500,messages:[{role:'system',content:'You are a helpful assistant'},{role:'user',content:'Apply this JSON Schema to the HTML page and return valid JSON. Schema:\n'+JSON.stringify(schema)+'\nHTML:\n'+html}],response_format:{type:'json_schema',json_schema:{name:'registry',strict:true,schema}}};
 const trace={profile:'registry-only-real-v1',request,response:null,elapsedMs:0};
 try{const response=await fetch(config.endpoint.replace(/\/$/,'')+'/chat/completions',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(request),signal:AbortSignal.timeout(90000)});trace.httpStatus=response.status;trace.response=await response.json();if(!response.ok)throw Error('HTTP '+response.status);
 const wire=z.object({choices:z.array(z.object({finish_reason:z.literal('stop'),message:z.object({content:z.string()})})).min(1)}).parse(trace.response);z.object({positions:z.array(z.object({name:z.string().trim().min(1)}))}).parse(JSON.parse(wire.choices[0].message.content));return {status:'ok',trace};
 }catch(error){return {status:'error',error:String(error),trace};}finally{trace.elapsedMs=Date.now()-start;}
}
const root='outputs/position-extraction/real-'+new Date().toISOString().replaceAll(':','-');
await mkdir(root,{recursive:true});
const datasetPath=process.env.REAL_DATASET??'outputs/position-extraction/reparsed-real.json';
const dataset=JSON.parse(await readFile(datasetPath,'utf8'));
const docs=dataset.procurements.filter(p=>p.title!=='Не удалось прочитать карточку').map(p=>({document:p,artifact:datasetPath}));
for(const name of ['document-bidzaar-nonempty','document-roseltorg','document-bidzaar']){const artifact=`outputs/source-research/${name}.json`;docs.push({document:JSON.parse(await readFile(artifact,'utf8')),artifact});}
const cases=[];const summaries=[];
for(const [index,{document:d,artifact}] of docs.entries()){
 const blocks=[{sourceId:d.url,blockId:'title',text:d.title}];
 for(const [i,item] of (d.items??[]).entries())blocks.push({sourceId:d.url,blockId:'item-'+i,text:JSON.stringify(item)});
 for(const f of d.features??[])if(f.featureId==='items.source-context'&&typeof f.value==='string')blocks.push({sourceId:d.url,blockId:'context',text:f.value});
 for(const a of d.attachmentTexts??[])for(const s of a.segments??[])if(s.text.trim())blocks.push({sourceId:a.name,blockId:s.id,text:s.text});
 const input={id:d.id,revision:createHash('sha256').update(JSON.stringify(blocks)).digest('hex'),blocks,sourceCoverage:{status:'partial',reasons:['Saved public snapshot; completeness of original procurement not independently established.']}};
 const testCase={id:'real-'+String(index+1).padStart(2,'0'),input,provenance:{url:d.url,artifact,title:d.title,sourceItems:d.items??[],attachmentStatuses:(d.attachmentTexts??[]).map(a=>({name:a.name,status:a.status,issues:a.issues}))}};
 if(process.env.REAL_IDS&&!process.env.REAL_IDS.split(',').includes(testCase.id))continue;
 const run=await extractPositionDescriptions(input,{endpoint:process.env.SCHEMATRON_ENDPOINT??'http://127.0.0.1:1234/v1',model:process.env.SCHEMATRON_MODEL??'schematron-8b'});
 await writeFile(`${root}/${testCase.id}.json`,JSON.stringify({testCase,run},null,2));
 let names=null;try{names=JSON.parse(run.trace.response.choices[0].message.content).positions.map(p=>p.name);if(names.some(n=>typeof n!=='string'||!n.trim()))names=null;}catch{}
 const summary={id:testCase.id,title:d.title,blocks:blocks.length,characters:blocks.reduce((n,b)=>n+b.text.length,0),sourceItems:d.items?.length??0,status:run.status,error:run.status==='error'?run.error:null,names};
 summaries.push(summary);if(names&&run.status==='ok')cases.push(testCase);
 await writeFile(`${root}/summary.json`,JSON.stringify(summaries,null,2));await writeFile(`${root}/cases.json`,JSON.stringify(cases,null,2));console.log(JSON.stringify(summary));
}
console.log('Artifacts: '+root);
