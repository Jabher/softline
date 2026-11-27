import { xiaomiOcr } from './xiaomi.mjs';
import { createHash } from 'node:crypto';
import { mkdtemp, writeFile, rm, access } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import https from 'node:https';
import tls from 'node:tls';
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
  'app.rts-tender.ru',
  'files.rts-tender.ru',
  '223.rts-tender.ru',
  '44.rts-tender.ru',
  'corp.rts-tender.ru',
  'bidzaar.com',
  'www.roseltorg.ru',
  'etp.roseltorg.ru',
  'com.roseltorg.ru',
  'zakupki.gov.ru',
  'lk.zakupki.gov.ru',
  'epz.zakupki.gov.ru',
  'etpgpb.ru',
  'etp.gpb.ru',
  'cdn-open.etpgpb.ru',
  'www.tektorg.ru',
  'api.tektorg.ru',
  'www.fabrikant.ru',
  '44.fabrikant.ru',
  '223.fabrikant.ru',
  'etp.fabrikant.ru',
  'sberbank-ast.ru',
  'utp.sberbank-ast.ru',
  'files.sberbank-ast.ru',
  'etp-ets.ru',
  '223.etp-ets.ru',
  'gz.lot-online.ru',
  'tender.lot-online.ru',
  'zakazrf.ru',
  '223etp.zakazrf.ru',
  'market.mosreg.ru',
  'api.market.mosreg.ru',
  'api.zakupki.mos.ru',
  'sberb2b.ru',
];

const DEFAULT_BROWSER_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

function combineSignal(signal, ms = 30000) {
  return AbortSignal.any([
    ...(signal ? [signal] : []),
    AbortSignal.timeout(ms),
  ]);
}

function extractCookies(headers) {
  const rawList =
    typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [];
  const entries =
    rawList.length > 0
      ? rawList
      : headers.get('set-cookie')
        ? [headers.get('set-cookie')]
        : [];
  const pairs = [];
  let xsrfToken = null;
  for (const entry of entries) {
    const first = String(entry ?? '').split(';', 1)[0]?.trim();
    if (!first) continue;
    const eq = first.indexOf('=');
    if (eq <= 0) continue;
    const name = first.slice(0, eq).trim();
    const val = first.slice(eq + 1).trim();
    pairs.push(`${name}=${val}`);
    if (name === 'XSRF-TOKEN') xsrfToken = decodeURIComponent(val);
  }
  return { cookieHeader: pairs.join('; '), xsrfToken };
}

/** Resolve B2B-Center interstitial `/search/documentLink` page via its CSRF-protected `/search/api/DocumentLink` POST endpoint. */
export async function resolveB2bDocumentLink(
  rawUrl,
  { signal, fetchImpl = fetch } = {},
) {
  const target = new URL(rawUrl);
  if (
    target.protocol !== 'https:' ||
    target.port ||
    target.username ||
    target.password ||
    target.hostname !== 'www.b2b-center.ru' ||
    target.pathname !== '/search/documentLink'
  ) {
    throw Error('Expected B2B-Center /search/documentLink URL');
  }
  const getRes = await fetchImpl(target.href, {
    redirect: 'manual',
    headers: {
      'user-agent': DEFAULT_BROWSER_UA,
      accept: 'text/html,*/*',
    },
    signal: combineSignal(signal),
  });
  if (!getRes.ok) {
    await getRes.body?.cancel();
    throw Error(`B2B-Center documentLink HTTP ${getRes.status}`);
  }
  const html = await getRes.text();
  if (html.length > 1024 * 1024) {
    throw Error('B2B-Center documentLink page exceeds 1 MiB');
  }
  if (/EnableVerification\s*:\s*true/i.test(html)) {
    throw Error(
      'B2B-Center requires interactive verification (reCAPTCHA) for this file',
    );
  }
  const { cookieHeader, xsrfToken } = extractCookies(getRes.headers);
  if (!xsrfToken) {
    throw Error('B2B-Center documentLink missing XSRF-TOKEN cookie');
  }

  const apiUrl = `https://www.b2b-center.ru/search/api/DocumentLink${target.search}`;
  const postRes = await fetchImpl(apiUrl, {
    method: 'POST',
    redirect: 'manual',
    headers: {
      'user-agent': DEFAULT_BROWSER_UA,
      'x-requested-with': 'XMLHttpRequest',
      'x-xsrf-token': xsrfToken,
      cookie: cookieHeader,
      origin: 'https://www.b2b-center.ru',
      referer: target.href,
    },
    body: '',
    signal: combineSignal(signal),
  });
  if (!postRes.ok) {
    await postRes.body?.cancel();
    throw Error(`B2B-Center DocumentLink API HTTP ${postRes.status}`);
  }
  const resolved = (await postRes.text()).trim();
  if (!resolved || !/^https:\/\//i.test(resolved)) {
    throw Error('B2B-Center document link is unavailable or expired');
  }
  return resolved;
}

