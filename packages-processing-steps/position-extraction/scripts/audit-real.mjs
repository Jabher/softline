import {readFile,writeFile,readdir} from 'node:fs/promises';
const directory=process.argv[2];if(!directory)throw Error('Pass Sage real-study output directory');
const rows=[];const checks=[];let calls=0,ms=0,billedTokens=0;
for(const name of await readdir(directory)){
 if(!/^real-\d+\.json$/.test(name))continue;
 const a=JSON.parse(await readFile(`${directory}/${name}`,'utf8'));const r=a.results[0];const x=r.extraction;
 for(const c of a.calls){calls++;ms+=c.ms??0;billedTokens+=c.response?.meta?.usage?.billed_input_tokens??c.response?.usage?.billed_input_tokens??0;}
 rows.push({id:a.testCase.id,title:a.testCase.provenance.title,status:r.status,error:r.error??null,positions:a.registry.length,sourceItems:a.testCase.provenance.sourceItems.length,duplicateNames:a.registry.length-new Set(a.registry.map(p=>p.name)).size,unassigned:x?.unassignedBlocks.map(b=>b.blockId),unresolved:x?.unresolvedBlocks.map(b=>b.blockId),shared:x?.sharedBlocks.map(b=>b.blockId),emptyPositions:x?.positions.filter(p=>!p.blocks.length).length});
 // These four cases have distinct, explicit source rows; this checks row preservation, not every condition.
 if(!['real-01','real-05','real-06','real-16'].includes(a.testCase.id)||!x)continue;
 for(const [i,item] of a.testCase.provenance.sourceItems.entries()){
  const p=x.positions.find(p=>p.name===item.name);const context=p?[...p.blocks,...x.sharedBlocks]:[];
  checks.push({caseId:a.testCase.id,item:item.name,matched:!!p,ownRowPresent:context.some(b=>b.blockId===`item-${i}`),foreignRows:context.filter(b=>/^item-\d+$/.test(b.blockId)&&b.blockId!==`item-${i}`).map(b=>b.blockId),combinedContextPresent:context.some(b=>b.blockId==='context')});
 }
}
const report={label:'Observational audit; not a gold accuracy benchmark',cases:rows.length,calls,ms,billedTokens,rows,explicitRowChecks:checks};
await writeFile(`${directory}/real-audit.json`,JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
