import test from 'node:test';
import assert from 'node:assert/strict';
import { enrichAttachments } from './run-attachments.mjs';
import { procurementSourceText } from '@forge/workflows';
test('file-only terms enter model source; unavailable files are retained; complete files reuse extraction',async()=>{
 const document={title:'Поставка ПО',attachments:[{id:'ok',name:'ТЗ.txt',url:'https://example.test/ok'},{id:'bad',name:'Договор.pdf',url:null}]};
 let calls=0;
 const download=async()=>{calls++;return Buffer.from('Оплата через 30 дней. Поставщик должен иметь лицензию ФСБ.');};
 await enrichAttachments(document,{download});
 assert.match(procurementSourceText(document),/лицензию ФСБ/);assert.equal(document.attachmentTexts[1].status,'failed');
 await enrichAttachments(document,{download});assert.equal(calls,1);
});

test('oversized attachment failure does not poison budget for subsequent small attachments',async()=>{
 const document={title:'Поставка ПО',attachments:[{id:'huge',name:'huge.txt',url:'https://example.test/huge'},{id:'small',name:'small.txt',url:'https://example.test/small'}]};
 const download=async url=>Buffer.from(url.endsWith('/huge')?'x'.repeat(500001):'Лицензия на 12 месяцев.');
 await enrichAttachments(document,{download});
 assert.equal(document.attachmentTexts[0].status,'failed');
 assert.equal(document.attachmentTexts[1].status,'complete');
 assert.match(procurementSourceText(document),/Лицензия на 12 месяцев/);
});
