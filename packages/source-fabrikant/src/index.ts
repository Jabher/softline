import { discoverHtmlLinks, type SourcePlugin } from '@forge/source-contract';
export const plugin: SourcePlugin = {
  id: 'fabrikant', version: '0.1.0', label: 'Фабрикант',
  adapter: { kind: 'listing', discover: listing => discoverHtmlLinks('fabrikant', listing, url => {
    if (url.hostname !== 'soap4.fabrikant.ru') return null;
    return /^\/44\/procedure\/[a-z0-9-]+\/(\d+)\/?$/iu.exec(url.pathname)?.[1] ?? null;
  }) },
};
