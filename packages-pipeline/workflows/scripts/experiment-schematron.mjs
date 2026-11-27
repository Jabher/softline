import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { exec } from '@here.build/arrival';
import { schemaCapability } from '@here.build/arrival/capabilities/schema';
import { tagToJsonSchema } from '@here.build/arrival/schema-tag';
import { z } from 'zod';
const variant = process.argv[2] ?? 'baseline';
if (!['baseline', 'constrained', 'routing'].includes(variant)) throw new Error('Expected baseline, constrained or routing');
const [tag] = await exec(await readFile(new URL(`../programs/procurement-${variant === 'routing' ? 'routing' : 'structure'}.schema.scm`, import.meta.url), 'utf8'), {capabilities:[schemaCapability]});
const schema = {$schema:'http://json-schema.org/draft-07/schema#',...tagToJsonSchema(tag)};
// Experimental provider overlay: Arrival s/* currently cannot express these constraints.
if (variant === 'constrained') {
 const properties=schema.properties;
 for(const collection of ['positions','conditions','unresolved']) {
  const entry=properties[collection].items.properties;
  entry.evidence.minItems=1;
  for(const name of ['evidence','attributionEvidence']) if(entry[name]) {
   entry[name].items.properties.quote.minLength=2;
   entry[name].items.properties.quote.pattern='\\S';
  }
 }
 properties.conditions.items.properties.kind.description='Выбирай вид по смыслу: quantity = количество (100 лицензий, 20 штук); license.term = длительность права использования (12 месяцев); support.term = длительность поддержки (6 месяцев); support.schedule = часы работы поддержки (24x7, 8x5). Количество не является сроком. Извлекай разные факты отдельными условиями.';
 properties.conditions.description+=' Обязательно извлеки каждое явно указанное количество, срок, режим поддержки и отрицание. Отдельно сохрани каждое из противоречащих значений; не сливай два срока в один факт.';
 properties.conditions.items.properties.scope.description+=' Если документ отсылает к отсутствующему приложению для определения позиции, scope=unresolved и positionIds=[]; не назначай условие всем позициям.';
}
const validate = z.fromJSONSchema(schema);
const selected = process.argv.slice(3);
const cases = JSON.parse(await readFile(new URL('../fixtures/schematron/cases.json', import.meta.url),'utf8')).filter(item => !selected.length || selected.includes(item.id));
if (!cases.length) throw new Error('No cases selected');
const endpoint = 'http://127.0.0.1:1234/v1/chat/completions';
const output = new URL(`../../../outputs/schematron/${new Date().toISOString().replaceAll(':','-')}-${variant}/`,import.meta.url);
await mkdir(output,{recursive:true});
await writeFile(new URL('schema.json',output),JSON.stringify(schema,null,2));
await writeFile(new URL('model.json',output),JSON.stringify(await (await fetch('http://127.0.0.1:1234/api/v0/models/schematron-8b')).json(),null,2));
const escape = s => s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const results=[];
for(const item of cases){
 const html='<html><body>'+item.blocks.map(b=>`<section data-source-id="${escape(b.sourceId??'notice')}" data-block-id="${escape(b.id)}"><p>${escape(b.text)}</p></section>`).join('\n')+'</body></html>';
 const body={model:'schematron-8b',temperature:0,max_tokens:5000,messages:[{role:'system',content:'You are a helpful assistant'},{role:'user',content:'You are going to be given a JSON schema following the standardized JSON Schema format. You are going to be given a HTML page and you are going to apply the schema to the HTML page however you see it as applicable and return the results in a JSON object. The schema is as follows:\n\n'+JSON.stringify(schema)+'\n\nHere is the HTML page:\n\n'+html+'\n\nMAKE SURE ITS VALID JSON.'}],response_format:{type:'json_schema',json_schema:{name:'procurement_structure',strict:true,schema}}};
 const start=performance.now(); const result={id:item.id,variant,review:item.review};
 await writeFile(new URL(item.id+'.request.json',output),JSON.stringify(body,null,2));
 try{
  const response=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(240000)});
  const raw=await response.json(); result.httpStatus=response.status; result.raw=raw;
  if(!response.ok) throw new Error(JSON.stringify(raw));
  result.value=JSON.parse(raw.choices[0].message.content);
  const checked=validate.safeParse(result.value);result.schemaValid=checked.success;
  if(!checked.success) result.schemaErrors=checked.error.issues;
  if(checked.success){
   const v=checked.data;result.positionCountCorrect=v.positions.length===item.expectedPositions;
   result.positionCount=v.positions.length;
   const ids=new Set(v.positions.map(p=>p.id)); const issues=[];let quotes=0;
   if(ids.size!==v.positions.length) issues.push('duplicate position IDs');
   if(variant==='routing') {
    const references=[...v.positions.flatMap(p=>p.blocks),...v.sharedBlocks,...v.unresolvedBlocks];
    for(const ref of references) if(!item.blocks.some(b=>(b.sourceId??'notice')===ref.sourceId&&b.id===ref.blockId)) issues.push('dangling block '+JSON.stringify(ref));
    result.unreferencedBlocks=item.blocks.filter(b=>!references.some(ref=>ref.sourceId===(b.sourceId??'notice')&&ref.blockId===b.id)).map(b=>b.id);
    result.emptyPositionContexts=v.positions.filter(p=>!p.blocks.length).map(p=>p.id);
    result.routingChecks = scoreRouting(v, item.routingChecks);
   } else for(const [label,entries] of [['positions',v.positions],['conditions',v.conditions],['unresolved',v.unresolved]]) for(const [i,entry] of entries.entries()){
    for(const key of ['positionIds','exceptionPositionIds','candidatePositionIds']) for(const id of entry[key]??[]) if(!ids.has(id)) issues.push(`${label}[${i}].${key}: dangling ${id}`);
    for(const key of ['evidence','attributionEvidence']) for(const e of entry[key]??[]){quotes++;const block=item.blocks.find(b=>(b.sourceId??'notice')===e.sourceId&&b.id===e.blockId);if(!block||e.quote.trim().length<2||!block.text.includes(e.quote))issues.push(`${label}[${i}].${key}: invalid quote ${JSON.stringify(e)}`);}
    if(!entry.evidence.length)issues.push(`${label}[${i}]: empty evidence`);
    if(label==='conditions'&&entry.scope!=='unresolved'&&!entry.attributionEvidence.length)issues.push(`${label}[${i}]: empty attribution evidence`);
   }
   result.quoteCount=quotes;result.evidenceIssues=issues;
  }
 }catch(e){result.error=String(e);}
 result.elapsedMs=Math.round(performance.now()-start);
 await writeFile(new URL(item.id+'.result.json',output),JSON.stringify(result,null,2));
 const {raw,value,...summary}=result;results.push(summary);await writeFile(new URL('summary.json',output),JSON.stringify(results,null,2));
 console.log(JSON.stringify(summary));
}
console.log('Artifacts: '+output.pathname);

