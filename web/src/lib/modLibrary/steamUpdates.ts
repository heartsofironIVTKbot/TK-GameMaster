// Asks Steam when mods were last updated. Free, needs no key, and sends
// nothing but the mods' public Workshop numbers.
import { WORKSHOP_ID } from "./libraryTypes.ts";

const URL = "https://api.steampowered.com/ISteamRemoteStorage/GetPublishedFileDetails/v1/";
const AT_ONCE = 100;

/** Workshop number → time of its last update, in milliseconds. Mods hidden
 * on Steam are left out: nobody can ask about those. */
export async function fetchSteamDates(workshopIds: readonly string[], request: typeof fetch = fetch): Promise<Map<string, number>> {
  const ids = [...new Set(workshopIds)].filter((id) => WORKSHOP_ID.test(id));
  const dates = new Map<string, number>();
  for (let start = 0; start < ids.length; start += AT_ONCE) {
    const some = ids.slice(start, start + AT_ONCE);
    const body = new URLSearchParams({ itemcount: String(some.length) });
    some.forEach((id, index) => body.set(`publishedfileids[${index}]`, id));
    const answer = await request(URL, { method: "POST", body, signal: AbortSignal.timeout(10_000) });
    if (!answer.ok) throw new Error(`Steam answered ${answer.status}`);
    const { response } = (await answer.json()) as {
      response?: { publishedfiledetails?: { publishedfileid?: string; result?: number; time_updated?: number }[] };
    };
    for (const { publishedfileid, result, time_updated } of response?.publishedfiledetails ?? []) {
      if (publishedfileid && result === 1 && time_updated) dates.set(publishedfileid, time_updated * 1000);
    }
  }
  return dates;
}
