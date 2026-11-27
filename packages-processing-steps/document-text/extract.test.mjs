import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { extractDocument, downloadAttachment, resolveB2bDocumentLink, RUSSIAN_TRUSTED_ROOT_CA_PATH } from './index.mjs';
const zip = entries => execFileSync('python3', ['-c', 'import sys,json,zipfile,io; b=io.BytesIO(); z=zipfile.ZipFile(b,"w"); [z.writestr(k,v) for k,v in json.loads(sys.argv[1]).items()]; z.close(); sys.stdout.buffer.write(b.getvalue())', JSON.stringify(entries)]);
const docx = text => zip({'word/document.xml': `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>Срок</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>12 месяцев</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>`});
test('DOCX paragraphs and table conditions survive with stable source identity', async () => {
 const bytes = docx('Оплата в течение 7 рабочих дней.');
 const a = await extractDocument(bytes,{name:'ТЗ.docx'}), b = await extractDocument(bytes,{name:'ТЗ.docx'});
 assert.equal(a.status,'complete'); assert.match(a.markdown,/7 рабочих дней/); assert.match(a.markdown,/Срок \| 12 месяцев/); assert.deepEqual(a,b);
});
test('ZIP retains safe member provenance and unsupported files stay visible', async () => {
 const r = await extractDocument(zip({'../условия.txt':'Лицензия ФСБ обязательна.','scan.png':'not an image'}),{name:'ТЗ.zip'});
 assert.equal(r.status,'partial'); assert.match(r.segments[0].location,/условия/); assert.equal(r.issues[0].status,'needs-ocr');
});
test('XLSX preserves sheet, cell coordinate and shared/inline text',async()=>{
 const r=await extractDocument(zip({'xl/workbook.xml':'<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="ТЗ" r:id="r1"/></sheets></workbook>','xl/_rels/workbook.xml.rels':'<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/></Relationships>','xl/worksheets/sheet1.xml':'<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row><c r="A1" t="inlineStr"><is><t>Количество лицензий</t></is></c><c r="B1"><v>25</v></c></row></sheetData></worksheet>'}),{name:'Позиции.xlsx'});
 assert.equal(r.status,'complete'); assert.match(r.markdown,/лист ТЗ/); assert.match(r.markdown,/B1: 25/);
});
test('malformed files, XML entities, excessive expansion and images never succeed empty',async()=>{
 for(const [bytes,name] of [[Buffer.from('broken'),'a.docx'],[docx('<!DOCTYPE bad>'),'b.docx'],[execFileSync('python3',['-c',`import io,zipfile,sys; b=io.BytesIO(); z=zipfile.ZipFile(b,'w',zipfile.ZIP_DEFLATED); z.writestr('large.txt','x'*(41*1024*1024)); z.close(); sys.stdout.buffer.write(b.getvalue())`]),'c.zip'],[Buffer.from('scan'),'d.png']]) {
  const r=await extractDocument(bytes,{name}); assert.notEqual(r.status,'complete');assert.ok(r.issues.length);
 }
});
test('download allows integrated ETP hosts and rejects HTML and redirects outside allowed hosts',async()=>{
 const ok = await downloadAttachment('https://etp.gpb.ru/file/get/t/LotDocuments/id/1/name/x',{fetchImpl:async(_url,init)=>{
  assert.match(init.headers['user-agent'],/Mozilla\/5\.0/);
  return new Response(Buffer.from('PDF-OK'),{headers:{'content-type':'application/pdf'}});
 }});
 assert.equal(ok.toString(),'PDF-OK');
 await assert.rejects(downloadAttachment('https://www.b2b-center.ru/download.html',{fetchImpl:async()=>new Response('<html>Нет доступа</html>',{headers:{'content-type':'text/html'}})}),/HTML/);
 let calls=0;await assert.rejects(downloadAttachment('https://www.b2b-center.ru/download.html',{fetchImpl:async()=>{calls++;return new Response(null,{status:302,headers:{location:'http://127.0.0.1/private'}})}}),/host/);assert.equal(calls,1);
});

