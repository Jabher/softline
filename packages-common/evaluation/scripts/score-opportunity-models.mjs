import {readFile,writeFile} from 'node:fs/promises';
const root=new URL('../../../',import.meta.url),output=new URL('outputs/opportunity-evals/',root);
const gold=(await readFile(new URL('packages-datasets/opportunity-evals/gold.jsonl',root),'utf8')).trim().split('\n').map(JSON.parse);
const provider=process.argv[2]??'model';if(!['model','sage'].includes(provider))throw Error('Unknown provider');
const run=JSON.parse(await readFile(new URL(`${provider}-results.json`,output),'utf8'));
const ids=new Set();const cases=run.results.map(r=>{if(ids.has(r.id))throw Error('Duplicate result');ids.add(r.id);const g=gold.find(g=>g.id===r.id);if(!g||g.split!=='dev')throw Error('Unknown or heldout result');return{id:r.id,error:r.error??null,expected:g.expected.eligibility,actual:r.value?.status??null,correct:!r.error&&g.expected.eligibility===r.value?.status,falsePass:!r.error&&r.value?.status==='pass'&&g.expected.eligibility!=='pass'};});
const summary={model:run.model,cases:cases.length,correct:cases.filter(c=>c.correct).length,falsePass:cases.filter(c=>c.falsePass).length,technicalErrors:cases.filter(c=>c.error).length,results:cases};await writeFile(new URL(`${provider}-summary.json`,output),JSON.stringify(summary,null,2));console.log(JSON.stringify(summary,null,2));
