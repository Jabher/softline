import { acquireScanLock } from './scan-lock.js';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { z } from 'zod';
import { normalizeHtml, parseListing, parserVersion } from '@forge/source-b2b-center';
import { observationSchema } from '@forge/source-contract';
import { fetchB2bHtml, assertB2bUrl, type HttpCache } from './static-http.js';
import { projectObservation, semanticHash } from './normalized-projection.js';
import { procurementSchema } from '@forge/domain';

const entrySchema = z.object({ url: z.url(), semanticHash: z.string(), observation: observationSchema, error: z.string().nullable() });
const progressSchema = z.object({ nextListing: z.string().nullable(), pages: z.array(z.string()), queue: z.array(z.string()), completed: z.array(z.string()), errors: z.array(z.object({ url: z.string(), stage: z.enum(['listing', 'read', 'extraction']), detail: z.string() })), events: z.array(z.object({ id: z.string(), kind: z.enum(['created', 'updated']), key: z.string(), before: z.string().nullable(), after: z.string() })), startedAt: z.string(), listingDone: z.boolean() });
const stateSchema = z.object({ version: z.literal(1), listingUrl: z.string(), entries: z.record(z.string(), entrySchema), pending: z.array(z.string()).default([]), failures: z.record(z.string(), z.string()).default({}), active: progressSchema.nullable() });
const cacheSchema = z.object({ html: z.string(), etag: z.string().nullable(), lastModified: z.string().nullable() });
async function atomicJson(path: string, value: unknown) {
  const tmp = `${path}.${randomUUID()}.tmp`;
  await writeFile(tmp, JSON.stringify(value, null, 2));
  await rename(tmp, path);
}
function missing(error: unknown): boolean { return error instanceof Error && 'code' in error && error.code === 'ENOENT'; }