test('PDF pages retain provenance and a blank/scanned page prevents complete coverage',async()=>{
 const pdf = execFileSync('python3',['-c',`import sys
objects=[b'<< /Type /Catalog /Pages 2 0 R >>',b'<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 6 0 R >>',b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << >> >>',b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']
stream=b'BT /F1 12 Tf 50 700 Td (Payment within 30 calendar days after delivery.) Tj ET'
objects.append(b'<< /Length '+str(len(stream)).encode()+b' >>\\nstream\\n'+stream+b'\\nendstream')
out=b'%PDF-1.4\\n'; offsets=[0]
for i,obj in enumerate(objects): offsets.append(len(out));out+=str(i+1).encode()+b' 0 obj\\n'+obj+b'\\nendobj\\n'
start=len(out);out+=b'xref\\n0 7\\n0000000000 65535 f \\n'+b''.join(('%010d 00000 n \\n'%n).encode() for n in offsets[1:]);out+=b'trailer << /Size 7 /Root 1 0 R >>\\nstartxref\\n'+str(start).encode()+b'\\n%%EOF';sys.stdout.buffer.write(out)`]);
 const r=await extractDocument(pdf,{name:'mixed.pdf'});assert.equal(r.status,'partial');assert.match(r.segments[0].text,/30 calendar days/);assert.match(r.issues[0].location,/страница 2/);assert.equal(r.issues[0].status,'needs-ocr');
});
test('legacy XLS is parsed without Office or macro execution',async()=>{
 const {readFile}=await import('node:fs/promises');
 const r=await extractDocument(await readFile(new URL('./fixtures/terms.xls',import.meta.url)),{name:'ТЗ.xls'});
 assert.equal(r.status,'complete');assert.match(r.markdown,/Количество лицензий \| 25/);
});

test('lowercase XML doctype is rejected, empty XLSX shared-string cell and relative rels work, and redirect without Location fails clearly',async()=>{
 const dt=await extractDocument(docx('<!doctype bad>'),{name:'lower.docx'});
 assert.notEqual(dt.status,'complete');assert.ok(dt.issues.length>0);
 const xlsx=await extractDocument(zip({
  'xl/sharedStrings.xml':'<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>Позиция</t></si></sst>',
  'xl/workbook.xml':'<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Лист1" r:id="r1"/></sheets></workbook>',
  'xl/_rels/workbook.xml.rels':'<Relationships><Relationship Id="r1" Target="../xl/worksheets/sheet1.xml"/></Relationships>',
  'xl/worksheets/sheet1.xml':'<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"/></row></sheetData></worksheet>',
 }),{name:'empty-shared.xlsx'});
 assert.equal(xlsx.status,'complete');assert.match(xlsx.markdown,/A1: Позиция/);assert.match(xlsx.markdown,/B1:/);
 await assert.rejects(downloadAttachment('https://www.b2b-center.ru/download.html',{fetchImpl:async()=>new Response(null,{status:302})}),/Location/);
});

