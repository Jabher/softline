import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { extractPositionDescriptions } from '../dist/index.js';
import { evalCaseSchema, scoreExtraction } from '../dist/evaluation.js';
const itemSchema=z.object({hypothesis:z.enum(['H1','H2','H3']),pair:z.string(),variant:z.string(),testCase:evalCaseSchema,table:z.object({headers:z.array(z.string()),rows:z.array(z.array(z.string()))}).optional()});
const all=z.array(itemSchema).parse(JSON.parse(await readFile(new URL('../fixtures/controlled-study.json',import.meta.url),'utf8')));
const selected=process.argv.slice(2);
const pairs=(process.env.STUDY_PAIRS??'').split(',').filter(Boolean);
const elementLabel=process.env.STUDY_ELEMENT_LABEL??'section';
const blockLabels=process.env.STUDY_BLOCK_LABELS??'original';
const items=all.filter(item=>(!selected.length||selected.includes(item.hypothesis))&&(!pairs.length||pairs.includes(item.pair)));
if(blockLabels==='numbered') for(const item of items){
 const mapping=new Map(item.testCase.input.blocks.map((block,index)=>[block.blockId,`b${index+1}`]));
 function rename(node){if(!node||typeof node!=='object')return;for(const [key,value] of Object.entries(node)){if(key==='blockId'&&typeof value==='string'&&mapping.has(value))node[key]=mapping.get(value);else rename(value);}}
 rename(item.testCase);
}
if(!items.length)throw new Error('Select H1, H2 or H3');
const directory=new URL(`../../../outputs/position-extraction/study-${new Date().toISOString().replaceAll(':','-')}/`,import.meta.url);
await mkdir(directory,{recursive:true});
const endpoint=process.env.SCHEMATRON_ENDPOINT??'http://127.0.0.1:1234/v1';
const model=process.env.SCHEMATRON_MODEL??'schematron-8b';
await writeFile(new URL('manifest.json',directory),JSON.stringify({endpoint,model,elementLabel,blockLabels,items},null,2));
const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const summaries=[];
for(const item of items){
 let wireRequest=null;
 const run=await extractPositionDescriptions(item.testCase.input,{endpoint,model,fetchImpl:async(url,init)=>{
  const request=JSON.parse(String(init.body));
  const schema=request.response_format.json_schema.schema;
  if(elementLabel==='neutral'){
   const before=JSON.stringify(schema);
   function neutralize(node){if(!node||typeof node!=='object')return;for(const [key,value] of Object.entries(node)){if(key==='description'&&typeof value==='string')node[key]=value.replaceAll('исходного section','исходного элемента');else neutralize(value);}}
   neutralize(schema);request.messages[1].content=request.messages[1].content.replace(before,JSON.stringify(schema));
  }
  if(item.hypothesis==='H1'&&item.variant==='min-items'){
   const oldSchema=JSON.stringify(schema);
   schema.properties.positions.items.properties.blocks.minItems=1;
   request.messages[1].content=request.messages[1].content.replace(oldSchema,JSON.stringify(schema));
  }
  if(item.hypothesis==='H2'&&item.variant==='html-table'){
   const table=item.table;if(!table)throw new Error('Missing table fixture');
   const html='<html><body><table><thead data-source-id="notice" data-block-id="h"><tr>'+table.headers.map(h=>'<th>'+escape(h)+'</th>').join('')+'</tr></thead><tbody>'+table.rows.map((row,i)=>`<tr data-source-id="notice" data-block-id="r${i+1}">`+row.map(cell=>'<td>'+escape(cell)+'</td>').join('')+'</tr>').join('')+'</tbody></table></body></html>';
   const content=request.messages[1].content;
   const start=content.indexOf('<html>');const end=content.lastIndexOf('</html>');
   if(start<0||end<start)throw new Error('Cannot locate source HTML');
   request.messages[1].content=content.slice(0,start)+html+content.slice(end+7);
  }
  wireRequest=request;
  return fetch(url,{...init,body:JSON.stringify(request)});
 }});
 const score=run.status==='ok'?scoreExtraction(item.testCase,run.extraction):null;
 let wireSchemaValid=false;
 if(wireRequest&&run.trace.response&&typeof run.trace.response==='object'){
  const completion=z.object({choices:z.array(z.object({message:z.object({content:z.string()})})).min(1)}).safeParse(run.trace.response);
  if(completion.success){try{wireSchemaValid=z.fromJSONSchema(wireRequest.response_format.json_schema.schema).safeParse(JSON.parse(completion.data.choices[0].message.content)).success;}catch{}}
 }
 const wireHash=createHash('sha256').update(JSON.stringify(wireRequest)).digest('hex');
 const summary={hypothesis:item.hypothesis,pair:item.pair,variant:item.variant,id:item.testCase.id,status:run.status,error:run.status==='error'?run.error:null,wireSchemaValid,elapsedMs:run.trace.elapsedMs,score};
 await writeFile(new URL(`${item.hypothesis}-${item.pair}-${item.variant}.json`,directory),JSON.stringify({item,run,wireRequest,wireHash,summary},null,2));
 summaries.push(summary);await writeFile(new URL('summary.json',directory),JSON.stringify(summaries,null,2));console.log(JSON.stringify(summary));
}
console.log('Artifacts: '+directory.pathname);
