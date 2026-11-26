import { procurementSchema, type Coverage, type Procurement, type SourceDocument } from '@forge/domain';
import { readDocument, type ListingReaderTransport } from '@forge/page-reader';
import { extractProcurement, type DiscoveryCheckpoint } from '@forge/extraction';
import type { JsonModel } from '@forge/models';

export type MarketplaceId = 'b2b-center' | 'fabrikant';
export type ListingSnapshot = { url: string; html: string; observedAt: string; provenance: 'live' | 'replay' | 'mock' };
export type DiscoveredLink = { sourceId: MarketplaceId; externalId: string; url: string };
export type Discovery = { links: DiscoveredLink[]; coverage: Coverage };

/** A site-specific URL census, with partial coverage until pagination and page shape are validated live. */
export function discoverLinks(sourceId: MarketplaceId, listing: ListingSnapshot): Discovery {
  const host = sourceId === 'b2b-center' ? 'www.b2b-center.ru' : 'soap4.fabrikant.ru';
  const links = new Map<string, DiscoveredLink>();
  for (const match of listing.html.matchAll(/<a\b[^>]*\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/giu)) {
    const href = (match[1] ?? match[2] ?? match[3] ?? '').replaceAll('&amp;', '&');
    let url: URL;
    try { url = new URL(href, listing.url); } catch { continue; }
    if (url.protocol !== 'https:' || url.hostname !== host) continue;
    let externalId: string | undefined;
    if (sourceId === 'b2b-center') externalId = /^\/market\/[^/]+\/tender-(\d+)\/?$/u.exec(url.pathname)?.[1];
    else externalId = /^\/44\/procedure\/[a-z0-9-]+\/(\d+)\/?$/iu.exec(url.pathname)?.[1];
    if (!externalId) continue;
    url.hash = ''; url.search = '';
    links.set(externalId, { sourceId, externalId, url: url.href });
  }
  return { links: [...links.values()], coverage: { sourceId, url: listing.url, checkedAt: listing.observedAt, status: links.size === 0 ? 'failed' : 'partial', discovered: links.size, read: 0, detail: links.size === 0 ? 'No recognized procedure links; empty listing and changed layout cannot be distinguished' : 'Only recognized links on this page; pagination and site layout have not been validated live', provenance: listing.provenance } };
}

export type SourceScan = { procurements: Procurement[]; documents: SourceDocument[]; coverage: Coverage; errors: { url: string; stage: 'listing' | 'read' | 'extraction'; detail: string }[]; discovery: Record<string, DiscoveryCheckpoint> };

function unparsed(link: DiscoveredLink, observedAt: string, provenance: 'live' | 'replay' | 'mock', documentId: string, detail: string): Procurement {
  return procurementSchema.parse({ id: `${link.sourceId}:${link.externalId}`, externalId: link.externalId, sourceId: link.sourceId, url: link.url, title: `Не разобрано: ${link.externalId}`, customer: null, observedAt, publishedAt: null, deadline: null, provenance, documentId, status: 'unknown', amountKopecks: null, currency: null, isSoftware: null, simplified: null, mspOnly: null, hasSpecification: null, payment: null, contract: null, delivery: null, quoteValidUntil: null, items: [], features: [{ featureId: 'extraction.complete', status: 'known', value: false, evidence: [] }, { featureId: 'scan.error', status: 'known', value: detail, evidence: [] }] });
}

/** One bounded listing page. Coverage is always partial unless a future site adapter proves pagination. */
export async function runSourceScan(sourceId: MarketplaceId, listingUrl: string, options: { reader: ListingReaderTransport; fixedModel: JsonModel; discoveryModel?: JsonModel; observedAt: string; provenance: 'live' | 'replay' | 'mock'; maxLinks?: number; discoveryBudget?: number }): Promise<SourceScan> {
  const empty: SourceScan = { procurements: [], documents: [], coverage: { sourceId, url: listingUrl, checkedAt: options.observedAt, status: 'failed', discovered: 0, read: 0, detail: 'Listing read failed', provenance: options.provenance }, errors: [], discovery: {} };
  let listing: { url: string; html: string; observedAt: string };
  try { listing = await options.reader.readHtml(listingUrl); }
  catch (error) { empty.errors.push({ url: listingUrl, stage: 'listing', detail: error instanceof Error ? error.message : 'Unknown read error' }); return empty; }
  const found = discoverLinks(sourceId, { ...listing, provenance: options.provenance });
  const limit = options.maxLinks ?? 25;
  if (!Number.isSafeInteger(limit) || limit < 0) throw new Error('Invalid scan link limit');
  const result: SourceScan = { procurements: [], documents: [], coverage: found.coverage, errors: [], discovery: {} };
  for (const link of found.links.slice(0, limit)) {
    let document: SourceDocument;
    try { document = await readDocument(link.url, { reader: options.reader, observedAt: options.observedAt, provenance: options.provenance }); }
    catch (error) { const detail = error instanceof Error ? error.message : 'Unknown read error'; result.errors.push({ url: link.url, stage: 'read', detail }); result.procurements.push(unparsed(link, options.observedAt, options.provenance, `unread:${link.sourceId}:${link.externalId}`, detail)); continue; }
    result.documents.push(document);
    try {
      const extracted = await extractProcurement({ sourceId, externalId: link.externalId, document, fixedModel: options.fixedModel, discoveryModel: options.discoveryModel, discoveryBudget: options.discoveryBudget });
      result.procurements.push(extracted.procurement);
      result.discovery[link.externalId] = extracted.discovery;
    } catch (error) { const detail = error instanceof Error ? error.message : 'Unknown extraction error'; result.errors.push({ url: link.url, stage: 'extraction', detail }); result.procurements.push(unparsed(link, document.observedAt, options.provenance, document.id, detail)); }
  }
  result.coverage = { ...found.coverage, read: result.documents.length, detail: `Recognized ${found.links.length} links on one listing page; read ${result.documents.length}; extracted ${result.procurements.length}; ${result.errors.length} errors. Pagination unverified.` };
  return result;
}
