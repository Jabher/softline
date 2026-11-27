import {readFile,writeFile} from 'node:fs/promises';
const directory=process.argv[2];if(!directory)throw Error('Pass real registry output directory');
const summaries=JSON.parse(await readFile(`${directory}/summary.json`,'utf8'));
const review=JSON.parse(await readFile(new URL('../fixtures/real-review.json',import.meta.url),'utf8'));
const checks=review.checks.map(check=>{
 const result=summaries.find(r=>r.id===check.id);const names=result?.names??[];
 const missingTerms=check.terms.filter(term=>!names.some(name=>name.toLowerCase().includes(term.toLowerCase())));
 return {id:check.id,expectedCount:check.count,actualCount:names.length,missingTerms,passed:result?.status==='ok'&&names.length===check.count&&!missingTerms.length};
});
const report={label:review.label,cases:summaries.length,valid:summaries.filter(r=>r.status==='ok').length,passedChecks:checks.filter(c=>c.passed).length,checks};
await writeFile(`${directory}/review.json`,JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
