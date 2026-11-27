import { setTimeout as sleep } from 'node:timers/promises';
export type HttpCache = { html: string; etag: string | null; lastModified: string | null };
export function assertB2bUrl(raw: string): URL {
  const url = new URL(raw);
  if (url.protocol !== 'https:' || url.hostname !== 'www.b2b-center.ru' || url.port || url.username || url.password) throw new Error('Static scanner only accepts public HTTPS B2B-Center URLs');
  return url;
}
const DEFAULT_UA = 'SoftlineForge/0.1 (public procurement research)';
function decodeBody(buf: Buffer, contentType: string | null): string {
  const charset = /charset=([a-z0-9_-]+)/iu.exec(contentType ?? '')?.[1];
  const label = charset && /^(windows-?1251|cp1251)$/iu.test(charset) ? 'windows-1251' : 'utf-8';
  return new TextDecoder(label).decode(buf);
}
async function readBoundedText(response: Response, expectedMime: 'html' | 'json'): Promise<string> {
  const ct = response.headers.get('content-type') ?? '';
  if (expectedMime === 'html' && !ct.includes('text/html')) {
    await response.body?.cancel();
    throw new Error('Expected text/html');
  }
  if (expectedMime === 'json' && !ct.includes('application/json') && !ct.includes('+json')) {
    await response.body?.cancel();
    throw new Error('Expected application/json');
  }
  if (!response.body) throw new Error('Empty HTTP body');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  while (true) {
    const part = await reader.read();
    if (part.done) break;
    length += part.value.byteLength;
    if (length > 12_000_000) {
      await reader.cancel();
      throw new Error('Response exceeds 12 MB limit');
    }
    chunks.push(part.value);
  }
  return decodeBody(Buffer.concat(chunks), ct);
}
export async function fetchB2bHtml(url: string, cache: HttpCache | null, options: { fetchImpl?: typeof fetch; wait?: (ms: number) => Promise<unknown>; timeoutMs?: number; userAgent?: string; allowedHosts?: readonly string[]; headers?: Record<string, string> } = {}): Promise<HttpCache> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const wait = options.wait ?? sleep;
  const assertUrl = (raw: string) => {
    if (!options.allowedHosts) return assertB2bUrl(raw);
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port || !options.allowedHosts.includes(parsed.hostname)) throw Error('Source URL host is not allowed');
    return parsed;
  };
  assertUrl(url);
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      let target = url;
      let response: Response | undefined;
      const signal = AbortSignal.timeout(options.timeoutMs ?? 20_000);
      for (let redirect = 0; redirect < 4; redirect++) {
        const headers: Record<string, string> = { accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8', 'accept-language': 'ru-RU,ru;q=0.9', 'user-agent': options.userAgent ?? DEFAULT_UA, ...(options.headers ?? {}) };
        if (cache?.etag) headers['if-none-match'] = cache.etag;
        if (cache?.lastModified) headers['if-modified-since'] = cache.lastModified;
        response = await fetchImpl(target, { headers, redirect: 'manual', signal });
        if (![301, 302, 303, 307, 308].includes(response.status)) break;
        const location = response.headers.get('location');
        await response.body?.cancel();
        if (!location) throw new Error('Redirect without location');
        target = assertUrl(new URL(location, target).href).href;
      }
      if (!response) throw new Error('No HTTP response');
      if (response.status === 304 && cache) { await response.body?.cancel(); return cache; }
      if (response.status === 429 || response.status >= 500) {
        const retryAfter = response.headers.get('retry-after');
        const ms = retryAfter === null ? 500 * 2 ** attempt + Math.floor(Math.random() * 200) : /^\d+$/u.test(retryAfter) ? Number(retryAfter) * 1000 : Date.parse(retryAfter) - Date.now();
        await response.body?.cancel();
        if (attempt === 2 || !Number.isFinite(ms) || ms > 5000) throw new Error(`HTTP ${response.status}; retry on next scan`);
        await wait(Math.max(0, ms)); continue;
      }
      if (!response.ok) { await response.body?.cancel(); throw new Error(`HTTP ${response.status}`); }
      const html = await readBoundedText(response, 'html');
      return { html, etag: response.headers.get('etag'), lastModified: response.headers.get('last-modified') };
    } catch (error) {
      // HTTP/shape errors are not transient; only failed connections and timeouts retry.
      if (attempt === 2 || !(error instanceof TypeError || (error instanceof Error && ['TimeoutError', 'AbortError'].includes(error.name)))) throw error;
      await wait(500 * 2 ** attempt);
    }
  }
  throw new Error('HTTP retries exhausted');
}
export async function fetchPublicJson(url: string, options: { method?: 'GET' | 'POST'; body?: string; headers?: Record<string, string>; fetchImpl?: typeof fetch; wait?: (ms: number) => Promise<unknown>; timeoutMs?: number; userAgent?: string; allowedHosts: readonly string[] }): Promise<{ json: string }> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const wait = options.wait ?? sleep;
  const assertUrl = (raw: string) => {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port || !options.allowedHosts.includes(parsed.hostname)) throw Error('Source URL host is not allowed');
    return parsed;
  };
  assertUrl(url);
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      let target = url;
      let response: Response | undefined;
      const signal = AbortSignal.timeout(options.timeoutMs ?? 20_000);
      for (let redirect = 0; redirect < 4; redirect++) {
        const headers: Record<string, string> = { accept: 'application/json,*/*', 'accept-language': 'ru-RU,ru;q=0.9', 'user-agent': options.userAgent ?? DEFAULT_UA, ...(options.headers ?? {}) };
        response = await fetchImpl(target, { method: options.method ?? 'GET', headers, body: options.method === 'POST' ? options.body : undefined, redirect: 'manual', signal });
        if (![301, 302, 303, 307, 308].includes(response.status)) break;
        const location = response.headers.get('location');
        await response.body?.cancel();
        if (!location) throw new Error('Redirect without location');
        target = assertUrl(new URL(location, target).href).href;
      }
      if (!response) throw new Error('No HTTP response');
      if (response.status === 429 || response.status >= 500) {
        const ms = 500 * 2 ** attempt + Math.floor(Math.random() * 200);
        await response.body?.cancel();
        if (attempt === 2) throw new Error(`HTTP ${response.status}; retry on next scan`);
        await wait(ms); continue;
      }
      if (!response.ok) { await response.body?.cancel(); throw new Error(`HTTP ${response.status}`); }
      const json = await readBoundedText(response, 'json');
      return { json };
    } catch (error) {
      if (attempt === 2 || !(error instanceof TypeError || (error instanceof Error && ['TimeoutError', 'AbortError'].includes(error.name)))) throw error;
      await wait(500 * 2 ** attempt);
    }
  }
  throw new Error('HTTP retries exhausted');
}
