import { load } from 'cheerio';
import { listingSnapshotSchema } from '@forge/source-contract';
import { plugin } from './index.js';
import { createSourceRegistry } from '@forge/source-contract';

export function parseListing(raw: unknown) {
  const snapshot = listingSnapshotSchema.parse(raw);
  const $ = load(snapshot.html);
  const page = Number($('#Page').attr('value'));
  const size = Number($('#PageSize').attr('value'));
  const total = Number($('#AllCount').attr('value'));
  if (![page, size, total].every(Number.isSafeInteger) || page < 1 || size < 1 || total < 0) throw new Error('Pagination metadata missing or changed');
  const discovery = createSourceRegistry([plugin]).discover('b2b-center', snapshot);
  if (!discovery.links.length && total > 0) throw new Error('Nonempty listing has no recognized card links');
  const next = page * size < total ? new URL(snapshot.url) : null;
  next?.searchParams.set('page', String(page + 1));
  return { ...discovery, page, total, nextUrl: next?.href ?? null };
}
