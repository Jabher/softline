import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
const require = createRequire(new URL('../packages-processing-steps/source-softline/package.json', import.meta.url));
const { load } = require('cheerio');

const ROOT = 'https://store.softline.ru';
const OUT = new URL('../outputs/softline-catalog/', import.meta.url).pathname;
const vendors = [
  ['astra', 'ГК Астра (Rusbitech)', 'astralinux'],
  ['contentai', 'ContentAI', 'contentai'],
  ['cryptopro', 'CryptoPro', 'kripto-pro'],
  ['cyberprotect', 'Cyberprotect', 'cyberprotect'],
  ['drweb', 'Dr.Web', 'drweb'],
  ['kaspersky', 'Kaspersky', 'kaspersky'],
  ['pro32', 'Pro32', 'pro32'],
  ['usergate', 'UserGate', 'entensys'],
  ['yandex', 'Yandex / Яндекс', 'yandex'],
  ['basealt', 'Базальт СПО', 'basealt'],
  ['positive-technologies', 'Positive Technologies', 'positive-technologies'],
  ['redsoft', 'РедСофт', 'redsoft'],
];
const clean = s => (s ?? '').replace(/\s+/gu, ' ').trim();
const sha = s => createHash('sha256').update(s).digest('hex');
const errors = [];
const rawIndex = [];

