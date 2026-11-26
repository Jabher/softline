import { createHash } from 'node:crypto';
import { z } from 'zod';
import { documentSchema, type SourceDocument } from '@forge/domain';

export type ReadPage = { url: string; text: string; complete: boolean; observedAt?: string; attachments?: { url: string; name: string; text: string | null }[] };
export interface ReaderTransport { read(url: string, signal?: AbortSignal): Promise<ReadPage> }
export interface ListingReaderTransport extends ReaderTransport { readHtml(url: string, signal?: AbortSignal): Promise<{ url: string; html: string; observedAt: string }> }
export class PageReadError extends Error {
  constructor(readonly code: string, message: string) { super(message); this.name = 'PageReadError'; }
}

const wireResult = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(false), code: z.string() }),
  z.object({ ok: z.literal(true), document: z.object({ body: z.string(), meta: z.object({ url: z.string().url(), observedAt: z.string(), status: z.number().nullable(), truncated: z.boolean(), readiness: z.enum(['ready', 'unconfirmed']) }) }) }),
]);

/** The deployed Kley service accepts a static bearer token unless strict contours are enabled. */
export function createSamosborHttpTransport(config: { baseUrl: string; token: string; fetchImpl?: typeof fetch; timeoutMs?: number }): ListingReaderTransport {
  if (!config.token) throw new PageReadError('configuration', 'Samosbor token is required');
  const timeoutMs = config.timeoutMs ?? 60_000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120_000) throw new PageReadError('configuration', 'Invalid Samosbor timeout');
  async function request(url: string, mode: 'text' | 'html', signal?: AbortSignal): Promise<{ url: string; body: string; observedAt: string }> {
    const endpoint = new URL(mode === 'text' ? '/read/generic' : '/read/page', config.baseUrl).href;
    const response = await (config.fetchImpl ?? fetch)(endpoint, { method: 'POST', headers: { authorization: `Bearer ${config.token}`, 'content-type': 'application/json' }, body: JSON.stringify({ url, representation: mode, byteLimit: 2_000_000, overflow: 'refuse', freshness: { kind: 'live' }, delivery: 'guarded', timeoutMs }), signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs) });
    if (!response.ok) throw new PageReadError(`http-${response.status}`, 'Samosbor HTTP request failed');
    const parsed = wireResult.parse(await response.json());
    if (!parsed.ok) throw new PageReadError(parsed.code, 'Samosbor could not read the page');
    const { document } = parsed;
    if (document.meta.status === null || document.meta.status < 200 || document.meta.status >= 300 || document.meta.truncated || document.meta.readiness !== 'ready') throw new PageReadError('incomplete', 'Samosbor page is not complete');
    return { url: document.meta.url, body: document.body, observedAt: document.meta.observedAt };
  }
  return { async read(url, signal) { const result = await request(url, 'text', signal); return { url: result.url, text: result.body, complete: true, observedAt: result.observedAt }; }, async readHtml(url, signal) { const result = await request(url, 'html', signal); return { url: result.url, html: result.body, observedAt: result.observedAt }; } };
}

export async function readDocument(url: string, options: { reader: ReaderTransport; observedAt: string; provenance: 'live' | 'replay' | 'mock'; signal?: AbortSignal }): Promise<SourceDocument> {
  const page = await options.reader.read(url, options.signal);
  if (!page.complete) throw new PageReadError('incomplete', 'Reader did not confirm complete text');
  const hash = createHash('sha256').update(JSON.stringify({ text: page.text, attachments: page.attachments ?? [] })).digest('hex');
  return documentSchema.parse({ id: createHash('sha256').update(`${page.url}\n${hash}`).digest('hex'), url: page.url, text: page.text, observedAt: page.observedAt ?? options.observedAt, contentHash: hash, provenance: options.provenance, attachments: page.attachments ?? [] });
}
