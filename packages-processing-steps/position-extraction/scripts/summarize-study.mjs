import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const directory=process.argv[2];if(!directory)throw new Error('Pass study output directory');
const rows=JSON.parse(await readFile(resolve(directory,'summary.json'),'utf8'));
const manifest=JSON.parse(await readFile(resolve(directory,'manifest.json'),'utf8'));
const groups=new Map();
for(const row of rows){
 const key=row.hypothesis+'/'+row.variant;
 const group=groups.get(key)??{group:key,total:0,valid:0,passed:0,wireSchemaValid:0,requiredLinks:0,foundLinks:0,leakedLinks:0,assessedForbiddenLinks:0,unmatchedPositions:0};
 const item=manifest.items.find(i=>i.hypothesis===row.hypothesis&&i.pair===row.pair&&i.variant===row.variant);
 group.total++;group.valid+=row.status==='ok';group.passed+=row.score?.passed??false;group.wireSchemaValid+=row.wireSchemaValid;
 group.requiredLinks+=item.testCase.expected.positions.reduce((n,p)=>n+p.required.length,0);
 group.foundLinks+=row.score?.foundLinks??0;group.leakedLinks+=row.score?.leakedLinks??0;group.assessedForbiddenLinks+=row.score?.assessedForbiddenLinks??0;
 group.unmatchedPositions+=row.score?.unmatchedExpectedPositions??item.testCase.expected.positions.length;
 groups.set(key,group);
}
const result={completed:rows.length,planned:manifest.items.length,groups:[...groups.values()],cases:rows.map(r=>({hypothesis:r.hypothesis,pair:r.pair,variant:r.variant,status:r.status,passed:r.score?.passed??false,found:r.score?.foundLinks??0,leaks:r.score?.leakedLinks??0}))};
await writeFile(resolve(directory,'comparison.json'),JSON.stringify(result,null,2));console.log(JSON.stringify({completed:result.completed,planned:result.planned,groups:result.groups},null,2));
