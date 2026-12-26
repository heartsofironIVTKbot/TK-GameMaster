import { after } from "next/server";
import { scenarioOf } from "@/data/scenarioData";
import { loadShipped } from "@/data/scenarioFiles";
import { recordAudit } from "@/lib/auditLog";
import { DRAWING_SIZE, tidyMaps } from "@/lib/customMaps/savedMapRequests";
import { getSavedMaps, type SavedMapStore } from "@/lib/customMaps/savedMapStore";
import { acceptEdition, checkMaker, undoEdition, type ShippedMap } from "@/lib/mapEditions/editions";
import { isBuiltIn, isModeMap, modsOf, type MadeMapId } from "@/lib/mapEditions/editionTypes";
import { editionsChanged, idsInUse, leases } from "@/lib/mapEditions/liveEditions";
import { LibraryRequestError } from "@/lib/modLibrary/libraryRequests";
import { libraryRoute } from "@/lib/modLibrary/libraryRoute";
import type { LibraryStore } from "@/lib/modLibrary/libraryStore";
import type { LibraryUser } from "@/lib/modLibrary/libraryUser";
import { acceptModeMap, choicesOn } from "@/lib/modModes/modeMaps";
import { refreshModModes } from "@/lib/modModes/modModes";

/**
 * POST   /api/map-editions/<map>  — "I am making this map": nobody else does
 *                                   for a while.
 * PUT    /api/map-editions/<map>  — a finished one, after sending its pictures
 *                                   and focus trees. Every server gets it.
 * DELETE /api/map-editions/<map>  — back to the one before. Only for
 *                                   GameMaster's owner.
 * GET    /api/map-editions/mod-<number>  — what was decided about the nations
 *                                   of a mod's own game mode, for making it again.
 * <map>: a built-in one, or "mod-<number>" for that of a mod's game mode.
 */
type Context = { params: Promise<{ map: string }> };

const answer = async (context: Context, work: (map: MadeMapId, store: SavedMapStore, library: LibraryStore, user: LibraryUser) => Promise<object | void>) => {
  const { map } = await context.params;
  return libraryRoute(async (library, user) => {
    const store = getSavedMaps();
    if (!store || !(isBuiltIn(map) || isModeMap(map))) throw new LibraryRequestError(404, "No such map");
    return Response.json((await work(map, store, library, user)) ?? { ok: true }, { headers: { "Cache-Control": "no-store" } });
  });
};

const log = async (user: LibraryUser, library: LibraryStore, map: MadeMapId, action: string, what: string, details: Record<string, unknown>) => {
  const name = isModeMap(map) ? ((await library.versions()).find(({ workshopId }) => workshopId === modsOf(map)[0])?.name ?? map) : scenarioOf(map).label;
  await recordAudit({
    guildId: user.guildId, category: "maps", action, actorId: user.id, actorName: user.name,
    summary: `${user.name} ${what} ${name} for every server`, details: { map, ...details },
  });
};

export async function GET(_request: Request, context: Context) {
  return answer(context, async (map, store, library) => {
    if (!isModeMap(map)) throw new LibraryRequestError(404, "No such map");
    return { choices: await choicesOn(store, library, map) };
  });
}

export async function POST(_request: Request, context: Context) {
  return answer(context, async (map, store, library, user) => {
    await checkMaker(store, library, user, map);
    const other = leases.take(map, user);
    if (other) throw new LibraryRequestError(409, `${other} is updating this map right now.`);
  });
}

export async function PUT(request: Request, context: Context) {
  return answer(context, async (map, store, library, user) => {
    const size = Number(request.headers.get("content-length") ?? NaN);
    if (!(size <= DRAWING_SIZE)) throw new LibraryRequestError(413, "This map is too big to save");
    const accept = async (body: Uint8Array) => {
      if (isModeMap(map)) return acceptModeMap(store, library, user, map, body);
      const [{ default: names }, shipped] = await Promise.all([import("@/data/nationNames.json"), loadShipped(map)]);
      const facts = { label: scenarioOf(map).label, names: names[map] as Record<string, string>, shipped: shipped as ShippedMap };
      return acceptEdition(store, library, user, map, facts, body);
    };
    const { id, edition } = await accept(new Uint8Array(await request.arrayBuffer())).finally(() => leases.drop(map, user));
    if (isModeMap(map)) await refreshModModes();
    else editionsChanged();
    await log(user, library, map, "map_updated", "updated the map", { map_id: id, ...(edition.gone.length > 0 && { gone: edition.gone }) });
    after(() => tidyMaps(store, idsInUse).catch((error: unknown) => console.error("[map-editions] tidying failed:", error)));
  });
}

export async function DELETE(_request: Request, context: Context) {
  return answer(context, async (map, store, library, user) => {
    if (!user.isOwner || isModeMap(map)) throw new LibraryRequestError(403, "Only GameMaster's owner can do this.");
    const { id } = await undoEdition(store, map, await library.versions());
    editionsChanged();
    await log(user, library, map, "map_undone", "took back the last update of the map", { map_id: id });
  });
}