/** Bounded scan with durable per-card checkpoints. Never sends mail or follows attachment URLs. */
export async function scanB2bStatic(config: { listingUrl: string; stateDir: string; maxPages: number; maxLinks: number }, observedAt: string, options: { fetchImpl?: typeof fetch; wait?: (ms: number) => Promise<unknown>; onProgress?: (progress: { completed: number; discovered: number; url: string; errors: number }) => Promise<void> } = {}) {
  assertB2bUrl(config.listingUrl);
  if (!Number.isSafeInteger(config.maxPages) || config.maxPages < 1 || config.maxPages > 20 || !Number.isSafeInteger(config.maxLinks) || config.maxLinks < 1 || config.maxLinks > 200) throw new Error('Invalid static scan limits');
  const dir = resolve(config.stateDir);
  await mkdir(join(dir, 'raw'), { recursive: true }); await mkdir(join(dir, 'cache'), { recursive: true }); await mkdir(join(dir, 'runs'), { recursive: true });
  const lockPath = join(dir, 'scan.lock');
  const lock = await acquireScanLock(lockPath, observedAt);
  try {
    const statePath = join(dir, 'state.json');
    let state: z.infer<typeof stateSchema>;
    try { state = stateSchema.parse(JSON.parse(await readFile(statePath, 'utf8'))); }
    catch (error) { if (!missing(error)) throw error; state = { version: 1, listingUrl: config.listingUrl, entries: {}, pending: [], failures: {}, active: null }; }
    if (state.listingUrl !== config.listingUrl) throw new Error('State belongs to a different listing URL; use another stateDir');
    const progress = state.active ?? { nextListing: config.listingUrl, pages: [], queue: [], completed: [], errors: [], events: [], startedAt: observedAt, listingDone: false };
    state.active = progress;
    await atomicJson(statePath, state);
    const wait = options.wait ?? sleep;
    async function read(url: string): Promise<{ html: string; artifactUri: string }> {
      await wait(500);
      const cachePath = join(dir, 'cache', `${createHash('sha256').update(url).digest('hex')}.json`);
      let cached: HttpCache | null = null;
      try { cached = cacheSchema.parse(JSON.parse(await readFile(cachePath, 'utf8'))); } catch (error) { if (!missing(error)) throw error; }
      const result = await fetchB2bHtml(url, cached, options);
      const hash = createHash('sha256').update(result.html).digest('hex');
      const artifactUri = join(dir, 'raw', `${hash}.html`);
      await writeFile(artifactUri, result.html, { flag: 'wx' }).catch(error => { if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error; });
      await atomicJson(cachePath, result);
      return { html: result.html, artifactUri };
    }
    while (!progress.listingDone && progress.nextListing && progress.pages.length < config.maxPages) {
      const url = progress.nextListing;
      try {
        const snapshot = await read(url);
        const listing = parseListing({ url, html: snapshot.html, observedAt, provenance: 'live' });
        const expectedPage = Number(new URL(url).searchParams.get('page') ?? '1');
        if (listing.page !== expectedPage) throw new Error('Server returned a different listing page');
        const added = listing.links.filter(link => !progress.queue.includes(link.url));
        if (!added.length && listing.links.length) throw new Error('Pagination repeated the same cards');
        progress.queue.push(...added.map(link => link.url)); progress.pages.push(url); progress.nextListing = listing.nextUrl;
        if (!listing.nextUrl) progress.listingDone = true;
      } catch (error) { progress.errors.push({ url, stage: 'listing', detail: error instanceof Error ? error.message : 'Listing error' }); progress.listingDone = true; }
      await atomicJson(statePath, state);
    }
    // Previously observed cards are refreshed even if they disappear from the bounded first pages.
    const urls = [...new Set([...state.pending, ...progress.queue, ...Object.keys(state.entries)])];
    for (const url of urls.filter(url => !progress.completed.includes(url)).slice(0, Math.max(0, config.maxLinks - progress.completed.length))) {
      try {
        const snapshot = await read(url);
        const observation = normalizeHtml({ url, ...snapshot, observedAt, provenance: 'live' });
        const nextHash = semanticHash(observation);
        const previous = state.entries[url];
        if (!previous || previous.semanticHash !== nextHash) {
          const key = observation.records[0]?.identity.sourceRecordKey ?? url;
          progress.events.push({ id: createHash('sha256').update(`${key}\n${previous?.semanticHash ?? ''}\n${nextHash}`).digest('hex'), kind: previous ? 'updated' : 'created', key, before: previous?.semanticHash ?? null, after: nextHash });
        }
        state.entries[url] = { url, semanticHash: nextHash, observation, error: null };
        delete state.failures[url];
      } catch (error) {
        const detail = error instanceof Error ? error.message : 'Card error';
        progress.errors.push({ url, stage: 'read', detail });
        state.failures[url] = detail;
        if (state.entries[url]) state.entries[url].error = detail;
      }
      progress.completed.push(url); await atomicJson(statePath, state);
      await options.onProgress?.({ completed: progress.completed.length, discovered: progress.queue.length, url, errors: progress.errors.length });
    }
    const procurements = Object.values(state.entries).flatMap(entry => projectObservation(entry.observation, entry.error ?? (progress.completed.includes(entry.url) ? null : 'Not refreshed in this bounded scan')));
    for (const [url, detail] of Object.entries(state.failures)) {
      const error = { url, detail };
      if (state.entries[url]) continue;
      procurements.push(procurementSchema.parse({ id: `b2b-center:unread:${createHash('sha256').update(error.url).digest('hex')}`, externalId: error.url, sourceId: 'b2b-center', url: error.url, title: 'Не удалось прочитать карточку', customer: null, observedAt, publishedAt: null, deadline: null, provenance: 'live', documentId: 'unread', status: 'unknown', amountKopecks: null, currency: null, isSoftware: null, simplified: null, mspOnly: null, hasSpecification: null, payment: null, contract: null, delivery: null, quoteValidUntil: null, items: [], features: [{ featureId: 'scan.read-error', status: 'known', value: error.detail, evidence: [] }] }));
    }
    const run = { startedAt: progress.startedAt, finishedAt: new Date().toISOString(), parserVersion, pages: progress.pages, discovered: progress.queue.length, attempted: progress.completed.length, deferred: urls.filter(url => !progress.completed.includes(url)), errors: progress.errors, events: progress.events };
    const snapshotPath = join(dir, 'runs', `${randomUUID()}.json`);
    await atomicJson(snapshotPath, run);
    state.pending = [...new Set([...run.deferred, ...Object.keys(state.failures)])];
    state.active = null; await atomicJson(statePath, state);
    return { procurements, snapshotPath, errors: run.errors, events: run.events, coverage: { sourceId: 'b2b-center', url: config.listingUrl, checkedAt: observedAt, status: progress.pages.length ? 'partial' as const : 'failed' as const, discovered: urls.length, read: progress.completed.filter(url => !progress.errors.some(error => error.url === url)).length, detail: `Bounded HTML scan: ${progress.pages.length} listing pages, ${run.attempted} card attempts, ${run.deferred.length} deferred, ${run.errors.length} errors. Stored historical rows retained; attachments not read.`, provenance: 'live' as const } };
  } finally { await lock.release(); }
}
