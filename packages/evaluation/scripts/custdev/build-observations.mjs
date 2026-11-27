import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { episode, clusterEpisodes } from './diagnostics.mjs';
const root=new URL('../../../../',import.meta.url), output=new URL('outputs/custdev-v1/',root);
await mkdir(output,{recursive:true});
const corpus=JSON.parse(await readFile(new URL('outputs/qwen-comparison/requests.json',root),'utf8'));
const observations=[];
for(const model of ['qwen3.8-flash-nothink','qwen4-max-nothink']){
 const path=`outputs/qwen-comparison/${model}.json`;
 const report=JSON.parse(await readFile(new URL(path,root),'utf8'));
 for(const c of corpus){const row=report.rows.find(r=>r.id===c.id);if(!row)continue;observations.push(episode(c.request,row,model,path));
  if(model==='qwen3.8-flash-nothink')observations.push(episode(c.request,{value:c.baselineValue,error:row.baselineError},'gigachat','outputs/qwen-comparison/requests.json'));
 }
}
await writeFile(new URL('observations.jsonl',output),observations.map(o=>JSON.stringify(o)).join('\n')+'\n');
const clusters=clusterEpisodes(observations);
await writeFile(new URL('clusters.json',output),JSON.stringify(clusters,null,2));
// Failures plus successful controls; self-report is sampled, not requested for every call.
const chosen=[];
for(const model of ['qwen3.8-flash-nothink','qwen4-max-nothink']){
 const own=observations.filter(o=>o.model===model);
 for(const cluster of [...new Set(own.filter(o=>o.cluster!=='passed-contract').map(o=>o.cluster))])chosen.push(...own.filter(o=>o.cluster===cluster).slice(0,2));
 chosen.push(...own.filter(o=>o.cluster==='passed-contract'&&o.stage==='position-count').slice(0,2));
}
await writeFile(new URL('postmortem-sample.json',output),JSON.stringify(chosen,null,2));
console.log(JSON.stringify({observations:observations.length,sampled:chosen.length,clusters}));
