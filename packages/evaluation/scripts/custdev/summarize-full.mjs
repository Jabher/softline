import {readFile,writeFile} from 'node:fs/promises';
const root=new URL('../../../../',import.meta.url),dir=new URL('outputs/custdev-source-v2/',root);
const dataset=JSON.parse(await readFile(new URL('dataset.json',dir),'utf8')).procurements;
const old=JSON.parse(await readFile(new URL('outputs/custdev-v1/expanded-summary.json',root),'utf8'));
const summary={input:'100 fixed development documents; normalized source v2; baseline prompts; thinking disabled',semanticAccuracy:'not independently annotated',models:{}};
for(const model of ['qwen3.8-flash','qwen4-max']){
 const rows=JSON.parse(await readFile(new URL(`outputs/arrival-evals-${model}-nothink-source-v2-routing/findings.json`,root),'utf8'));
 if(new Set(rows.map(r=>r.id)).size!==rows.length||rows.some(r=>!dataset.some(d=>d.id===r.id)))throw new Error('Duplicate/unexpected result ID');
 const transport=r=>r.status==='error'&&/HTTP|fetch failed|timeout|aborted/i.test(r.error);
 const byError={};for(const r of rows.filter(r=>r.status==='error'))byError[r.error]=(byError[r.error]??0)+1;
 const modelSummary={expected:dataset.length,completed:rows.length,ok:rows.filter(r=>r.status==='ok').length,transportErrors:rows.filter(transport).length,contractErrors:rows.filter(r=>r.status==='error'&&!transport(r)).length,oldOk:old.models[model].ok,byError,rows:rows.map(r=>({id:r.id,status:r.status,error:r.error??null,sourceItems:dataset.find(d=>d.id===r.id).items.length,parsedPositions:r.result?.positions?.length??null,ms:r.ms})),byStratum:{}};
 modelSummary.positionCountDisagreements=modelSummary.rows.filter(r=>r.status==='ok'&&r.sourceItems>0&&r.parsedPositions!==r.sourceItems).map(r=>({id:r.id,source:r.sourceItems,parsed:r.parsedPositions}));
 for(const [name,predicate] of [['1',n=>n===1],['2–5',n=>n>=2&&n<=5],['6+',n=>n>=6]]){const group=dataset.filter(d=>predicate(d.items.length)),results=rows.filter(r=>group.some(d=>d.id===r.id));modelSummary.byStratum[name]={expected:group.length,completed:results.length,ok:results.filter(r=>r.status==='ok').length,transport:results.filter(transport).length};}
 summary.models[model]=modelSummary;
}
await writeFile(new URL('full-summary.json',dir),JSON.stringify(summary,null,2));
const lines=['# Полный прогон после исправления источника','','Статус ok — завершение исполнения, не семантическая точность. Промпты baseline; thinking выключен. Предыдущие и новые прогоны выполнены в разное время; доступность провайдеров не зафиксирована.','','| Модель | Обработано | Без отказа | Контракт | Транспорт | Раньше без отказа |','|---|---:|---:|---:|---:|---:|'];
for(const [model,s] of Object.entries(summary.models))lines.push(`| ${model} | ${s.completed}/${s.expected} | ${s.ok} | ${s.contractErrors} | ${s.transportErrors} | ${s.oldOk}/100 |`);
for(const [model,s] of Object.entries(summary.models)){lines.push('',`## ${model}`,'',...Object.entries(s.byError).map(([e,n])=>`- ${e}: ${n}`),'',...Object.entries(s.byStratum).map(([name,g])=>`- ${name} исходных позиций: ${g.ok} без отказа / ${g.completed} обработано из ${g.expected}; транспорт ${g.transport}.`));}
for(const [model,s] of Object.entries(summary.models))lines.push('',`${model}: различается число позиций у ${s.positionCountDisagreements.length} успешно исполненных закупок с непустым исходным списком. Это сигнал для проверки, не независимая разметка.`,...s.positionCountDisagreements.map(r=>`- ${r.id}: источник ${r.source}, модель ${r.parsed}.`));
lines.push('','Непрочитанные ТЗ, правильность идентичности ПО и полнота требований требуют отдельной разметки. Транспортные отказы включены в общий знаменатель и выделены отдельно.');
await writeFile(new URL('full-report.md',dir),lines.join('\n')+'\n');
console.log(JSON.stringify(Object.fromEntries(Object.entries(summary.models).map(([m,s])=>[m,{completed:s.completed,ok:s.ok,transport:s.transportErrors,contract:s.contractErrors}]))));
