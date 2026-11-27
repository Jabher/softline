import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { load } from '../packages-processing-steps/source-softline/node_modules/cheerio/dist/esm/index.js';
const hash = text => createHash('sha256').update(text).digest('hex');
const procurementText = await readFile('outputs/b2b-live/dataset.json', 'utf8');
const procurements = JSON.parse(procurementText).procurements;
const html = await readFile('outputs/softline-catalog/kaspersky.html', 'utf8');
const $ = load(html);
const catalog = [];
$('.b-product-item__title a[data-family_id]').each((_, el) => {
  const id = $(el).attr('data-family_id');
  if (catalog.some(p => p.id === `softline:${id}`)) return;
  catalog.push({ id: `softline:${id}`, kind: 'family', name: $(el).text().replace(/\s+/gu, ' ').trim(), url: new URL($(el).attr('href'), 'https://store.softline.ru').href, evidence: { artifactSha256: hash(html), locator: `.b-product-item__title a[data-family_id="${id}"]`, sourceUrl: 'https://store.softline.ru/kaspersky/' }, variants: 'not-read' });
});
const astra = JSON.parse(await readFile('outputs/softline-catalog/astra.json', 'utf8'));
const record = astra.records[0];
if (record.kind !== 'catalog-product' || record.data.title.state !== 'known') throw new Error('Missing Astra family');
catalog.push({ id: 'softline:astra-se', kind: 'family', name: record.data.title.value, url: astra.sourceUrl, evidence: record.data.title.evidence[0], variants: 'not-read' });
// Curated judgments are independent of the retrieval algorithm. Match means same named
// family, never SKU compatibility, substitution eligibility, or readiness to quote.
const specs = [
  ['astra', 'l0373100122126000077-1', null, 'softline:astra-se', 'Explicit Astra Linux Special Edition; license variant is unknown'],
  ['standard', 'l15466905-3-9-1', null, 'softline:341252', 'Explicit Kaspersky Standard renewal; not business Endpoint Security Standard'],
  ['cryptopro', 'l15466919-3-9-1', 1, null, 'Explicit CryptoPro CSP license; no CryptoPro families in this candidate pool'],
  ['usergate', 'l0318300554426000319-1', null, null, 'Explicit UserGate; no UserGate families in this candidate pool'],
  ['dallas', 'l0335200007526000141-1', null, null, 'Explicit Dallas Lock; no Dallas Lock families in this candidate pool'],
  ['secret-net', 'l15466595-3-9-1', 0, null, 'Explicit Secret Net Studio; no such family in this candidate pool'],
  ['toner', 'l15466595-3-9-1', 1, null, 'Hardware consumable line, not a software family'],
  ['ambiguous-kaspersky', 'l2131242-2-15-1', null, 'unknown', 'Vendor and renewal alone do not identify a product family'],
  ['unspecified-software', 'l32616630892-1', null, 'unknown', 'No product identity; requires specification'],
];
const queries = specs.map(([id, external, itemIndex, expected, rationale]) => {
  const p = procurements.find(p => p.id === `b2b-center:aggregate:${external}`);
  if (!p) throw new Error(`Missing source ${external}`);
  const item = itemIndex === null ? null : p.items[itemIndex];
  if (itemIndex !== null && !item) throw new Error('Missing item');
  return { id, procurementId: p.id, itemId: item?.id ?? null, text: item?.name ?? p.title, context: p.title, sourceUrl: p.url, observedAt: p.observedAt, evidence: { artifactSha256: hash(procurementText), artifact: 'outputs/b2b-live/dataset.json', locator: `procurements[id=${p.id}]${item ? `.items[id=${item.id}].name` : '.title'}` }, expectedFamily: expected, rationale, skuCompatibility: 'unknown' };
});
const pairs = queries.flatMap(q => catalog.map(c => ({ queryId: q.id, candidateId: c.id, label: q.expectedFamily === 'unknown' ? 'insufficient-evidence' : q.expectedFamily === c.id ? 'same-family' : 'different-family', rationale: q.rationale })));
for (const q of queries) if (q.expectedFamily && q.expectedFamily !== 'unknown' && !catalog.some(c => c.id === q.expectedFamily)) throw new Error('Positive catalog family missing');
await writeFile('packages-datasets/matching-validation/dataset.json', JSON.stringify({ version: 1, task: 'Named product family retrieval; not SKU substitution or procurement eligibility', annotation: { author: 'assistant', status: 'provisional-needs-human-review', source: 'manually selected explicit identities in saved public data', split: 'development-only' }, catalog, queries, pairs }, null, 2));
console.log(JSON.stringify({ queries: queries.length, catalog: catalog.length, pairs: pairs.length, labels: Object.fromEntries(['same-family','different-family','insufficient-evidence'].map(k=>[k,pairs.filter(p=>p.label===k).length])) }));