export const RUSSIAN_TRUSTED_ROOT_CA_PATH = fileURLToPath(
  new URL('./certs/russian-trusted-root-ca.pem', import.meta.url),
);

let cachedRussianCa = null;
function getRussianRootCa() {
  if (cachedRussianCa === null) {
    cachedRussianCa = readFileSync(RUSSIAN_TRUSTED_ROOT_CA_PATH, 'utf8');
  }
  return cachedRussianCa;
}

function isCertChainError(error) {
  const code = error?.cause?.code ?? error?.code ?? '';
  const msg = String(error?.cause?.message ?? error?.message ?? '');
  return (
    /^(SELF_SIGNED_CERT_IN_CHAIN|UNABLE_TO_VERIFY_LEAF_SIGNATURE|CERT_|DEPTH_ZERO_SELF_SIGNED_CERT)/i.test(
      code,
    ) || /certificate|unable to verify/i.test(msg)
  );
}

function downloadDirectWithExtraCa(targetUrl, { headers, signal }) {
  return new Promise((resolve, reject) => {
    const req = https.request(
      targetUrl,
      {
        method: 'GET',
        headers,
        ca: [...tls.rootCertificates, getRussianRootCa()],
        rejectUnauthorized: true,
        signal,
      },
      (res) => {
        const status = res.statusCode ?? 500;
        const resHeaders = new Headers();
        for (const [k, v] of Object.entries(res.headers)) {
          if (Array.isArray(v)) {
            for (const item of v) resHeaders.append(k, item);
          } else if (v !== undefined) {
            resHeaders.set(k, v);
          }
        }
        if ([301, 302, 303, 307, 308].includes(status)) {
          res.resume();
          resolve(new Response(null, { status, headers: resHeaders }));
          return;
        }
        const chunks = [];
        let size = 0;
        res.on('data', (chunk) => {
          size += chunk.length;
          if (size > 20 * 1024 * 1024) {
            res.destroy(Error('Attachment exceeds 20 MiB'));
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => {
          resolve(
            new Response(Buffer.concat(chunks), {
              status,
              headers: resHeaders,
            }),
          );
        });
        res.on('error', reject);
      },
    );
    req.on('error', reject);
    req.end();
  });
}

/** Only allow source hosts we have explicitly integrated, including every redirect. */
export async function downloadAttachment(url, { signal, fetchImpl = fetch, allowedHosts = DEFAULT_ALLOWED_ATTACHMENT_HOSTS } = {}) {
  const initialUrl = new URL(url);
  if (
    initialUrl.protocol === 'https:' &&
    initialUrl.hostname === 'www.b2b-center.ru' &&
    initialUrl.pathname === '/search/documentLink' &&
    allowedHosts.includes('www.b2b-center.ru')
  ) {
    url = await resolveB2bDocumentLink(url, { signal, fetchImpl });
  }
  for (let redirects = 0; redirects < 5; redirects++) {
    const target = new URL(url);
    if (
      target.protocol !== 'https:' ||
      target.port ||
      target.username ||
      target.password ||
      !allowedHosts.includes(target.hostname)
    ) {
      throw Error(`Attachment host is not allowed: ${target.hostname}`);
    }
    const reqHeaders = { 'user-agent': DEFAULT_BROWSER_UA };
    const combined = combineSignal(signal);
    let response;
    try {
      response = await fetchImpl(target, {
        redirect: 'manual',
        headers: reqHeaders,
        signal: combined,
      });
    } catch (error) {
      const isZakupkiHost =
        target.hostname === 'zakupki.gov.ru' ||
        target.hostname.endsWith('.zakupki.gov.ru');
      if (fetchImpl === fetch && isZakupkiHost && isCertChainError(error)) {
        if (!process.env.HTTPS_PROXY && !process.env.https_proxy) {
          response = await downloadDirectWithExtraCa(target, {
            headers: reqHeaders,
            signal: combined,
          });
        } else {
          throw Error(
            'Для скачивания с zakupki.gov.ru через HTTPS_PROXY передайте NODE_EXTRA_CA_CERTS=packages-processing-steps/document-text/certs/russian-trusted-root-ca.pem',
          );
        }
      } else {
        const causeCode = error?.cause?.code ?? error?.code ?? '';
        const causeMsg = error?.cause?.message ?? '';
        const reason = causeCode || causeMsg || error?.message || 'fetch failed';
        throw Error(`Network error fetching ${target.hostname}: ${reason}`, {
          cause: error?.cause ?? error,
        });
      }
    }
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
