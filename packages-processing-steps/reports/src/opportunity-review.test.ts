import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Readable} from 'node:stream';
import ExcelJS from 'exceljs';
import {opportunityInputSchema} from '@forge/domain';
import {assessOpportunity} from '@forge/step-opportunity-assessment';
import {generateOpportunityReview,importOpportunityReview} from './opportunity-review.js';
function input(){const row=JSON.parse(readFileSync(new URL('../../../packages-datasets/opportunity-evals/inputs.jsonl',import.meta.url),'utf8').split('\n')[0]);const result=opportunityInputSchema.parse(row.input);result.facts=[];return result;}
test('XLSX review roundtrip preserves unknown price, evidence and stable identities',async()=>{
 const source=input(),before=assessOpportunity(source),book=new ExcelJS.Workbook();
 await book.xlsx.read(Readable.from([await generateOpportunityReview([before])]));
 const summary=book.getWorksheet('Готовность КП'),sheet=book.getWorksheet('Уточнения');assert(summary&&sheet);
 assert.equal(summary.getCell('D2').value,null);assert.equal(sheet.getCell('F2').value,'missing-evidence');
 sheet.getCell('J2').value='Подтвердить';sheet.getCell('K2').value='facts';sheet.getCell('L2').value=source.documents[1].text;
 const bytes=new Uint8Array(await book.xlsx.writeBuffer());
 const imported=await importOpportunityReview(bytes,[before],'manager@example.test','2026-11-26T12:00:00Z');assert.deepEqual(imported.conflicts,[]);
 assert.equal(assessOpportunity(source,imported.resolutions).status,'ready');
 const repeated=await importOpportunityReview(bytes,[before],'manager@example.test','2026-11-26T13:00:00Z');assert.equal(repeated.resolutions[0].id,imported.resolutions[0].id);
 source.revision='r2';const stale=await importOpportunityReview(bytes,[assessOpportunity(source)],'manager@example.test','2026-11-26T13:00:00Z');assert.equal(stale.conflicts[0].reason,'stale-revision');assert.deepEqual(stale.resolutions,[]);
 source.revision='r1';if(source.rule.kind!=='condition')throw Error();source.rule.condition.expected='retail';const edited=await importOpportunityReview(bytes,[assessOpportunity(source)],'manager','2026-11-26T13:00:00Z');assert.equal(edited.conflicts[0].reason,'stale-input');
});
test('unsupported evidence, formula answers and altered IDs cannot authorize a proposal',async()=>{
 const source=input(),current=assessOpportunity(source),book=new ExcelJS.Workbook();await book.xlsx.read(Readable.from([await generateOpportunityReview([current])]));const sheet=book.getWorksheet('Уточнения');assert(sheet);
 sheet.getCell('J2').value='Подтвердить';
 let imported=await importOpportunityReview(new Uint8Array(await book.xlsx.writeBuffer()),[current],'manager','2026-11-26T12:00:00Z');assert.equal(imported.conflicts[0].reason,'missing-evidence-or-comment');
 sheet.getCell('K2').value='facts';sheet.getCell('L2').value='invented';imported=await importOpportunityReview(new Uint8Array(await book.xlsx.writeBuffer()),[current],'manager','2026-11-26T12:00:00Z');assert.throws(()=>assessOpportunity(source,imported.resolutions),/Evidence absent/);
 sheet.getCell('A2').value='another';imported=await importOpportunityReview(new Uint8Array(await book.xlsx.writeBuffer()),[current],'manager','2026-11-26T12:00:00Z');assert.equal(imported.conflicts[0].reason,'unknown-condition');
 sheet.getCell('J2').value={formula:'"Подтвердить"',result:'Подтвердить'};
 const bytes=new Uint8Array(await book.xlsx.writeBuffer());await assert.rejects(()=>importOpportunityReview(bytes,[current],'manager','2026-11-26T12:00:00Z'),/plain text/);
});
