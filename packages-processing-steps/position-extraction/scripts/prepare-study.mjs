import { readFile, writeFile } from 'node:fs/promises';
const baseline = JSON.parse(await readFile(new URL('../fixtures/cases.json', import.meta.url), 'utf8'));
const study = [];
for (const testCase of baseline) for (const variant of ['baseline', 'min-items']) study.push({ hypothesis: 'H1', pair: testCase.id, variant, testCase });
const ref = blockId => ({ sourceId: 'notice', blockId });
function makeCase(id, blocks, positions) {
  return { id, split: 'regression', note: 'Controlled study: equivalent meaning within each family; authored before calls.',
    input: { id, revision: 'controlled-v1', sourceCoverage: {status:'complete'}, blocks: blocks.map(([blockId,text])=>({...ref(blockId),text})) },
    expected: {positions:positions.map(([name,anchor,required,forbidden])=>({nameIncludes:name,anchor:ref(anchor),required:required.map(ref),forbidden:forbidden.map(ref)})),shared:[],unresolved:[],forbiddenAssignments:[],noProcurement:false} };
}
for(const [family,names,rows] of [
 ['licenses',['ОС Альфа','Антивирус Бета'],[['1','ОС Альфа','10','12'],['2','Антивирус Бета','50','36']]],
 ['renewals',['Редактор Лира','СУБД Сигма'],[['1','Редактор Лира','25','6'],['2','СУБД Сигма','4','24']]],
 ['identical',['Бета Standard','Бета Enterprise'],[['1','Бета Standard','5','12'],['2','Бета Enterprise','80','36']]],
]) {
 const header='Позиция; продукт; количество лицензий; срок, месяцев.';
 for(const variant of ['separate','repeated-header','html-table']) {
  const repeated=variant==='repeated-header';
  const blocks=[['h',header],...rows.map((row,i)=>['r'+(i+1),(repeated?header+'\n':'')+row.join('; ')])];
  const positions=names.map((name,i)=>[name,'r'+(i+1),repeated?['r'+(i+1)]:['h','r'+(i+1)],['r'+(2-i)]]);
  const testCase=makeCase('table-'+family+'-'+variant,blocks,positions);
  study.push({hypothesis:'H2',pair:family,variant,testCase,table:{headers:header.split('; '),rows}});
 }
}
const families=[
 {id:'support',first:'Для позиции 1 поддержка не требуется.',second:'Для позиции 2 поддержка 24x7 обязательна.',combined:'Для позиции 2 поддержка 24x7 обязательна. Для позиции 1 поддержка не требуется.'},
 {id:'exception',first:'Для позиции 1 срок лицензии 12 месяцев.',second:'Для позиции 2 срок лицензии 36 месяцев.',combined:'Для всех позиций срок лицензии 12 месяцев, за исключением позиции 2: для неё срок лицензии 36 месяцев.'},
 {id:'both-positive',first:'Для позиции 1 требуется журналирование.',second:'Для позиции 2 требуется журналирование.',combined:'Для всех позиций требуется журналирование.'},
];
for(const family of families) for(const variant of ['combined','split','reversed','swapped-labels']) {
 const swapped=variant==='swapped-labels';
 const swap=text=>swapped?text.replace(/позиции 1/g,'позиции X').replace(/позиции 2/g,'позиции 1').replace(/позиции X/g,'позиции 2'):text;
 const blocks=[['p1',`Позиция ${swapped?2:1}: ОС Альфа.`],['p2',`Позиция ${swapped?1:2}: Антивирус Бета.`]];
 if(variant==='split') blocks.push(['c1',family.first],['c2',family.second]);
 else blocks.push(['c',swap(variant==='reversed'?family.first+' '+family.second:family.combined)]);
 // Reversing the exception also expands its quantifier, so keep this arm diagnostic, not an order-only contrast.
 const positions=[['ОС Альфа','p1',['p1',variant==='split'?'c1':'c'],['p2',...(variant==='split'?['c2']:[])]],['Антивирус Бета','p2',['p2',variant==='split'?'c2':'c'],['p1',...(variant==='split'?['c1']:[])]]];
 const testCase=makeCase(family.id+'-'+variant,blocks,positions);
 study.push({hypothesis:'H3',pair:family.id,variant,testCase});
}
await writeFile(new URL('../fixtures/controlled-study.json',import.meta.url),JSON.stringify(study,null,2)+'\n');
console.log(`${study.length} predeclared calls`);
