import type { RowDataPacket } from "mysql2";
import { getPool } from "@/lib/db";
import { editionsChanged } from "@/lib/mapEditions/liveEditions";
import { isSchedulerDemo } from "@/lib/scheduleStore";
import { decideOn, LibraryRequestError } from "./libraryRequests.ts";
import type { LibraryStore } from "./libraryStore.ts";
import type { LibraryVersion } from "./libraryTypes.ts";
import { readDecisions, settleReviews } from "./reviewTable.ts";

/** The versions, with everything the owner decided in Discord done. */
export async function upToDate(store: LibraryStore): Promise<LibraryVersion[]> {
  const versions = await store.versions();
  const decisions = await readDecisions(versions);
  if (decisions.length === 0) return versions;
  for (const { id, approve } of decisions) {
    await decideOn(store, id, approve).catch((error: unknown) => {
      if (!(error instanceof LibraryRequestError)) throw error; // Else another visit was quicker.
    });
  }
  const decided = await store.versions();
  await settleReviews(versions, decided);
  editionsChanged();
  return decided;
}

const DAY = 24 * 60 * 60;
/** In seconds: up to when the answers are known here. */
let heard = Math.floor(Date.now() / 1000) - DAY;

/** Does this if the owner answered something since it last worked. A small
 * look at the database, so that nobody has to open the Mods page for it. */
export async function onDecision(apply: () => Promise<boolean>): Promise<void> {
  if (isSchedulerDemo()) return;
  const now = Math.floor(Date.now() / 1000);
  const [rows] = await getPool().query<RowDataPacket[]>("SELECT 1 FROM mod_update_reviews WHERE status <> 'pending' AND decided_at >= ? LIMIT 1", [heard]);
  // A second look at the last minute: the bot writes from another computer.
  if (rows.length === 0 || (await apply())) heard = now - 60;
}
