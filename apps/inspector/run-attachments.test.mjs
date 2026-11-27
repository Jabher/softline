import test from 'node:test';
import assert from 'node:assert/strict';
import { enrichAttachments } from './run-attachments.mjs';
import { procurementSourceText } from '../../packages/workflows/dist/source-text.js';
test('file-only terms enter model source; unavailable files are retained; complete files reuse extraction',async()=>{
 const document={title:'Поставка ПО',attachments:[{id:'ok',name:'ТЗ.txt',url:'https://example.test/ok'},{id:'bad',name:'Договор.pdf',url:null}]};
 let calls=0;
 const download=async()=>{calls++;return Buffer.from('Оплата через 30 дней. Поставщик должен иметь лицензию ФСБ.');};
 await enrichAttachments(document,{download});
 assert.match(procurementSourceText(document),/лицензию ФСБ/);assert.equal(document.attachmentTexts[1].status,'failed');
 await enrichAttachments(document,{download});assert.equal(calls,1);
});