function safeUrl(href, base = ROOT) {
  const u = new URL(href, base);
  if (u.protocol !== 'https:' || u.hostname !== 'store.softline.ru' || u.username || u.password || u.port) throw new Error('Non-Softline URL');
  u.hash = '';
  return u.href;
}
async function fetchPage(url, file) {
  await mkdir(join(OUT, 'raw'), { recursive: true });
  if (process.argv.includes('--reuse-existing')) {
    try {
      const html = await readFile(join(OUT, 'raw', file), 'utf8');
      rawIndex.push({ requestedUrl: url, finalUrl: url, file: `raw/${file}`, sha256: sha(html), bytes: Buffer.byteLength(html), reusedFromDisk: true });
      return { html, finalUrl: url };
    } catch { /* Fetch any artifact that is missing. */ }
  }
  let last;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = await fetch(url, { headers: { 'User-Agent': 'SoftlineCatalogResearch/1.0 (public catalog)' }, signal: AbortSignal.timeout(30000), redirect: 'follow' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const finalUrl = safeUrl(response.url);
      const html = await response.text();
      if (!html.includes('<html')) throw new Error('No HTML document');
      const path = join(OUT, 'raw', file);
      await writeFile(path, html);
      rawIndex.push({ requestedUrl: url, finalUrl, file: `raw/${file}`, sha256: sha(html), bytes: Buffer.byteLength(html), fetchedAt: new Date().toISOString() });
      return { html, finalUrl };
    } catch (error) {
      last = error;
      await new Promise(resolve => setTimeout(resolve, 500 * attempt));
    }
  }
  errors.push({ url, error: String(last) });
  return null;
}
function jsonProducts($) {
  const products = [];
  $('script[type="application/ld+json"]').each((_, element) => {
    try {
      const node = JSON.parse($(element).text());
      for (const item of node['@graph'] ?? [node]) if (item?.['@type'] === 'Product') products.push(item);
    } catch { /* Other JSON-LD does not affect product extraction. */ }
  });
  return products;
}
function listingLinks(html, pageUrl, vendorSlug) {
  const $ = load(html);
  const families = [];
  $('.b-product-item__title a[href]').each((_, element) => {
    const id = $(element).attr('data-family_id');
    const href = $(element).attr('href');
    if (!href) return;
    try {
      const url = safeUrl(href, pageUrl);
      if (new URL(url).pathname.startsWith(`/${vendorSlug}/`)) {
        const family = /^\d+$/u.test(id ?? '');
        families.push({ id: family ? id : `standalone-${sha(url).slice(0, 16)}`, kind: family ? 'family' : 'standalone-product', url, listingTitle: clean($(element).text()) });
      }
    } catch { /* Ignore links outside the public store. */ }
  });
  const pages = [];
  $('a.js-pagination_link[href]').each((_, element) => {
    try {
      const url = safeUrl($(element).attr('href'), pageUrl);
      if (new URL(url).pathname === `/${vendorSlug}/` && Number(new URL(url).searchParams.get('page')) > 1) pages.push(url);
    } catch { /* Ignore invalid links. */ }
  });
  const state = clean($('.b-store-pagination__state').first().text());
  const total = Number(state.match(/из\s+(\d+)\s+товар/iu)?.[1] ?? 0) || null;
  const viewed = Number(state.match(/посмотрели\s+(\d+)\s+из/iu)?.[1] ?? 0) || null;
  return { families, pages: viewed !== null && total !== null && viewed >= total ? [] : [...new Set(pages)], reportedTotal: total, paginationState: state,
    visibleCards: $('.b-product-item').length, hasLoadMoreControl: $('[class*=load-more],[class*=load_more],[data-action*=more]').length > 0 };
}
function detailRecord(html, url, family) {
  const $ = load(html);
  const products = jsonProducts($);
  const heading = clean($('h1.b-product-head__name').first().text() || $('h1').first().text());
  const canonical = $('link[rel="canonical"]').attr('href');
  if (!heading) throw new Error('Missing product heading');
  if (!canonical || safeUrl(canonical, url) !== url) throw new Error('Canonical URL mismatch');
  const main = products.find(p => clean(p.name) === heading && p.offers?.['@type'] === 'AggregateOffer')
    ?? products.find(p => clean(p.name) === heading && !p.sku)
    ?? products.find(p => clean(p.name) === heading);
  const htmlDescription = clean($('.b-product__description').first().text());
  const description = clean(main?.description) || htmlDescription || null;
  const descriptionSource = clean(main?.description) ? 'product-jsonld' : htmlDescription ? '.b-product__description' : null;
  if (!main && !htmlDescription) throw new Error('No matching product JSON-LD or HTML description');
  const skus = products.filter(p => p.sku && p.offers?.url).map(p => ({
    sku: String(p.sku), name: clean(p.name), description: clean(p.description) || null,
    url: safeUrl(p.offers.url), price: p.offers.price == null ? null : String(p.offers.price),
    priceCurrency: p.offers.priceCurrency ?? null, availability: p.offers.availability ?? null,
    evidence: { sourceUrl: url, locator: 'script[type="application/ld+json"]', artifactSha256: sha(html) },
  }));
  return {
    vendorKey: family.vendorKey, vendor: family.vendor, familyId: family.kind === 'family' ? family.id : null,
    kind: family.kind, listingTitle: family.listingTitle, url,
    name: heading, description, descriptionSource,
    brand: clean(main?.brand?.name) || null,
    aggregateOfferCount: Number(main?.offers?.offerCount) || null,
    embeddedSkuCount: skus.length, skus,
    canonicalUrl: safeUrl(canonical, url),
    evidence: { sourceUrl: url, locator: 'script[type="application/ld+json"]', artifactSha256: sha(html) },
  };
}
async function mapLimit(items, limit, fn) {
  const result = Array(items.length);
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const i = cursor++;
      result[i] = await fn(items[i], i);
    }
  }));
  return result;
}

await mkdir(OUT, { recursive: true });
const listingResults = await mapLimit(vendors, 4, async ([key, label, slug]) => {
  const start = `${ROOT}/${slug}/`;
  const pending = [start];
  const seen = new Set();
  const families = new Map();
  let reportedTotal = null;
  const pageStates = [];
  while (pending.length && seen.size < 30) {
    const url = pending.shift();
    if (seen.has(url)) continue;
    seen.add(url);
    const pageNumber = new URL(url).searchParams.get('page') ?? '1';
    const fetched = await fetchPage(url, `listing-${key}-${pageNumber}.html`);
    if (!fetched) continue;
    const parsed = listingLinks(fetched.html, fetched.finalUrl, slug);
    reportedTotal ??= parsed.reportedTotal;
    pageStates.push({ url, listedProductCount: parsed.families.length, visibleCards: parsed.visibleCards,
      hasLoadMoreControl: parsed.hasLoadMoreControl, state: parsed.paginationState });
    for (const family of parsed.families) families.set(family.id, { ...family, vendorKey: key, vendor: label });
    for (const next of parsed.pages) if (!seen.has(next) && !pending.includes(next)) pending.push(next);
  }
  console.log(`${key}: ${families.size} listed products, ${seen.size} listing pages, total ${reportedTotal ?? '?'}`);
  return { key, label, slug, listingUrl: start, pages: pageStates, reportedTotal, products: [...families.values()], pageLimitReached: pending.length > 0 };
});

