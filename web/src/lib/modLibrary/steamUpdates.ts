// Asks Steam about mods: what they are called, when they were last updated and
// how big they are. Free, needs no key, and sends nothing but the mods' public
// Workshop numbers and names.
import { STEAM_GAME, WORKSHOP_ID, type SteamFind, type SteamMod } from "./libraryTypes.ts";

const DETAILS = "https://api.steampowered.com/ISteamRemoteStorage/GetPublishedFileDetails/v1/";
const PAGE = "https://steamcommunity.com/sharedfiles/filedetails/?id=";
const SEARCH = "https://steamcommunity.com/workshop/browse/?";
const AT_ONCE = 100;

interface Details {
  publishedfileid?: string;
  result?: number;
  title?: string;
  time_updated?: number;
  file_size?: string | number;
  consumer_app_id?: number;
  subscriptions?: number;
  /** 0 is for everyone. */
  visibility?: number;
}

async function askDetails(ids: readonly string[], request: typeof fetch): Promise<Details[]> {
  const body = new URLSearchParams({ itemcount: String(ids.length) });
  ids.forEach((id, index) => body.set(`publishedfileids[${index}]`, id));
  const answer = await request(DETAILS, { method: "POST", body, signal: AbortSignal.timeout(10_000) });
  if (!answer.ok) throw new Error(`Steam answered ${answer.status}`);
  const { response } = (await answer.json()) as { response?: { publishedfiledetails?: Details[] } };
  return response?.publishedfiledetails ?? [];
}

const steamMod = ({ title, time_updated, file_size, visibility }: Details): SteamMod => ({
  name: (title ?? "").trim(), updated: (time_updated ?? 0) * 1000, size: Number(file_size) || 0, ...(visibility && { unlisted: true }),
});

/** Workshop number → what Steam says about it. Mods hidden on Steam are left
 * out: nobody can ask about those. */
export async function fetchSteamMods(workshopIds: readonly string[], request: typeof fetch = fetch): Promise<Map<string, SteamMod>> {
  const ids = [...new Set(workshopIds)].filter((id) => WORKSHOP_ID.test(id));
  const mods = new Map<string, SteamMod>();
  for (let start = 0; start < ids.length; start += AT_ONCE) {
    for (const details of await askDetails(ids.slice(start, start + AT_ONCE), request)) {
      if (details.publishedfileid && details.result === 1 && details.time_updated) mods.set(details.publishedfileid, steamMod(details));
    }
  }
  return mods;
}

/** The numbers under "Required items" on a mod's Steam page: what a sub-mod
 * goes on top of. Empty when Steam doesn't say. */
export async function fetchNeeded(workshopId: string, request: typeof fetch = fetch): Promise<string[]> {
  if (!WORKSHOP_ID.test(workshopId)) return [];
  const answer = await request(PAGE + workshopId, { signal: AbortSignal.timeout(10_000) });
  if (!answer.ok) return [];
  const page = await answer.text();
  const start = page.indexOf('id="RequiredItems"');
  if (start < 0) return [];
  // The box ends well before the next one starts.
  const next = page.indexOf('class="panel"', start);
  const box = page.slice(start, next > start ? next : start + 20_000);
  const ids = [...box.matchAll(/filedetails\/\?id=(\d+)/g)].map(([, id]) => id);
  return [...new Set(ids)].filter((id) => WORKSHOP_ID.test(id) && id !== workshopId);
}

const plain = (name: string) => name.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim() || name.trim().toLowerCase();

/** "The Great War Redux - 1.19.*" is only called that in the game's launcher. */
const VERSION = /[\s([-]*\bv?\d+(\.[\d*x]+)+[\s)\]]*$/i;
const withoutVersion = (name: string) => name.replace(VERSION, "").trim() || name;

/** The mod with this name: a save says no more about its mods. Copies and
 * translations often share a name, so the one most people have counts. */
export async function searchSteam(name: string, request: typeof fetch = fetch): Promise<SteamFind | null> {
  const answer = await request(SEARCH + new URLSearchParams({ appid: String(STEAM_GAME), searchtext: withoutVersion(name), browsesort: "textsearch", section: "readytouseitems" }), {
    signal: AbortSignal.timeout(10_000),
  });
  if (!answer.ok) throw new Error(`Steam answered ${answer.status}`);
  const hits = [...(await answer.text()).matchAll(/filedetails\/\?id=(\d+)/g)].map(([, id]) => id);
  const ids = [...new Set(hits)].filter((id) => WORKSHOP_ID.test(id)).slice(0, AT_ONCE);
  if (ids.length === 0) return null;
  const mods = (await askDetails(ids, request))
    .filter(({ result, consumer_app_id }) => result === 1 && consumer_app_id === STEAM_GAME)
    .sort((a, b) => (b.subscriptions ?? 0) - (a.subscriptions ?? 0));
  const called = (wanted: string, of: (title: string) => string) => mods.find(({ title }) => plain(of(title ?? "")) === plain(wanted));
  const best = called(name, (title) => title) ?? called(withoutVersion(name), withoutVersion);
  return best?.publishedfileid ? { id: best.publishedfileid, ...steamMod(best) } : null;
}

/** Answers are kept for a while: several hosts bring saves of the same game. */
const KEPT_FOR = 6 * 3600e3;
const MOST_KEPT = 500;
const kept = new Map<string, { until: number; answer: Promise<SteamFind | null> }>();

export function findOnSteam(name: string, request: typeof fetch = fetch, now = Date.now()): Promise<SteamFind | null> {
  const key = name.trim().toLowerCase();
  const before = kept.get(key);
  if (before && before.until > now) return before.answer;
  if (kept.size >= MOST_KEPT) kept.clear();
  const answer = searchSteam(name.trim(), request);
  kept.set(key, { until: now + KEPT_FOR, answer });
  // Steam not answering says nothing about the mod.
  answer.catch(() => kept.delete(key));
  return answer;
}