function scoreRouting(value, gold) {
 const key=ref=>`${ref.sourceId}:${ref.blockId}`;
 const shared=new Set(value.sharedBlocks.map(key));
 const unresolved=new Set(value.unresolvedBlocks.map(key));
 const contexts=value.positions.map(position=>new Set([...position.blocks.map(key),...shared]));
 const all=new Set([...contexts.flatMap(context=>[...context]),...unresolved]);
 const checks=[];
 for(const required of gold.positionContexts??[]) checks.push({check:`position context ${required.join(', ')}`,pass:contexts.some(context=>required.every(ref=>context.has(ref)))});
 for(const ref of gold.shared??[]) checks.push({check:`shared ${ref}`,pass:shared.has(ref)});
 for(const ref of gold.unresolved??[]) checks.push({check:`unresolved ${ref}`,pass:unresolved.has(ref)});
 for(const ref of gold.notPosition??[]) checks.push({check:`not assigned ${ref}`,pass:contexts.every(context=>!context.has(ref))});
 for(const ref of gold.retained??[]) checks.push({check:`retained ${ref}`,pass:all.has(ref)});
 if(gold.noProcurement) checks.push({check:'no procurement records',pass:value.positions.length===0&&value.sharedBlocks.length===0&&value.unresolvedBlocks.length===0});
 return checks;
}
