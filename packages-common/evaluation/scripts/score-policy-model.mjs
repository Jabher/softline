import {readFile,writeFile} from 'node:fs/promises';
const root=new URL('../../../',import.meta.url),out=new URL('outputs/opportunity-evals/',root);
const gold=(await readFile(new URL('packages-datasets/opportunity-evals/policy-gold.jsonl',root),'utf8')).trim().split('\n').map(JSON.parse);
const run=JSON.parse(await readFile(new URL('policy-results.json',out),'utf8'));
const results=gold.map(g=>{const result=run.results.find(r=>r.id===g.id);const assignments=g.assignments.map(a=>{const alternatives=result?.value?.alternatives;const actual=!alternatives?null:alternatives.some(group=>group.every(p=>Object.hasOwn(a.facts,p.fact)&&a.facts[p.fact]===p.required))?'pass':'fail';return{...a,actual,correct:!result?.error&&actual===a.expected};});return{id:g.id,error:result?.error??null,correct:assignments.every(a=>a.correct),assignments};});
const summary={cases:results.length,correct:results.filter(r=>r.correct).length,technicalErrors:results.filter(r=>r.error).length,results};await writeFile(new URL('policy-summary.json',out),JSON.stringify(summary,null,2));console.log(JSON.stringify({cases:summary.cases,correct:summary.correct,technicalErrors:summary.technicalErrors}));
