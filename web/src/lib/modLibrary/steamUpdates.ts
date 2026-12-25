// Asks Steam about mods: what they are called, when they were last updated and
// how big they are. Free, needs no key, and sends nothing but the mods' public
// Workshop numbers.
import { WORKSHOP_ID, type SteamMod } from "./libraryTypes.ts";

const DETAILS = "https://api.steampowered.com/ISteamRemoteStorage/GetPublishedFileDetails/v1/";
const PAGE = "https://steamcommunity.com/sharedfiles/filedetails/?id=";
const AT_ONCE = 100;

interface Details {
  publishedfileid?: string;
  result?: number;
  title?: string;
  time_updated?: number;
  file_size?: string | number;
}

/** Workshop number → what Steam says about it. Mods hidden on Steam are left
 * out: nobody can ask about those. */
export async function fetchSteamMods(workshopIds: readonly string[], request: typeof fetch = fetch): Promise<Map<string, SteamMod>> {
  const ids = [...new Set(workshopIds)].filter((id) => WORKSHOP_ID.test(id));
  const mods = new Map<string, SteamMod>();
  for (let start = 0; start < ids.length; start += AT_ONCE) {
    const some = ids.slice(start, start + AT_ONCE);
    const body = new URLSearchParams({ itemcount: String(some.length) });
    some.forEach((id, index) => body.set(`publishedfileids[${index}]`, id));
    const answer = await request(DETAILS, { method: "POST", body, signal: AbortSignal.timeout(10_000) });
    if (!answer.ok) throw new Error(`Steam answered ${answer.status}`);
    const { response } = (await answer.json()) as { response?: { publishedfiledetails?: Details[] } };
    for (const { publishedfileid, result, title, time_updated, file_size } of response?.publishedfiledetails ?? []) {
      if (!publishedfileid || result !== 1 || !time_updated) continue;
      mods.set(publishedfileid, { name: (title ?? "").trim(), updated: time_updated * 1000, size: Number(file_size) || 0 });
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
