import { after } from "next/server";
import { scenarioOf } from "@/data/scenarioData";
import { loadShipped } from "@/data/scenarioFiles";
import { recordAudit } from "@/lib/auditLog";
import { DRAWING_SIZE, tidyMaps } from "@/lib/customMaps/savedMapRequests";
import { getSavedMaps, type SavedMapStore } from "@/lib/customMaps/savedMapStore";
import { acceptEdition, checkMaker, undoEdition, type ShippedMap } from "@/lib/mapEditions/editions";
import { isBuiltIn } from "@/lib/mapEditions/editionTypes";
import { editionsChanged, idsInUse, leases } from "@/lib/mapEditions/liveEditions";
import type { MapWithTrees } from "@/lib/mapVersions";
import { LibraryRequestError } from "@/lib/modLibrary/libraryRequests";
import { libraryRoute } from "@/lib/modLibrary/libraryRoute";
import type { LibraryStore } from "@/lib/modLibrary/libraryStore";
import type { LibraryUser } from "@/lib/modLibrary/libraryUser";

/**
 * POST   /api/map-editions/<map>  — "I am making this map": nobody else does
 *                                   for a while.
 * PUT    /api/map-editions/<map>  — a finished one, after sending its pictures
 *                                   and focus trees. Every server gets it.
 * DELETE /api/map-editions/<map>  — back to the one before. Only for
 *                                   GameMaster's owner.
 */
type Context = { params: Promise<{ map: string }> };

const answer = async (context: Context, work: (map: MapWithTrees, store: SavedMapStore, library: LibraryStore, user: LibraryUser) => Promise<void>) => {
  const { map } = await context.params;
  return libraryRoute(async (library, user) => {
    const store = getSavedMaps();
    if (!store || !isBuiltIn(map)) throw new LibraryRequestError(404, "No such map");
    await work(map, store, library, user);
    return Response.json({ ok: true });
  });
};

const log = (user: LibraryUser, map: MapWithTrees, action: string, what: string, details: Record<string, unknown>) =>
  recordAudit({
    guildId: user.guildId, category: "maps", action, actorId: user.id, actorName: user.name,
    summary: `${user.name} ${what} ${scenarioOf(map).label} for every server`, details: { map, ...details },
  });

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
    const [{ default: names }, shipped] = await Promise.all([import("@/data/nationNames.json"), loadShipped(map)]);
    const facts = { label: scenarioOf(map).label, names: names[map] as Record<string, string>, shipped: shipped as ShippedMap };
    const { id, edition } = await acceptEdition(store, library, user, map, facts, new Uint8Array(await request.arrayBuffer())).finally(() => leases.drop(map, user));
    editionsChanged();
    await log(user, map, "map_updated", "updated the map", { map_id: id, ...(edition.gone.length > 0 && { gone: edition.gone }) });
    after(() => tidyMaps(store, idsInUse).catch((error: unknown) => console.error("[map-editions] tidying failed:", error)));
  });
}

export async function DELETE(_request: Request, context: Context) {
  return answer(context, async (map, store, library, user) => {
    if (!user.isOwner) throw new LibraryRequestError(403, "Only GameMaster's owner can do this.");
    const { id } = await undoEdition(store, map, await library.versions());
    editionsChanged();
    await log(user, map, "map_undone", "took back the last update of the map", { map_id: id });
  });
}
