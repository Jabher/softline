import {readFile,writeFile,readdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {evalCaseSchema,scoreExtraction} from '../dist/evaluation.js';
const directory=process.argv[2];if(!directory)throw Error('Pass attribution output directory');
const summaries=[];const groups=new Map();
for(const name of await readdir(directory)){
 if(!name.endsWith('.json')||['manifest.json','summary.json','comparison.json'].includes(name))continue;
 const artifact=JSON.parse(await readFile(resolve(directory,name),'utf8'));
 if(!artifact.testCase||!artifact.results)continue;
 const testCase=evalCaseSchema.parse(artifact.testCase);
 for(const result of artifact.results){
  // Secondary diagnostic only: source text in shared context is available to each position.
  const effectiveContextScore=result.status==='ok'?scoreExtraction(testCase,{...result.extraction,positions:result.extraction.positions.map(p=>({...p,blocks:[...p.blocks,...result.extraction.sharedBlocks]}))}):null;
  const {extraction,...summary}=result;summaries.push({id:testCase.id,...summary,effectiveContextScore});
  const g=groups.get(result.profile)??{profile:result.profile,cases:0,valid:0,passed:0,effectiveContextPassed:0,requiredLinks:0,foundLinks:0,leakedLinks:0,assessedForbiddenLinks:0,sharedRequired:0,sharedFound:0,unresolvedRequired:0,unresolvedFound:0,calls:0,totalMs:0,usage:{}};
  g.cases++;g.valid+=result.status==='ok';g.passed+=result.score?.passed??false;g.effectiveContextPassed+=effectiveContextScore?.passed??false;
  g.requiredLinks+=testCase.expected.positions.reduce((sum,p)=>sum+p.required.length,0);g.foundLinks+=result.score?.foundLinks??0;g.leakedLinks+=result.score?.leakedLinks??0;g.assessedForbiddenLinks+=result.score?.assessedForbiddenLinks??0;
  g.sharedRequired+=testCase.expected.shared.length;g.sharedFound+=result.score?.sharedFound??0;g.unresolvedRequired+=testCase.expected.unresolved.length;g.unresolvedFound+=result.score?.unresolvedFound??0;
  for(const call of artifact.calls.filter(c=>c.profile===result.profile)){
   g.calls++;g.totalMs+=call.ms??0;
   const usage=call.response?.usage??call.response?.meta?.usage??{};
   for(const [key,value] of Object.entries(usage))if(typeof value==='number')g.usage[key]=(g.usage[key]??0)+value;
  }
  groups.set(result.profile,g);
 }
}
const result={groups:[...groups.values()],cases:summaries};
await writeFile(resolve(directory,'comparison.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result.groups,null,2));
