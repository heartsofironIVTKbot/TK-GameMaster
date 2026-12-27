/**
 * How many people have the Great Game's map open. Every open page says so now
 * and then with an id it made up; one that hasn't for a while is gone. Kept in
 * memory only (the site runs as one server), nothing about anyone is saved.
 */

/** How often a page says it's still there, and how long one that doesn't still counts. */
export const PING_MS = 45_000;
export const GONE_MS = 110_000;
/** Pages counted per event, and per address (so one person can't make up a crowd). */
const MOST = 3000;
const MOST_PER_ADDRESS = 25;

export const PAGE_RE = /^[\w-]{8,40}$/;

type Pages = Map<string, { at: number; address: string | null }>;

const events = ((globalThis as { __ggWatching?: Map<string, Pages> }).__ggWatching ??= new Map());

/** Counts this page in; how many there are now. */
export function watch(slug: string, page: string, address: string | null, now = Date.now()): number {
  let pages = events.get(slug);
  if (!pages) events.set(slug, (pages = new Map()));
  let sameAddress = 0;
  for (const [id, seen] of pages) {
    if (now - seen.at > GONE_MS) pages.delete(id);
    else if (address && id !== page && seen.address === address) sameAddress += 1;
  }
  if (pages.has(page) || (pages.size < MOST && sameAddress < MOST_PER_ADDRESS)) pages.set(page, { at: now, address });
  return pages.size;
}
