import { createHash } from 'node:crypto';
import { load } from 'cheerio';
import { z } from 'zod';
import { observationSchema, decimalSchema, listingSnapshotSchema, type ListingSnapshot, type SourcePlugin, type EvidenceRef } from '@forge/source-contract';
export const parserVersion = '0.1.0';
export const snapshotSchema = listingSnapshotSchema.extend({ artifactUri: z.string().min(1) });
const productSchema = z.object({ '@type': z.literal('Product'), name: z.string().min(1), sku: z.union([z.string(), z.number()]).optional(), description: z.string().optional(), brand: z.object({ name: z.string() }).optional(), offers: z.unknown().optional() });
const rangeSchema = z.object({ '@type': z.literal('AggregateOffer'), lowPrice: decimalSchema, highPrice: decimalSchema, priceCurrency: z.string().regex(/^[A-Z]{3}$/), offerCount: z.number().int().nonnegative().optional() });
const clean = (s: string) => s.replace(/\s+/gu, ' ').trim();
function localUrl(raw: string, base?: string) {
  const url = new URL(raw, base);
  if (url.protocol !== 'https:' || url.hostname !== 'store.softline.ru' || url.port || url.username || url.password) throw new Error('Expected public Softline store URL');
  url.hash = ''; return url;
}
export function discover(input: ListingSnapshot) {
  const page = listingSnapshotSchema.parse(input); localUrl(page.url);
  const $ = load(page.html); const links = new Map<string, { sourceId: string; externalId: string; url: string }>();
  $('.b-product-item__title a[data-family_id]').each((_, el) => {
    const href = $(el).attr('href'), id = $(el).attr('data-family_id');
    if (!href || !id || !/^\d+$/u.test(id)) return;
    const url = localUrl(href, page.url); url.search = '';
    links.set(id, { sourceId: 'softline', externalId: id, url: url.href });
  });
  return { links: [...links.values()], coverage: { sourceId: 'softline', url: page.url, checkedAt: page.observedAt, status: links.size ? 'partial' : 'failed', discovered: links.size, read: 0, detail: 'Product families on this page only; variants and pagination are not covered', provenance: page.provenance } };
}
export function normalizeHtml(raw: unknown) {
  const input = snapshotSchema.parse(raw); const url = localUrl(input.url); url.search = '';
  if (Buffer.byteLength(input.html) > 12_000_000) throw new Error('Softline HTML exceeds size limit');
  const $ = load(input.html);
  const canonical = $('link[rel="canonical"]').attr('href');
  if (!canonical || localUrl(canonical, input.url).href !== url.href) throw new Error('Canonical URL mismatch');
  const candidates: { product: z.infer<typeof productSchema>; selector: string }[] = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    const chain: string[] = [];
    let node = $(el);
    while (node.length && node[0] && 'name' in node[0]) {
      const tag = node[0].name;
      chain.unshift(`${tag}:nth-of-type(${node.prevAll(tag).length + 1})`);
      node = node.parent();
    }
    const value: unknown = JSON.parse($(el).text());
    const graph = z.object({ '@graph': z.array(z.unknown()) }).safeParse(value);
    for (const node of graph.success ? graph.data['@graph'] : [value]) {
      const parsed = productSchema.safeParse(node);
      if (parsed.success) candidates.push({ product: parsed.data, selector: chain.join(' > ') });
    }
  });
  const heading = clean($('h1.b-product-head__name').text());
  const matching = candidates.filter(c => clean(c.product.name) === heading);
  let candidate: typeof candidates[number] | undefined;
  if (matching.length === 0) {
    if (candidates.length === 1) throw new Error('Product title disagrees with page heading');
    throw new Error('Expected matching family Product in JSON-LD');
  } else {
    const familyRange = matching.filter(c => c.product.sku === undefined && rangeSchema.safeParse(c.product.offers).success);
    const nonSku = matching.filter(c => c.product.sku === undefined);
    const pool = familyRange.length ? familyRange : nonSku.length ? nonSku : matching;
    if (pool.length !== 1) throw new Error('Ambiguous family Product in JSON-LD');
    candidate = pool[0];
  }
  if (!candidate) throw new Error('Missing product');
  const { product, selector } = candidate;
  const hash = createHash('sha256').update(input.html).digest('hex');
  const observationId = createHash('sha256').update(`${url.href}\n${hash}\n${input.observedAt}\n${parserVersion}`).digest('hex');
  const evidence = (locator: string, quote: string): EvidenceRef[] => [{ observationId, artifactSha256: hash, locator: { kind: 'html-selector', value: locator }, quote }];
  const known = <T>(value: T, quote: string, locator = selector) => ({ state: 'known' as const, value, evidence: evidence(locator, quote) });
  const unknown = () => ({ state: 'unknown' as const, reason: 'not-read' as const, evidence: [] });
  const range = rangeSchema.safeParse(product.offers);
  const attributes = $('.b-configurator-step[data-filter_id]').toArray().map(el => {
    const id = $(el).attr('data-filter_id');
    if (!id || !/^\d+$/u.test(id)) throw new Error('Invalid configurator filter ID');
    const locator = `.b-configurator-step[data-filter_id="${id}"]`;
    const value = clean($(el).text());
    return { namespace: 'softline:configurator', name: id, value: known(value, value, locator) };
  });
  return observationSchema.parse({ schemaVersion: 1, observationId, observedVia: { platform: 'softline', section: 'catalog', tenant: null }, sourceUrl: input.url, observedAt: input.observedAt, transport: 'http-html', provenance: input.provenance, parserVersion, rawArtifact: { uri: input.artifactUri, sha256: hash, mediaType: 'text/html' }, completeness: { listing: 'not-read', detail: 'partial', items: 'not-read', attachments: 'not-read' }, records: [{ kind: 'catalog-product', identity: { sourceRecordKey: `softline:family:${url.pathname}`, originPlatform: known('softline', canonical, 'link[rel="canonical"]'), canonicalUrl: known(url.href, canonical, 'link[rel="canonical"]'), identifiers: [{ namespace: 'softline:family-url', value: url.pathname, scope: 'item' }], relatedRecords: [] }, data: { title: known(product.name, product.name), description: product.description ? known(product.description, product.description) : unknown(), vendor: product.brand ? known(product.brand.name, product.brand.name) : unknown(), priceRange: range.success ? known({ low: range.data.lowPrice, high: range.data.highPrice, currency: range.data.priceCurrency, offerCount: range.data.offerCount ?? null }, JSON.stringify(range.data)) : unknown(), variants: { completeness: 'not-read', entries: [] }, attributes } }], issues: [{ code: 'family-only', path: null, message: 'Aggregate prices are not SKU prices; license variants require separate configurator extraction' }] });
}
export const plugin: SourcePlugin = { id: 'softline', version: parserVersion, label: 'Softline software catalog', adapter: { kind: 'full', discover, normalize: normalizeHtml } };
