import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {scorePredictions} from './contract.mjs';
const dir=new URL('./',import.meta.url);
const split=process.argv.find(a=>a.startsWith('--split='))?.slice(8)??'dev';
const predictionsPath=process.argv.find(a=>a.startsWith('--predictions='))?.slice(14);
const readLines=async file=>(await readFile(file,'utf8')).trim().split('\n').filter(Boolean).map(JSON.parse);
const corpus={inputs:await readLines(new URL('inputs.jsonl',dir)),gold:await readLines(new URL('gold.jsonl',dir)),catalog:JSON.parse(await readFile(new URL('catalog.json',dir),'utf8'))};
// No implicit baseline, name substring matcher, or gold-fed model adapter.
const predictions=predictionsPath?await readLines(resolve(predictionsPath)):[];
const score=scorePredictions(corpus,predictions,split);
const output=new URL('../../outputs/named-product-evals/',dir);await mkdir(output,{recursive:true});
const report={...score,predictionsProvided:Boolean(predictionsPath),inputsSha256:createHash('sha256').update(JSON.stringify(corpus.inputs)).digest('hex'),catalogSha256:createHash('sha256').update(JSON.stringify(corpus.catalog)).digest('hex')};
await writeFile(new URL(`acceptance-${split}.json`,output),JSON.stringify(report,null,2));
console.log(JSON.stringify({...report,rows:undefined},null,2));
if(score.correct!==score.total)process.exitCode=1;
