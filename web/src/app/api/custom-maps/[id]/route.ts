import { recordAudit } from "@/lib/auditLog";
import { retireMap } from "@/lib/customMaps/savedMapRequests";
import { getSavedMaps } from "@/lib/customMaps/savedMapStore";
import { isStaffHere } from "@/lib/customMaps/staff";
import { LibraryRequestError } from "@/lib/modLibrary/libraryRequests";
import { libraryRoute } from "@/lib/modLibrary/libraryRoute";

/** DELETE /api/custom-maps/<id>  — take a map off the list. Games already
 * scheduled on it keep it. */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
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
