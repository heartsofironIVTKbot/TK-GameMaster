import { after } from "next/server";
import { recordAudit } from "@/lib/auditLog";
import { editionsChanged } from "@/lib/mapEditions/liveEditions";
import { decideOn, LibraryRequestError, setBlocked, setParent, undoUpdate } from "@/lib/modLibrary/libraryRequests";
import { libraryRoute } from "@/lib/modLibrary/libraryRoute";
import { writeLibraryTable } from "@/lib/modLibrary/libraryTable";
import { FINGERPRINT } from "@/lib/modLibrary/libraryTypes";
import { closeReview, settleReviews } from "@/lib/modLibrary/reviewTable";
import { moveModMode, refreshModModes } from "@/lib/modModes/modModes";

/**
 * POST /api/mod-library/owner — only for GameMaster's owner:
 *   { action: "approve" | "decline", id }        what is waiting
 *   { action: "undo", key }                      a mod's last update, for everyone
 *   { action: "parent", key, parent }            what a mod goes on top of
 *   { action: "mode", key, branch }              whose hosts a mod's game mode is for; null: no mode
 *   { action: "block" | "unblock", id, name }    a person's uploads
 */
export async function POST(request: Request) {
  return libraryRoute(async (store, user) => {
    if (!user.isOwner) throw new LibraryRequestError(403, "Only GameMaster's owner can do this.");
    const { action, id, key, name, parent, branch } = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    const wrong = () => {
      throw new LibraryRequestError(400, "Not a valid request");
    };
    const log = (what: string, summary: string, details: Record<string, unknown>) =>
      recordAudit({ guildId: user.guildId, category: "maps", action: what, actorId: user.id, actorName: user.name, summary: `${user.name} ${summary}`, details });

    const before = await store.versions();
    if (action === "approve" || action === "decline") {
      if (typeof id !== "string" || !FINGERPRINT.test(id)) return wrong();
      const version = await decideOn(store, id, action === "approve");
      await closeReview(id, action === "approve", user.id);
      await log(`mod_${action}d`, `${action}d an update of ${version.name} for every server`, { fingerprint: id, workshop_id: version.workshopId });
    } else if (action === "undo") {
      if (typeof key !== "string") return wrong();
      const version = await undoUpdate(store, key);
      await log("mod_undone", `took back the last update of ${version.name} for every server`, { fingerprint: version.fingerprint, workshop_id: version.workshopId });
    } else if (action === "parent") {
      if (typeof key !== "string") return wrong();
      const version = await setParent(store, key, parent);
      await log("mod_parent", `changed what ${version.name} goes on top of`, { parent, workshop_id: version.workshopId });
    } else if (action === "mode") {
      if (typeof key !== "string" || !(branch === null || branch === "Roleplay" || branch === "Historical")) return wrong();
      const row = await moveModMode(key, branch);
      if (!row) throw new LibraryRequestError(404, "This mod has no game mode yet. Reload this page.");
      await log("mod_mode", branch ? `made ${row.label} a ${branch} game mode` : `took the game mode ${row.label} off every server`, { mode: row.mode, workshop_id: key });
    } else if (action === "block" || action === "unblock") {
      if (typeof id !== "string" || !/^\d{1,25}$/.test(id) || typeof name !== "string" || id === user.id) return wrong();
      await setBlocked(store, { id, name: name.slice(0, 64) }, action === "block");
      await log(`mod_uploads_${action}ed`, `${action}ed ${name.slice(0, 64)} from adding mods`, { person: id });
    } else return wrong();
    // An update that is taken back takes the maps made with it along.
    editionsChanged();
    after(async () => {
      const versions = await store.versions();
      await settleReviews(before, versions);
      await writeLibraryTable(versions);
      await refreshModModes(versions);
    });
    return Response.json({ ok: true });
  });
}