const links = listingResults.flatMap(result => result.products);
const records = (await mapLimit(links, 5, async (family, i) => {
  const fetched = await fetchPage(family.url, `detail-${family.vendorKey}-${family.id}.html`);
  if (!fetched) return null;
  try { return detailRecord(fetched.html, fetched.finalUrl, family); }
  catch (error) { errors.push({ url: family.url, error: String(error) }); return null; }
})).filter(Boolean);
const missingSkuDescriptions = records.flatMap(record => record.skus.filter(sku => !sku.description));
await mapLimit(missingSkuDescriptions, 4, async sku => {
  const fetched = await fetchPage(sku.url, `sku-${sha(sku.url).slice(0, 20)}.html`);
  if (!fetched) return;
  const $ = load(fetched.html);
  const matching = jsonProducts($).find(product => product.sku === sku.sku && clean(product.description));
  const description = clean(matching?.description) || clean($('.b-product__description').first().text());
  if (description) {
    sku.description = description;
    sku.evidence = { sourceUrl: sku.url, locator: matching ? 'script[type="application/ld+json"]' : '.b-product__description', artifactSha256: sha(fetched.html) };
  }
});
const byUrl = new Set(records.map(r => r.url));
const coverage = listingResults.map(v => {
  const read = v.products.filter(f => byUrl.has(f.url)).length;
  const pageCardsMatch = v.pages.every(p => p.listedProductCount === p.visibleCards && !p.hasLoadMoreControl);
  const linksComplete = v.reportedTotal !== null && v.reportedTotal === v.products.length && pageCardsMatch && !v.pageLimitReached;
  return { vendorKey: v.key, vendor: v.label, listingUrl: v.listingUrl,
    listingPagesRead: v.pages.length, listingPages: v.pages, reportedListedProductTotal: v.reportedTotal,
    listedProductsDiscovered: v.products.length, listedProductsRead: read,
    familyLinksDiscovered: v.products.filter(f => f.kind === 'family').length,
    standaloneProductsDiscovered: v.products.filter(f => f.kind !== 'family').length,
    embeddedSkuCount: records.filter(r => r.vendorKey === v.key).reduce((n, r) => n + r.embeddedSkuCount, 0),
    listingCoverage: linksComplete && read === v.products.length ? 'complete-against-displayed-total' : 'partial-or-unverified',
    visibleCardCountsMatchExtractedLinks: pageCardsMatch,
    skuCoverage: 'unverified; embedded JSON-LD may omit variants', pageLimitReached: v.pageLimitReached };
});
const snapshot = { schemaVersion: 1, collectedAt: new Date().toISOString(), source: ROOT,
  granularity: 'vendor listing products (families and standalone products) and embedded product JSON-LD SKU records; no configurator enumeration',
  coverage, products: records, skuDescriptionsUnavailable: records.flatMap(record => record.skus.filter(sku => !sku.description).map(sku => sku.url)), errors, rawIndex };
await writeFile(join(OUT, 'catalog.json'), JSON.stringify(snapshot, null, 2));
await writeFile(join(OUT, 'coverage.json'), JSON.stringify({ collectedAt: snapshot.collectedAt, coverage, errors }, null, 2));
console.log(JSON.stringify({ output: join(OUT, 'catalog.json'), vendors: coverage.length, listedProducts: records.length, families: records.filter(r => r.kind === 'family').length, standaloneProducts: records.filter(r => r.kind === 'standalone-product').length, embeddedSkus: records.reduce((n, r) => n + r.embeddedSkuCount, 0), errors: errors.length }));
