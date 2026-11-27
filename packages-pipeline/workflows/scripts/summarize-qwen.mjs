import { readFile, writeFile } from 'node:fs/promises';
const dir = new URL('../../../outputs/qwen-comparison/', import.meta.url);
const read = async name => JSON.parse(await readFile(new URL(name, dir), 'utf8'));
const corpus = await read('requests.json');
const inputs = (await readFile(new URL('../../../packages-datasets/named-product-evals/inputs.jsonl', import.meta.url), 'utf8')).trim().split('\n').map(JSON.parse);
const countCases = corpus.filter(c => c.request.operation === 'extraction' && c.request.type === 'integer' && c.request.question.startsWith('Сколько отдельных') && inputs.some(i => i.document.text === c.request.context.text));
const expectedCount = text => ['multiple-lines','mixed-functional','mixed-hardware'].includes(inputs.find(i => i.document.text === text).id) ? 2 : 1;
const percentile = (values, p) => [...values].sort((a,b)=>a-b)[Math.max(0, Math.ceil(values.length*p)-1)] ?? null;
const summaries = {};
let baselineRows;
for (const model of ['qwen3.8-flash','qwen4-max','qwen3.8-flash-nothink','qwen4-max-nothink']) {
 let report;
 try { report = await read(`${model}.json`); } catch (e) { if (e.code === 'ENOENT') continue; throw e; }
 if (!baselineRows || report.rows.length > baselineRows.length) baselineRows = report.rows;
 const rows = report.rows;
 const errors = Object.fromEntries([...new Set(rows.filter(r=>r.error).map(r=>r.error))].map(e=>[e,rows.filter(r=>r.error===e).length]));
 const counts = countCases.map(c => ({ id: inputs.find(i=>i.document.text===c.request.context.text).id, expected: expectedCount(c.request.context.text), observed: rows.some(r=>r.id===c.id), value: rows.find(r=>r.id===c.id)?.value?.value }));
 let workflow = null;
 try {
   const found = JSON.parse(await readFile(new URL(`../../../outputs/arrival-evals-${model}-routing/findings.json`,import.meta.url),'utf8'));
   const positions=found.flatMap(r=>r.result?.positions??[]);
   workflow={total:found.length,ok:found.filter(r=>r.status==='ok').length,errors:found.filter(r=>r.status!=='ok').map(r=>({id:r.id,error:r.error})), positions:positions.length, named:positions.filter(p=>p.route==='named-product').length, unknown:positions.filter(p=>p.route==='unknown').length};
 } catch(e){if(e.code!=='ENOENT')throw e;}
 let named = null;
 try {
   const report = JSON.parse(await readFile(new URL(`../../../outputs/arrival-evals-${model}-routing/summary.json`, import.meta.url), 'utf8'));
   const g = report.groups.named;
   if (g) named = { completed: g.documents, ok: g.ok, errors: g.errors.length, routeCorrect: g.routing.correct, total: g.routing.total };
 } catch(e){if(e.code!=='ENOENT')throw e;}
 summaries[model]={named,completed:rows.length,total:corpus.length,passed:rows.filter(r=>!r.error).length,errors,p50ms:percentile(rows.map(r=>r.ms),.5),p95ms:percentile(rows.map(r=>r.ms),.95),inputTokens:rows.reduce((n,r)=>n+(r.usage?.prompt_tokens??0),0),outputTokens:rows.reduce((n,r)=>n+(r.usage?.completion_tokens??0),0),counts:{total:counts.length,tested:counts.filter(c=>c.observed).length,correct:counts.filter(c=>c.value===c.expected).length,failures:counts.filter(c=>c.observed&&c.value!==c.expected)},workflow};
}
const baselineErrors=baselineRows?.filter(r=>r.baselineError)??[];
const baselineCounts=countCases.filter(c=>{
  const row=baselineRows?.find(r=>r.id===c.id);
  const quote=c.baselineValue?.quote;
  return !row?.baselineError && typeof quote==='string' && quote.trim().length>0 && c.request.context.text.includes(quote) && c.baselineValue?.value===expectedCount(c.request.context.text);
}).length;
const summary={note:'Fixed 274-call corpus, identical prompts/schema. Passing means shape/evidence validation, not complete semantic correctness. Counts measured separately against 69 explicit fixture positions. Latencies include provider load and exclude cache-hit time.',baseline:{total:baselineRows?.length,passed:(baselineRows?.length??0)-baselineErrors.length,counts:{correct:baselineCounts,total:countCases.length}},models:summaries};
await writeFile(new URL('summary.json',dir),JSON.stringify(summary,null,2));
const lines=['# Сравнение Qwen и GigaChat','',summary.note,'','| Модель | Пройдено проверок | Позиции: верный счётчик | p50 / p95, с | Реальные закупки: выполнены |','|---|---:|---:|---:|---:|',`| GigaChat (сохранённые ответы) | ${summary.baseline.passed}/${summary.baseline.total} | ${baselineCounts}/${countCases.length} | — | 11/21 |`];
for(const [model,s]of Object.entries(summaries))lines.push(`| ${model} | ${s.passed}/${s.completed}${s.completed<s.total?' (неполный)':''} | ${s.counts.correct}/${s.counts.tested} | ${(s.p50ms/1000).toFixed(1)} / ${(s.p95ms/1000).toFixed(1)} | ${s.workflow?s.workflow.ok+'/'+s.workflow.total:'—'} |`);
for(const [model,s]of Object.entries(summaries))lines.push('',`## ${model}`,'',`Ошибки: ${JSON.stringify(s.errors)}`,'',`Неверный счётчик: ${s.counts.failures.map(c=>c.id+': '+JSON.stringify(c.value)+' вместо '+c.expected).join('; ') || 'нет'}.`);
await writeFile(new URL('report.md',dir),lines.join('\n')+'\n');
console.log(JSON.stringify({baseline:summary.baseline,models:Object.fromEntries(Object.entries(summaries).map(([k,v])=>[k,{completed:v.completed,passed:v.passed,errors:v.errors,p50ms:v.p50ms,p95ms:v.p95ms,countCorrect:v.counts.correct,countTested:v.counts.tested,workflow:v.workflow}]))}));
