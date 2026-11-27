import {readFile,writeFile,mkdir} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {assessOpportunity} from '../../../packages-processing-steps/step-opportunity-assessment/dist/index.js';
const root=new URL('../../../',import.meta.url),dataset=new URL('packages-datasets/opportunity-evals/',root);
const split=process.argv[2]??'dev';if(!['dev','holdout','all'].includes(split))throw Error('Unknown split');
const read=async name=>(await readFile(new URL(name,dataset),'utf8')).trim().split('\n').map(JSON.parse);
const inputs=(await read('inputs.jsonl')).filter(r=>split==='all'||r.split===split),gold=(await read('gold.jsonl')).filter(r=>split==='all'||r.split===split);
assert.deepEqual(inputs.map(r=>r.id),gold.map(r=>r.id));assert.equal(new Set(inputs.map(r=>r.id)).size,inputs.length);
const results=inputs.map((row,index)=>{
 const actual=assessOpportunity(row.input),expected=gold[index].expected;
 const projection={status:actual.status,eligibility:actual.eligibility,totalKopecks:actual.totalKopecks,questions:actual.questions.map(({conditionId,reason,blocks,nextAction,impact})=>({conditionId,reason,blocks,nextAction,impact}))};
 return {id:row.id,group:row.group,correct:JSON.stringify(projection)===JSON.stringify(expected),falseReady:actual.status==='ready'&&expected.status!=='ready',expected,actual:projection};
});
const summary={split,cases:results.length,correct:results.filter(r=>r.correct).length,falseReady:results.filter(r=>r.falseReady).length,kind:'deterministic-normalized-facts',results};
const output=new URL('outputs/opportunity-evals/',root);await mkdir(output,{recursive:true});await writeFile(new URL(`rules-${split}.json`,output),JSON.stringify(summary,null,2));
console.log(JSON.stringify({split,cases:summary.cases,correct:summary.correct,falseReady:summary.falseReady}));if(results.some(r=>!r.correct))process.exitCode=1;