test('downloadAttachment resolves B2B-Center /search/documentLink interstitial via XSRF POST and follows allowlisted redirects',async()=>{
 const calls=[];
 const linkUrl='https://www.b2b-center.ru/search/documentLink?purchaseId=p1&documentId=d1';
 const bytes=await downloadAttachment(linkUrl,{
  fetchImpl:async(reqUrl,init)=>{
   const href=String(reqUrl);
   calls.push({href,method:init?.method??'GET',headers:init?.headers});
   if(href===linkUrl){
    const h=new Headers({'content-type':'text/html; charset=utf-8'});
    h.append('set-cookie','XSRF-TOKEN=xsrf-val-123; Path=/; Secure');
    h.append('set-cookie','.AspNetCore.Antiforgery.X=anti-456; Path=/; HttpOnly');
    return new Response('<script>window._settings = { EnableVerification: false };</script><a id="DocumentLink">Скачать</a>',{headers:h});
   }
   if(href==='https://www.b2b-center.ru/search/api/DocumentLink?purchaseId=p1&documentId=d1'){
    assert.equal(init.method,'POST');
    assert.equal(init.headers['x-xsrf-token'],'xsrf-val-123');
    assert.match(init.headers.cookie,/XSRF-TOKEN=xsrf-val-123/);
    assert.match(init.headers.cookie,/\.AspNetCore\.Antiforgery\.X=anti-456/);
    return new Response('https://app.rts-tender.ru/files/FileDownloadHandler.ashx?FileGuid=1',{headers:{'content-type':'text/plain'}});
   }
   if(href.startsWith('https://app.rts-tender.ru/files/')){
    return new Response(null,{status:302,headers:{location:'https://zakupki.gov.ru/44fz/filestore/public/1.0/download/priz/file.html?uid=abc'}});
   }
   if(href.startsWith('https://zakupki.gov.ru/44fz/filestore/')){
    return new Response(Buffer.from('DOCX-BINARY'),{headers:{'content-type':'application/octet-stream'}});
   }
   throw Error(`Unexpected URL ${href}`);
  },
 });
 assert.equal(bytes.toString(),'DOCX-BINARY');
 assert.equal(calls.length,4);
});

test('resolveB2bDocumentLink handles expired links, interactive verification and disallowed target hosts safely',async()=>{
 const url='https://www.b2b-center.ru/search/documentLink?purchaseId=p2&documentId=d2';
 const xsrfHeaders=()=>{const h=new Headers({'content-type':'text/html'});h.append('set-cookie','XSRF-TOKEN=tok; Path=/');return h;};
 await assert.rejects(resolveB2bDocumentLink(url,{fetchImpl:async(u)=>String(u).includes('/api/DocumentLink')?new Response(''):new Response('<script>window._settings={EnableVerification:false};</script>',{headers:xsrfHeaders()})}),/unavailable or expired/i);
 let postCalled=false;
 await assert.rejects(resolveB2bDocumentLink(url,{fetchImpl:async(u)=>{if(String(u).includes('/api/DocumentLink')){postCalled=true;}return new Response('<script>window._settings={EnableVerification:true};</script>',{headers:xsrfHeaders()});}}),/verification/i);
 assert.equal(postCalled,false);
 await assert.rejects(downloadAttachment(url,{fetchImpl:async(u)=>String(u).includes('/api/DocumentLink')?new Response('https://evil.test/payload.pdf'):new Response('<script>window._settings={EnableVerification:false};</script>',{headers:xsrfHeaders()})}),/host/i);
});

test('bundled MinTsifry Russian Trusted Root CA certificate exists in valid PEM format',()=>{
 const pem=readFileSync(RUSSIAN_TRUSTED_ROOT_CA_PATH,'utf8');
 assert.match(pem,/-----BEGIN CERTIFICATE-----/);
 assert.match(pem,/-----END CERTIFICATE-----/);
});

test('downloadAttachment allows 223.rts-tender.ru and surfaces disallowed hostname or network cause',async()=>{
 const ok=await downloadAttachment('https://223.rts-tender.ru/files/FileDownloadHandler.ashx?FileGuid=1',{
  fetchImpl:async()=>new Response(Buffer.from('FILE-OK'),{headers:{'content-type':'application/pdf'}}),
 });
 assert.equal(ok.toString(),'FILE-OK');

 await assert.rejects(
  downloadAttachment('https://unknown-cdn.example/file.pdf',{fetchImpl:async()=>new Response('')}),
  /Attachment host is not allowed: unknown-cdn\.example/,
 );

 const cause=Object.assign(new Error('connect timeout'),{code:'UND_ERR_CONNECT_TIMEOUT'});
 await assert.rejects(
  downloadAttachment('https://zakupki.gov.ru/223/filestore/file.pdf',{
   fetchImpl:async()=>{throw new TypeError('fetch failed',{cause});},
  }),
  /Network error fetching zakupki\.gov\.ru: UND_ERR_CONNECT_TIMEOUT/,
 );
});
