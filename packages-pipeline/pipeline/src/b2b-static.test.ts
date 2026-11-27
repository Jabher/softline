import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { scanB2bStatic } from './b2b-static.js';
import { fetchB2bHtml } from './static-http.js';
const listingUrl = 'https://www.b2b-center.ru/search/industry/programmnoe-obespechenie-it/';
const cardUrl = 'https://www.b2b-center.ru/market/software/tender-4649309/';
const secondUrl = 'https://www.b2b-center.ru/market/software/tender-4459987/';
const listing = `<input id="Page" value="1"><input id="PageSize" value="10"><input id="AllCount" value="2"><a href="${cardUrl}">a</a><a href="${secondUrl}">b</a>`;
const noWait = async () => {};
test('bounded scans retain deferred cards, deduplicate versions, detect edits and preserve failures', async () => {
  const stateDir = await mkdtemp(join(tmpdir(), 'forge-static-'));
  let native = await readFile(new URL('../../../packages-processing-steps/source-b2b-center/src/fixtures/native.html', import.meta.url), 'utf8');
  const unknown = await readFile(new URL('../../../packages-processing-steps/source-b2b-center/src/fixtures/unknown.html', import.meta.url), 'utf8');
  let failed = false;
  const fetchImpl: typeof fetch = async input => {
    const url = String(input);
    if (url === cardUrl && failed) return new Response('denied', { status: 403 });
    return new Response(url === listingUrl ? listing : url === cardUrl ? native : unknown, { headers: { 'content-type': 'text/html' } });
  };
  const config = { listingUrl, stateDir, maxPages: 1, maxLinks: 1 };
  try {
    const first = await scanB2bStatic(config, '2026-11-26T12:00:00Z', { fetchImpl, wait: noWait });
    assert.equal(first.events.length, 1);
    const second = await scanB2bStatic(config, '2026-11-26T12:01:00Z', { fetchImpl, wait: noWait });
    assert.equal(second.procurements.length, 2); // deferred card was not starved
    const stable = await scanB2bStatic({ ...config, maxLinks: 2 }, '2026-11-26T12:02:00Z', { fetchImpl, wait: noWait });
    assert.equal(stable.events.length, 0);
    native = native.replaceAll('587&nbsp;650,00', '588&nbsp;650,00');
    const changed = await scanB2bStatic({ ...config, maxLinks: 2 }, '2026-11-26T12:03:00Z', { fetchImpl, wait: noWait });
    assert.equal(changed.events.filter(e => e.kind === 'updated').length, 1);
    failed = true;
    const partial = await scanB2bStatic({ ...config, maxLinks: 2 }, '2026-11-26T12:04:00Z', { fetchImpl, wait: noWait });
    assert.equal(partial.procurements.find(p => p.externalId === '4649309')?.amountKopecks, 58_865_000);
    assert.equal(partial.procurements.find(p => p.externalId === '4649309')?.status, 'unknown');
    assert.equal(partial.errors.length, 1);
    await writeFile(join(stateDir, 'scan.lock'), '{}');
    await assert.rejects(scanB2bStatic(config, '2026-11-26T12:05:00Z', { fetchImpl, wait: noWait }), /locked/);
  } finally { await rm(stateDir, { recursive: true, force: true }); }
});
test('HTTP retries transient status, respects long Retry-After, and rejects cross-host redirects', async () => {
  let calls = 0;
  const fetchImpl: typeof fetch = async () => ++calls === 1 ? new Response('', { status: 503 }) : new Response('<h1>ok</h1>', { headers: { 'content-type': 'text/html' } });
  assert.match((await fetchB2bHtml(cardUrl, null, { fetchImpl, wait: noWait })).html, /ok/);
  assert.equal(calls, 2);
  calls = 0;
  await assert.rejects(fetchB2bHtml(cardUrl, null, { fetchImpl: async () => { calls++; return new Response('', { status: 429, headers: { 'retry-after': '120' } }); }, wait: noWait }), /next scan/);
  assert.equal(calls, 1);
  await assert.rejects(fetchB2bHtml(cardUrl, null, { fetchImpl: async () => new Response('', { status: 302, headers: { location: 'https://other.test/private' } }), wait: noWait }), /only accepts/);
  const cached = { html: '<h1>cached</h1>', etag: 'abc', lastModified: null };
  assert.equal((await fetchB2bHtml(cardUrl, cached, { fetchImpl: async (_url, init) => { assert.equal(new Headers(init?.headers).get('if-none-match'), 'abc'); return new Response(null, { status: 304 }); } })).html, cached.html);
});

test('dead local owner lock can be recovered while a live owner cannot', async () => {
  const { acquireScanLock } = await import('./scan-lock.js');
  const { hostname } = await import('node:os');
  const directory = await mkdtemp(join(tmpdir(), 'forge-lock-')); const path = join(directory, 'scan.lock');
  try {
    await writeFile(path, JSON.stringify({ pid: 2147483647, hostname: hostname() }));
    const lock = await acquireScanLock(path, '2026-11-26T00:00:00Z');
    await assert.rejects(acquireScanLock(path, '2026-11-26T00:00:00Z'), /locked/);
    await lock.release();
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('resume skips checkpointed pages and cards after interruption', async () => {
  const { z } = await import('zod');
  const stateDir = await mkdtemp(join(tmpdir(), 'forge-resume-'));
  const native = await readFile(new URL('../../../packages-processing-steps/source-b2b-center/src/fixtures/native.html', import.meta.url), 'utf8');
  const unknown = await readFile(new URL('../../../packages-processing-steps/source-b2b-center/src/fixtures/unknown.html', import.meta.url), 'utf8');
  const calls: string[] = [];
  const fetchImpl: typeof fetch = async input => { const url = String(input); calls.push(url); return new Response(url === listingUrl ? listing : url === cardUrl ? native : unknown, { headers: { 'content-type': 'text/html' } }); };
  try {
    const config = { listingUrl, stateDir, maxPages: 1, maxLinks: 1 };
    await scanB2bStatic(config, '2026-11-26T12:00:00Z', { fetchImpl, wait: noWait });
    const raw: unknown = JSON.parse(await readFile(join(stateDir, 'state.json'), 'utf8'));
    const state = z.object({}).passthrough().parse(raw);
    await writeFile(join(stateDir, 'state.json'), JSON.stringify({ ...state, active: { nextListing: null, pages: [listingUrl], queue: [cardUrl, secondUrl], completed: [cardUrl], errors: [], events: [], startedAt: '2026-11-26T12:00:00Z', listingDone: true } }));
    calls.length = 0;
    const result = await scanB2bStatic({ ...config, maxLinks: 2 }, '2026-11-26T12:01:00Z', { fetchImpl, wait: noWait });
    assert.deepEqual(calls, [secondUrl]); assert.equal(result.procurements.length, 2);
  } finally { await rm(stateDir, { recursive: true, force: true }); }
});
