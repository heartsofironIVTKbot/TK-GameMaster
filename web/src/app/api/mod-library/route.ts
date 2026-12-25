import { after, connection } from "next/server";
import { recordAudit } from "@/lib/auditLog";
import { getSavedMaps } from "@/lib/customMaps/savedMapStore";
import { statesOf } from "@/lib/mapEditions/editions";
import { editionsChanged, leases } from "@/lib/mapEditions/liveEditions";
import { acceptVersion, decideOn, isBlocked, LibraryRequestError, readWorkshopId, tidyLibrary } from "@/lib/modLibrary/libraryRequests";
import type { SteamAnswer } from "@/lib/modLibrary/libraryReview";
import { libraryRoute } from "@/lib/modLibrary/libraryRoute";
import type { LibraryStore } from "@/lib/modLibrary/libraryStore";
import { writeLibraryTable } from "@/lib/modLibrary/libraryTable";
import { groupVersions, LIBRARY_VERSION, listed, packSize, requestsIn, sizeOf, type LibraryVersion, type OwnersView } from "@/lib/modLibrary/libraryTypes";
import { readDecisions, settleReviews } from "@/lib/modLibrary/reviewTable";
import { undo } from "@/lib/modLibrary/libraryReview";
import { fetchSteamMods } from "@/lib/modLibrary/steamUpdates";
import { TtlCache } from "@/lib/ttlCache";

/**
 * GET  /api/mod-library  — every mod in the library as the visitor's server
 *                          sees it, with its versions and what Steam has.
 * POST /api/mod-library  — list a version whose files were all sent. Unusual
 *                          ones only count for that server until GameMaster's
 *                          owner has said yes (libraryReview.ts).
 */
const steamMods = new TtlCache<Awaited<ReturnType<typeof fetchSteamMods>>>(10 * 60 * 1000, 20);
const megabytes = (bytes: number) => `${Math.max(1, Math.round(bytes / 1e6))} MB`;
const about = ({ fingerprint, workshopId }: LibraryVersion) => ({ fingerprint, workshop_id: workshopId });

/** The versions, with everything the owner decided in Discord done. */
async function upToDate(store: LibraryStore): Promise<LibraryVersion[]> {
  const versions = await store.versions();
  const decisions = await readDecisions(versions);
  if (decisions.length === 0) return versions;
  for (const { id, approve } of decisions) await decideOn(store, id, approve).catch(() => {}); // Another visit was quicker.
  const decided = await store.versions();
  await settleReviews(versions, decided);
  editionsChanged();
  return decided;
}

/** Pages from before an update of the library's rules don't compare a mod
 * with Steam's, and would show pictures from the wrong place. */
function checkPage(request: Request): void {
  if (new URL(request.url).searchParams.get("v") !== LIBRARY_VERSION) throw new LibraryRequestError(409, "GameMaster was updated. Reload this page.");
}

export async function GET(request: Request) {
  await connection();
  return libraryRoute(async (store, user) => {
    checkPage(request);
    const versions = await upToDate(store);
    after(() => writeLibraryTable(versions));
    const ids = [...new Set(versions.flatMap(({ workshopId }) => workshopId ?? []))].sort();
    // Steam being down only means no update notes for now.
    const steam = await steamMods.get(ids.join(), () => fetchSteamMods(ids)).catch(() => undefined);
    const mods = groupVersions(versions, steam, user.guildId);
    const owner: OwnersView | undefined = user.isOwner
      ? { requests: requestsIn(versions), undoable: mods.flatMap(({ key }) => (undo(versions, key).length > 0 ? key : [])), blocked: await store.blocked() }
      : undefined;
    const maps = statesOf((await getSavedMaps()?.all()) ?? [], versions, leases);
    return Response.json({ mods, maps, mayMake: user.doubt === null && !(await isBlocked(store, user)), as: user.as, ...(owner && { owner }) }, { headers: { "Cache-Control": "no-store" } });
  });
}

export async function POST(request: Request) {
  return libraryRoute(async (store, user) => {
    checkPage(request);
    const body = await request.json().catch(() => null);
    const workshopId = readWorkshopId(body);
    // Asked again for every update: ten minutes ago is not good enough here.
    const steam: SteamAnswer = workshopId
      ? await fetchSteamMods([workshopId]).then((mods) => mods.get(workshopId) ?? "hidden", () => "down" as const)
      : "hidden";
    const before = await store.versions();
    const { version, added, trees, waiting } = await acceptVersion(store, user, body, steam);
    if (added) {
      const audit = { guildId: user.guildId, category: "maps" as const, actorId: user.id, actorName: user.name };
      const size = megabytes(trees ? packSize(version.focuses!) : sizeOf(version));
      const who = user.as === "host" ? "a host" : "a mod developer";
      const where = !waiting ? "" : waiting.onlyHere ? ", only for this server" : ", waiting for GameMaster's owner";
      await recordAudit({
        ...audit,
        action: waiting ? "mod_waiting" : "mod_added",
        summary: `${user.name} added ${trees ? `the focus trees of ${version.name}` : version.name} to the mod library (${size}, as ${who}${where})`,
        details: { ...about(version), ...(waiting && { reasons: waiting.reasons }), ...(version.news && { news: version.news.slice(0, 10) }) },
      });
    }
    after(async () => {
      const versions = await store.versions();
      await settleReviews(before, versions);
      await readDecisions(versions);
      if (added) {
        for (const old of await tidyLibrary(store, await getSavedMaps()?.iconsInUse())) {
          await recordAudit({
            guildId: user.guildId, category: "maps", action: "mod_removed", actorId: null, actorName: null,
            summary: `Removed an old copy of ${old.name} from the mod library to make room`, details: about(old),
          });
        }
      }
      await writeLibraryTable(await store.versions());
    });
    const isLive = waiting === null;
    return Response.json({ version: listed(version), waiting: waiting && { reasons: waiting.reasons, onlyHere: waiting.onlyHere === true }, isLive });
  });
}
