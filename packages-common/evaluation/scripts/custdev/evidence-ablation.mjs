import { readFile, writeFile } from 'node:fs/promises';
import { completeStructuredModel } from '../../../../packages-pipeline/workflows/dist/structured-model.js';
import { extractionSchema } from '../../../../packages-pipeline/workflows/dist/contracts.js';
import { contractError, hash } from './diagnostics.mjs';
const root=new URL('../../../../',import.meta.url),dir=new URL('outputs/custdev-v1/',root);
const rows=[];
for(const model of ['qwen3.8-flash','qwen4-max']){
 const cache=JSON.parse(await readFile(new URL(`outputs/arrival-evals-${model}-nothink-custdev-v1-routing/findings-transport-cache.json`,root),'utf8'));
 const candidates=Object.values(cache).filter(e=>e.request.operation!=='yesno').sort((a,b)=>hash(a.request).localeCompare(hash(b.request)));
 const failures=candidates.filter(e=>/quote absent/.test(contractError(e.request,e.value)??''));
 const controls=candidates.filter(e=>!contractError(e.request,e.value)&&((e.request.operation==='extraction'&&e.value.value!==null)||(e.request.operation==='position'&&e.value.length>0)||(e.request.operation==='discover'&&e.value.kind==='requirement')));
 // One event per source within each stratum avoids repeatedly sampling one long lot.
 const unique=items=>[...new Map(items.map(e=>[e.request.context.text,e])).values()];
 const selected=[...unique(failures).slice(0,20).map(e=>({...e,control:false})),...unique(controls).slice(0,10).map(e=>({...e,control:true}))];
 let cursor=0;
 await Promise.all(Array.from({length:3},async()=>{while(cursor<selected.length){const entry=selected[cursor++];
  const baselineError=contractError(entry.request,entry.value);
  const row={id:hash([model,entry.request]),model,control:entry.control,request:entry.request,baseline:entry.value,baselineError};
  try{
   const result=await completeStructuredModel(entry.request,{apiKey:process.env.QWEN_TOKEN,endpoint:process.env.QWEN_ENDPOINT,model,enableThinking:false,promptProfile:'literal-evidence-v2'});
   row.variant=result.value;row.variantError=entry.request.operation==='extraction'&&!extractionSchema.safeParse(result.value).success?'Invalid extraction evidence/schema':contractError(entry.request,result.value);row.usage=result.response.usage;
   const withoutQuotes=v=>JSON.parse(JSON.stringify(v,(key,value)=>key==='quote'?undefined:value));
   row.samePayload=JSON.stringify(withoutQuotes(entry.value))===JSON.stringify(withoutQuotes(result.value));
   row.emptying=entry.request.operation==='extraction'?entry.value.value!==null&&result.value.value===null:entry.request.operation==='discover'?entry.value.kind==='requirement'&&result.value.kind==='done':entry.request.operation==='position'?entry.value.length>0&&result.value.length===0:false;
  }catch(error){row.variantError=error.message;}
  rows.push(row);console.log(JSON.stringify({model,completed:rows.length,control:row.control,error:row.variantError??null}));
 }}));
 await writeFile(new URL('evidence-ablation.json',dir),JSON.stringify({profile:'literal-evidence-v2',scope:'selected previously observed failures and nonempty controls; not accuracy or fresh holdout',rows},null,2));
}
for(const model of ['qwen3.8-flash','qwen4-max']){const r=rows.filter(r=>r.model===model);console.log(JSON.stringify({model,n:r.length,failures:r.filter(r=>!r.control).length,recovered:r.filter(r=>!r.control&&!r.variantError).length,controls:r.filter(r=>r.control).length,controlRegressions:r.filter(r=>r.control&&r.variantError).length,emptying:r.filter(r=>r.emptying).length,payloadChanges:r.filter(r=>r.samePayload===false).length}));}
