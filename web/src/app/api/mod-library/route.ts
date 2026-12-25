import { after, connection } from "next/server";
import { recordAudit } from "@/lib/auditLog";
import { getSavedMaps } from "@/lib/customMaps/savedMapStore";
import { acceptVersion, tidyLibrary } from "@/lib/modLibrary/libraryRequests";
import { libraryRoute } from "@/lib/modLibrary/libraryRoute";
import { writeLibraryTable } from "@/lib/modLibrary/libraryTable";
import { groupVersions, listed, packSize, sizeOf } from "@/lib/modLibrary/libraryTypes";
import { fetchSteamDates } from "@/lib/modLibrary/steamUpdates";
import { TtlCache } from "@/lib/ttlCache";

/**
 * GET  /api/mod-library  — every mod in the library, with its versions and
 *                          whether Steam has a newer one.
 * POST /api/mod-library  — list a version whose files were all sent.
 */
const steamDates = new TtlCache<Map<string, number>>(60 * 60 * 1000, 20);
const megabytes = (bytes: number) => `${Math.max(1, Math.round(bytes / 1e6))} MB`;

export async function GET() {
  await connection();
  return libraryRoute(async (store, user) => {
    const versions = await store.versions();
    after(() => writeLibraryTable(versions));
    const ids = [...new Set(versions.flatMap(({ workshopId }) => workshopId ?? []))].sort();
    // Steam being down only means no update notes for now.
    const dates = await steamDates.get(ids.join(), () => fetchSteamDates(ids)).catch(() => new Map<string, number>());
    return Response.json({ mods: groupVersions(versions, dates), as: user.as }, { headers: { "Cache-Control": "no-store" } });
  });
}

export async function POST(request: Request) {
  return libraryRoute(async (store, user) => {
    const person = { id: user.id, name: user.name, guildId: user.guildId };
    const { version, added, trees } = await acceptVersion(store, person, await request.json().catch(() => null));
    if (added || trees) {
      const audit = { guildId: user.guildId, category: "maps" as const, actorId: user.id, actorName: user.name };
      const about = ({ fingerprint, workshopId }: typeof version) => ({ fingerprint, workshop_id: workshopId });
      await recordAudit({
        ...audit,
        action: "mod_added",
        summary: `${user.name} added ${added ? version.name : `the focus trees of ${version.name}`} to the mod library (${megabytes(added ? sizeOf(version) : packSize(version.focuses!))}, as ${user.as === "host" ? "a host" : "a mod developer"})`,
        details: about(version),
      });
      after(async () => {
        for (const old of await tidyLibrary(store, await getSavedMaps()?.iconsInUse())) {
          await recordAudit({ ...audit, action: "mod_removed", actorId: null, actorName: null, summary: `Removed an old copy of ${old.name} from the mod library to make room`, details: about(old) });
        }
        await writeLibraryTable(await store.versions());
      });
    }
    return Response.json({ version: listed(version) });
  });
}
