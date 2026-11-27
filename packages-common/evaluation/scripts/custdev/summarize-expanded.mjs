import { readFile, writeFile } from 'node:fs/promises';
import { episode, clusterEpisodes, contractError } from './diagnostics.mjs';
const root=new URL('../../../../',import.meta.url),dir=new URL('outputs/custdev-v1/',root);
const read=async path=>JSON.parse(await readFile(new URL(path,root),'utf8'));
const manifest=await read('outputs/custdev-v1/corpus-manifest.json');
const selected=await read('outputs/custdev-v1/selected-dataset.json');
const corpus=(await readFile(new URL('corpus.jsonl',dir),'utf8')).trim().split('\n').map(JSON.parse);
const summary={manifest,models:{}};
for(const model of ['qwen3.8-flash','qwen4-max']){
 const prefix=`outputs/arrival-evals-${model}-nothink-custdev-v1-routing/`;
 let rows,cache;
 try{rows=await read(prefix+'findings.json');cache=await read(prefix+'findings-transport-cache.json');}catch(e){if(e.code==='ENOENT')continue;throw e;}
 const episodes=Object.values(cache).map(e=>({...episode(e.request,{value:e.value,error:contractError(e.request,e.value)},['yesno','choice','tags'].includes(e.request.operation)?'levanto-sage-2':model,prefix+'findings-transport-cache.json'),pipelineModel:model}));
 await writeFile(new URL(`${model}-observations.jsonl`,dir),episodes.map(e=>JSON.stringify(e)).join('\n')+'\n');
 const groups=clusterEpisodes(episodes);
 const byStage=Object.fromEntries([...new Set(episodes.map(e=>e.stage))].map(stage=>{const g=episodes.filter(e=>e.stage===stage);return[stage,{events:g.length,documents:new Set(g.map(e=>e.sourceHash)).size,rejected:g.filter(e=>e.verdict==='contract-rejected').length}]}));
 const reportRows=selected.procurements.map(p=>{
  const result=rows.find(r=>r.id===p.id),meta=corpus.find(r=>r.id===p.id);
  return{id:p.id,url:p.url,title:p.title,stratum:meta.stratum,qualityFlags:meta.qualityFlags,status:result?.status??'missing',error:result?.error??null,parsedPositions:result?.result?.positions?.length??null,routes:result?.result?.positions?.map(p=>p.route??'capability-based')??[],semanticVerdict:'unannotated'};
 });
 summary.models[model]={expected:manifest.selected,completed:rows.length,ok:rows.filter(r=>r.status==='ok').length,errors:rows.filter(r=>r.status==='error').length,transportErrors:rows.filter(r=>r.status==='error'&&/HTTP|timeout|fetch failed/.test(r.error)).length,contractErrors:rows.filter(r=>r.status==='error'&&!/HTTP|timeout|fetch failed/.test(r.error)).length,missing:reportRows.filter(r=>r.status==='missing').length,auditFlags:episodes.flatMap(e=>e.auditFlags),unknownPositions:rows.flatMap(r=>r.result?.positions??[]).filter(p=>p.route==='unknown').length,clusters:groups,byStage,byStratum:Object.fromEntries([...new Set(reportRows.map(r=>r.stratum))].map(s=>{const g=reportRows.filter(r=>r.stratum===s);return[s,{total:g.length,ok:g.filter(r=>r.status==='ok').length,errors:g.filter(r=>r.status==='error').length}]})),rows:reportRows};
}
await writeFile(new URL('expanded-summary.json',dir),JSON.stringify(summary,null,2));
const lines=['# Расширенный диагностический прогон','','Успешное исполнение не означает семантически правильный разбор. Данные не имеют независимой разметки.','',`Прочитано уникальных документов: ${manifest.uniqueReadable}; тестируются ${manifest.selected}; нетронутый holdout: ${manifest.splitCounts.holdout}.`,'','| Модель | Завершено | Без отказа | Контракт | Транспорт | Пропуски |','|---|---:|---:|---:|---:|---:|'];
for(const [m,s]of Object.entries(summary.models))lines.push(`| ${m} | ${s.completed}/${s.expected} | ${s.ok} | ${s.contractErrors} | ${s.transportErrors} | ${s.missing} |`);
for(const[m,s]of Object.entries(summary.models)){lines.push('',`## ${m}`,'',...s.clusters.map(c=>`- ${c.cluster}: ${c.events} событий, ${c.uniqueDocuments} документов.`),'',...s.rows.filter(r=>r.error).map(r=>`- [${r.title}](${r.url}): ${r.error}; признаки качества источника: ${r.qualityFlags.join(', ')||'нет отмеченных'}.`));}
await writeFile(new URL('expanded-report.md',dir),lines.join('\n')+'\n');
console.log(JSON.stringify(Object.fromEntries(Object.entries(summary.models).map(([m,s])=>[m,{completed:s.completed,total:s.expected,ok:s.ok,errors:s.errors,missing:s.missing}]))));
