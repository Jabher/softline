import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
/** Use Xiaomi's official MCP preprocessing and OTSL postprocessing, not a raw chat prompt. */
export async function xiaomiOcr(path, { script = process.env.XIAOMI_OCR_MCP_SCRIPT, python = process.env.XIAOMI_OCR_PYTHON ?? 'python3', pdf = false, signal } = {}) {
  if (!script) throw Error('XIAOMI_OCR_MCP_SCRIPT is not configured');
  const child = spawn(python, [script], { stdio: ['pipe', 'pipe', 'ignore'], signal });
  const lines = createInterface({ input: child.stdout });
  let size = 0;
  try {
    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Xiaomi OCR timed out')), 180000);
      const fail = error => { clearTimeout(timer); reject(error); };
      child.on('error', fail);
      child.stdin.on('error', fail);
      child.on('exit', () => fail(Error('Xiaomi OCR exited before returning a result')));
      lines.on('line', line => {
        size += line.length;
        if (size > 8 * 1024 * 1024) return fail(Error('Xiaomi OCR output limit'));
        let message;
        try { message = JSON.parse(line); } catch { return; }
        if (message.id === 1) {
          child.stdin.write(JSON.stringify({ jsonrpc:'2.0', method:'notifications/initialized' })+'\n');
          child.stdin.write(JSON.stringify({ jsonrpc:'2.0', id:2, method:'tools/call', params:{name:pdf?'ocr_pdf':'ocr_image',arguments:{[pdf?'pdf_path':'image_path']:path,mode:'page',max_tokens:8192}} })+'\n');
        }
        if (message.id !== 2) return;
        clearTimeout(timer);
        const result = message.result;
        if (message.error || result?.isError || !result?.content?.[0]?.text) return reject(Error('Xiaomi OCR failed or returned no text'));
        resolve({ text: result.content[0].text, runtime: result.content.slice(1) });
      });
      child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'forge-document-text',version:'1'}}})+'\n');
    });
  } finally { lines.close(); child.kill(); }
}
