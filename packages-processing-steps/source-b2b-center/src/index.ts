import { normalizeHtml, parserVersion, identifyCard } from './normalize.js';
export { normalizeHtml, parserVersion, identifyCard, htmlSnapshotSchema } from './normalize.js';
import { discoverHtmlLinks, type SourcePlugin } from '@forge/source-contract';
export const plugin: SourcePlugin = {
  id: 'b2b-center', version: parserVersion, label: 'B2B-Center',
  adapter: { kind: 'full', normalize: normalizeHtml, discover: listing => discoverHtmlLinks('b2b-center', listing, url => {
    return identifyCard(url);
  }) },
};
export { parseListing } from './listing.js';
