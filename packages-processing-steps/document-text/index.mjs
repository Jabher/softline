import { xiaomiOcr } from './xiaomi.mjs';
import { createHash } from 'node:crypto';
import { mkdtemp, writeFile, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const execute = promisify(execFile);
const localPython = fileURLToPath(new URL('../../.data/document-text-venv/bin/python3', import.meta.url));
export const extractorVersion = 'document-text-v1';
export async function extractDocument(bytes, { name, signal } = {}) {
  if (!name || bytes.length > 20 * 1024 * 1024) throw Error('Missing filename or file exceeds 20 MiB');
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const directory = await mkdtemp(join(tmpdir(), 'forge-document-'));
  try {
    const path = join(directory, 'input');
    await writeFile(path, bytes);
    const python = process.env.DOCUMENT_TEXT_PYTHON ?? await access(localPython).then(() => localPython, () => 'python3');
    const { stdout } = await execute(python, [fileURLToPath(new URL('./extract.py', import.meta.url)), path, name], { signal, timeout: 120000, maxBuffer: 8 * 1024 * 1024 });
    const parsed = JSON.parse(stdout);
    if (process.env.XIAOMI_OCR_MCP_SCRIPT && parsed.issues.some(issue => issue.status === 'needs-ocr') && /\.(pdf|png|jpe?g|tiff?)$/i.test(name)) {
      try {
        const optical = await xiaomiOcr(path, { pdf: /\.pdf$/i.test(name), signal });
        parsed.segments.push({ location: `${name} / Xiaomi OCR`, text: optical.text });
        parsed.issues.push({ location: name, status: 'partial', message: 'OCR text requires verification', runtime: optical.runtime });
      } catch (error) { signal?.throwIfAborted(); parsed.issues.push({ location: name, status: 'needs-ocr', message: error.message }); }
    }
    const segments = parsed.segments.map((segment, i) => ({ ...segment, id: `${sha256}:${i + 1}` }));
    if (!segments.length && !parsed.issues.length) parsed.issues.push({ location: name, status: 'failed', message: 'Document contains no extracted text' });
    return { sha256, name, extractorVersion, status: parsed.issues.length ? (segments.length ? 'partial' : parsed.issues[0].status) : 'complete', segments, issues: parsed.issues,
      markdown: segments.map(s => `## ${s.location}\n\n${s.text}`).join('\n\n') };
  } finally { await rm(directory, { recursive: true, force: true }); }
}

export const DEFAULT_ALLOWED_ATTACHMENT_HOSTS = [
  'www.b2b-center.ru',
  'bidzaar.com',
  'www.roseltorg.ru',
  'zakupki.gov.ru',
  'etpgpb.ru',
  'etp.gpb.ru',
  'cdn-open.etpgpb.ru',
  'www.tektorg.ru',
  'api.tektorg.ru',
  'www.fabrikant.ru',
  '44.fabrikant.ru',
  'market.mosreg.ru',
  'api.market.mosreg.ru',
  'api.zakupki.mos.ru',
  'sberb2b.ru',
];

const DEFAULT_BROWSER_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

/** Only allow source hosts we have explicitly integrated, including every redirect. */
export async function downloadAttachment(url, { signal, fetchImpl = fetch, allowedHosts = DEFAULT_ALLOWED_ATTACHMENT_HOSTS } = {}) {
  for (let redirects = 0; redirects < 5; redirects++) {
    const target = new URL(url);
    if (target.protocol !== 'https:' || target.port || target.username || target.password || !allowedHosts.includes(target.hostname)) throw Error('Attachment host is not allowed');
    const response = await fetchImpl(target, {
      redirect: 'manual',
      headers: { 'user-agent': DEFAULT_BROWSER_UA },
      signal: AbortSignal.any([signal ?? new AbortController().signal, AbortSignal.timeout(30000)]),
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      await response.body?.cancel();
      const location = response.headers.get('location');
      if (!location) throw Error('Attachment redirect missing Location header');
      url = new URL(location, target).href;
      continue;
    }
    if (!response.ok) { await response.body?.cancel(); throw Error(`Attachment HTTP ${response.status}`); }
    if (!response.body) throw Error('Attachment response has empty body');
    const chunks = []; let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > 20 * 1024 * 1024) throw Error('Attachment exceeds 20 MiB');
      chunks.push(chunk);
    }
    const bytes = Buffer.concat(chunks);
    if (/text\/html/i.test(response.headers.get('content-type') ?? '') || /^\s*(?:<!doctype html|<html)/i.test(bytes.subarray(0, 500).toString())) throw Error('Source returned HTML instead of a file (access page or unavailable document)');
    return bytes;
  }
  throw Error('Too many attachment redirects');
}
