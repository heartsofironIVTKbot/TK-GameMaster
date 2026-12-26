import { after, connection } from "next/server";
import { recordAudit } from "@/lib/auditLog";
import { hostServersOf } from "@/lib/currentGuild";
import { canPlayCustomMaps } from "@/lib/customMaps/gameMap";
import { isStaffHere } from "@/lib/customMaps/staff";
import { acceptMap, DRAWING_SIZE, listedModeMaps, mapsFor, tidyMaps } from "@/lib/customMaps/savedMapRequests";
import { idsInUse } from "@/lib/mapEditions/liveEditions";
import { getSavedMaps } from "@/lib/customMaps/savedMapStore";
import { LibraryRequestError } from "@/lib/modLibrary/libraryRequests";
import { libraryRoute } from "@/lib/modLibrary/libraryRoute";
import { liveModeMaps } from "@/lib/modModes/modeMaps";

/**
 * GET  /api/custom-maps  — the finished maps this host can use. GameMaster's
 *                          owner also gets those of mods' game modes, to change.
 * POST /api/custom-maps  — save one, after sending its pictures and focus trees.
 */
export async function GET() {
  await connection();
  return libraryRoute(async (library, user) => {
    const store = getSavedMaps();
    // "This PC" (libraryUser.ts) is nobody's Discord account.
    const servers = user.id === "0" ? [] : await hostServersOf(user.id);
    const maps = store ? await mapsFor(store, { ...user, isStaff: await isStaffHere() }, [user.guildId, ...servers.map((server) => server.id)]) : [];
    const modeMaps = store && user.isOwner ? listedModeMaps(liveModeMaps(await store.all(), await library.versions()).values()) : [];
    return Response.json({ maps, modeMaps, playable: canPlayCustomMaps(user.guildId) }, { headers: { "Cache-Control": "no-store" } });
  });
}

export async function POST(request: Request) {
  return libraryRoute(async (library, user) => {
    const store = getSavedMaps();
    const size = Number(request.headers.get("content-length") ?? NaN);
    if (!store || !(size <= DRAWING_SIZE)) throw new LibraryRequestError(413, "This map is too big to save");
    const saved = await acceptMap(store, library, { id: user.id, name: user.name, guildId: user.guildId }, new Uint8Array(await request.arrayBuffer()));
    await recordAudit({
      guildId: user.guildId, category: "maps", action: "map_saved", actorId: user.id, actorName: user.name,
      summary: `${user.name} saved the map ${saved.name} (${saved.nations.filter((nation) => nation.playable).length} playable nations)`,
      details: { map_id: saved.id },
    });
    after(() => tidyMaps(store, idsInUse).catch((error: unknown) => console.error("[custom-maps] tidying failed:", error)));
    return Response.json({ id: saved.id });
  });
}
