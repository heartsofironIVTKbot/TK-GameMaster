import { randomUUID } from "node:crypto";
import { after } from "next/server";
import { recordAudit } from "@/lib/auditLog";
import { hostServersOf } from "@/lib/currentGuild";
import { CHANGE_SIZE, changeMap, retireMap, tidyMaps } from "@/lib/customMaps/savedMapRequests";
import { getSavedMaps } from "@/lib/customMaps/savedMapStore";
import { isStaffHere } from "@/lib/customMaps/staff";
import { idsInUse } from "@/lib/mapEditions/liveEditions";
import { LibraryRequestError } from "@/lib/modLibrary/libraryRequests";
import { libraryRoute } from "@/lib/modLibrary/libraryRoute";
import { refreshModModes } from "@/lib/modModes/modModes";

/**
 * POST   /api/custom-maps/<id>  — save a changed copy, which takes its place.
 * DELETE /api/custom-maps/<id>  — take a map off the list.
 * Games already scheduled on it keep it either way.
 */
type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  const { id } = await params;
  return libraryRoute(async (_, user) => {
    const store = getSavedMaps();
    if (!store) throw new LibraryRequestError(404, "Not found");
    if (!(Number(request.headers.get("content-length") ?? NaN) <= CHANGE_SIZE)) throw new LibraryRequestError(413, "This is too much for one map");
    const sent: unknown = await request.json().catch(() => null);
    const [isStaff, servers] = await Promise.all([isStaffHere(), user.id === "0" ? [] : hostServersOf(user.id)]);
    const { saved, older } = await changeMap(store, { ...user, isStaff }, [user.guildId, ...servers.map((server) => server.id)], id, sent, randomUUID().replaceAll("-", ""));
    await recordAudit({
      guildId: user.guildId, category: "maps", action: "map_changed", actorId: user.id, actorName: user.name,
      summary: `${user.name} changed the map ${saved.name}`, details: { map_id: saved.id, before: id },
    });
    if (saved.edition) await refreshModModes();
    after(() => tidyMaps(store, idsInUse).catch((error: unknown) => console.error("[custom-maps] tidying failed:", error)));
    return Response.json({ id: saved.id, older });
  });
}

export async function DELETE(_request: Request, { params }: Context) {
  const { id } = await params;
  return libraryRoute(async (_, user) => {
    const store = getSavedMaps();
    if (!store) throw new LibraryRequestError(404, "Not found");
    const saved = await retireMap(store, { ...user, isStaff: await isStaffHere() }, id);
    await recordAudit({
      guildId: user.guildId, category: "maps", action: "map_removed", actorId: user.id, actorName: user.name,
      summary: `${user.name} removed the map ${saved.name}`, details: { map_id: id },
    });
    return Response.json({ ok: true });
  });
}
