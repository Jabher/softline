import { z } from 'zod';
import { observationSchema, sourceIdSchema } from './schema.js';
export * from './schema.js';

export const listingSnapshotSchema = z.strictObject({ url: z.url(), html: z.string(), observedAt: z.iso.datetime(), provenance: z.enum(['live', 'replay', 'mock']) });
export const discoveredLinkSchema = z.strictObject({ sourceId: sourceIdSchema, externalId: z.string().min(1), url: z.url() });
export const discoverySchema = z.strictObject({
  links: z.array(discoveredLinkSchema),
  coverage: z.strictObject({ sourceId: sourceIdSchema, url: z.url(), checkedAt: z.iso.datetime(), status: z.enum(['complete', 'partial', 'failed']), discovered: z.number().int().nonnegative(), read: z.number().int().nonnegative(), detail: z.string(), provenance: z.enum(['live', 'replay', 'mock']) }),
});
export type ListingSnapshot = z.infer<typeof listingSnapshotSchema>;
export type DiscoveredLink = z.infer<typeof discoveredLinkSchema>;
export type Discovery = z.infer<typeof discoverySchema>;
type Discover = (listing: ListingSnapshot) => unknown;
type Normalize = (input: unknown) => unknown;
export type SourcePlugin = {
  id: string; version: string; label: string;
  adapter:
    | { kind: 'prepared'; reason: string }
    | { kind: 'listing'; discover: Discover }
    | { kind: 'normalizer'; normalize: Normalize }
    | { kind: 'full'; discover: Discover; normalize: Normalize };
};
export class SourceCapabilityError extends Error {
  constructor(readonly sourceId: string, readonly capability: string, message: string) { super(message); this.name = 'SourceCapabilityError'; }
}

/** Plugins are explicit trusted imports; configuration never loads arbitrary module paths. */
export function createSourceRegistry(plugins: readonly SourcePlugin[]) {
  const entries = new Map<string, SourcePlugin>();
  for (const plugin of plugins) {
    sourceIdSchema.parse(plugin.id);
    if (!plugin.version || !plugin.label) throw new Error('Source metadata is incomplete');
    if (entries.has(plugin.id)) throw new Error(`Duplicate source plugin: ${plugin.id}`);
    entries.set(plugin.id, { ...plugin, adapter: { ...plugin.adapter } });
  }
  function get(id: string): SourcePlugin {
    const plugin = entries.get(id);
    if (!plugin) throw new SourceCapabilityError(id, 'registration', `Unknown source plugin: ${id}`);
    return plugin;
  }
  return {
    requireCapability(id: string, capability: 'listing' | 'normalization'): void {
      const { adapter } = get(id);
      const supported = adapter.kind === 'full' || (capability === 'listing' ? adapter.kind === 'listing' : adapter.kind === 'normalizer');
      if (!supported) throw new SourceCapabilityError(id, capability, adapter.kind === 'prepared' ? adapter.reason : `${capability} is not implemented`);
    },
    list: () => [...entries.values()].map(p => ({ id: p.id, label: p.label, version: p.version, capabilities: { listing: p.adapter.kind === 'listing' || p.adapter.kind === 'full', normalization: p.adapter.kind === 'normalizer' || p.adapter.kind === 'full' } })),
    discover(id: string, input: unknown): Discovery {
      const { adapter } = get(id);
      if (adapter.kind !== 'listing' && adapter.kind !== 'full') throw new SourceCapabilityError(id, 'listing', adapter.kind === 'prepared' ? adapter.reason : 'Listing discovery is not implemented');
      const listing = listingSnapshotSchema.parse(input);
      const result = discoverySchema.parse(adapter.discover(listing));
      if (result.coverage.sourceId !== id || result.links.some(link => link.sourceId !== id)) throw new Error('Plugin returned another source identity');
      if (result.coverage.discovered !== result.links.length || result.coverage.read > result.coverage.discovered) throw new Error('Invalid discovery coverage counts');
      return result;
    },
    normalize(id: string, input: unknown) {
      const plugin = get(id);
      if (plugin.adapter.kind !== 'normalizer' && plugin.adapter.kind !== 'full') throw new SourceCapabilityError(id, 'normalization', 'Normalization is not implemented');
      const observation = observationSchema.parse(plugin.adapter.normalize(input));
      if (observation.observedVia.platform !== id || observation.parserVersion !== plugin.version) throw new Error('Observation identity/version does not match plugin');
      return observation;
    },
  };
}
export type SourceRegistry = ReturnType<typeof createSourceRegistry>;

/** URL census only: never claims pagination coverage or extraction completeness. */
export function discoverHtmlLinks(sourceId: string, listing: ListingSnapshot, identify: (url: URL) => string | null): Discovery {
  const links = new Map<string, DiscoveredLink>();
  for (const match of listing.html.matchAll(/<a\b[^>]*\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/giu)) {
    const href = (match[1] ?? match[2] ?? match[3] ?? '').replaceAll('&amp;', '&');
    let url: URL;
    try { url = new URL(href, listing.url); } catch { continue; }
    if (url.protocol !== 'https:' || url.username || url.password) continue;
    const externalId = identify(url);
    if (!externalId) continue;
    url.hash = ''; url.search = '';
    links.set(externalId, { sourceId, externalId, url: url.href });
  }
  return { links: [...links.values()], coverage: { sourceId, url: listing.url, checkedAt: listing.observedAt, status: links.size ? 'partial' : 'failed', discovered: links.size, read: 0, detail: links.size ? 'Recognized links on one page only; pagination is unverified' : 'No recognized links; empty listing cannot be distinguished from changed markup', provenance: listing.provenance } };
}

export * from "./notice.js";
