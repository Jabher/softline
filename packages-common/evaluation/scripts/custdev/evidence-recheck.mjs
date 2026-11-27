import { readFile, writeFile } from 'node:fs/promises';
import { completeStructuredModel } from '../../../../packages-pipeline/workflows/dist/structured-model.js';
import { extractionSchema } from '../../../../packages-pipeline/workflows/dist/contracts.js';
import { contractError } from './diagnostics.mjs';
const dir=new URL('../../../../outputs/custdev-v1/',import.meta.url);
const experiment=JSON.parse(await readFile(new URL('evidence-ablation.json',dir),'utf8'));
function currentError(request,value){
 if(request.operation==='extraction'&&!extractionSchema.safeParse(value).success)return 'Invalid extraction evidence/schema';
 return contractError(request,value);
}
const rescore=process.argv.includes('--rescore');
let cursor=0;const rows=rescore?JSON.parse(await readFile(new URL('evidence-paired-recheck.json',dir),'utf8')).rows:[];
if (!rescore) await Promise.all(Array.from({length:3},async()=>{while(cursor<experiment.rows.length){
 const original=experiment.rows[cursor++],row={...original};
 row.variantError=row.variant===undefined?row.variantError:currentError(row.request,row.variant);
 try{
  const response=await completeStructuredModel(row.request,{apiKey:process.env.QWEN_TOKEN,endpoint:process.env.QWEN_ENDPOINT,model:row.model,enableThinking:false,promptProfile:'baseline-v1'});
  row.freshBaseline=response.value;row.freshBaselineError=currentError(row.request,response.value);row.freshUsage=response.response.usage;
 }catch(error){row.freshBaselineError=error.message;}
 rows.push(row);console.log(JSON.stringify({completed:rows.length,total:experiment.rows.length,model:row.model,error:row.freshBaselineError}));
}}));
const transportError=error=>typeof error==='string'&&/HTTP|timeout|fetch failed|aborted/i.test(error);
const summary=Object.fromEntries(['qwen3.8-flash','qwen4-max'].map(model=>{const r=rows.filter(r=>r.model===model);return[model,{n:r.length,transportErrors:r.filter(r=>transportError(r.freshBaselineError)||transportError(r.variantError)).length,pairedWithoutTransport:r.filter(r=>!transportError(r.freshBaselineError)&&!transportError(r.variantError)).length,oldFailures:r.filter(r=>!r.control).length,freshBaselinePass:r.filter(r=>!r.freshBaselineError).length,variantPass:r.filter(r=>!r.variantError).length,variantOnlyPass:r.filter(r=>r.freshBaselineError&&!transportError(r.freshBaselineError)&&!r.variantError).length,baselineOnlyPass:r.filter(r=>!r.freshBaselineError&&r.variantError&&!transportError(r.variantError)).length,controlRegressions:r.filter(r=>r.control&&r.variantError).length,emptying:r.filter(r=>r.emptying).length,payloadChanges:r.filter(r=>r.samePayload===false).length}]}));
await writeFile(new URL('evidence-paired-recheck.json',dir),JSON.stringify({contractVersion:'nonblank-evidence-v2',limitation:'Historical failure-enriched selection; fresh baseline run after variant, not interleaved; one trial per arm; no independent semantic gold',summary,rows},null,2));console.log(JSON.stringify(summary));
