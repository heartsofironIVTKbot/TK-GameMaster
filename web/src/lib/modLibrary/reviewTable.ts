import type { RowDataPacket } from "mysql2";
import { getPool } from "@/lib/db";
import { isSchedulerDemo } from "@/lib/scheduleStore";
import { idOf, isSameCopy, modKey, requestsIn, type LibraryVersion, type Request } from "./libraryTypes.ts";

/**
 * `mod_update_reviews`: what waits for GameMaster's owner. The website writes
 * a row for each, the bot asks in a Discord DM and writes the answer, and the
 * website acts on it the next time anyone opens the library. The bot creates
 * the same table: keep the DDL identical (bot.py.py, "Custom maps: mods that
 * got an update on Steam").
 */
const DDL = `CREATE TABLE IF NOT EXISTS mod_update_reviews (
    review_id CHAR(64) NOT NULL PRIMARY KEY,
    mod_name VARCHAR(200) NOT NULL,
    workshop_id VARCHAR(12) NULL,
    is_new TINYINT(1) NOT NULL DEFAULT 0,
    reasons JSON NOT NULL,
    news JSON NOT NULL,
    added_by VARCHAR(32) NOT NULL,
    added_by_name VARCHAR(64) NOT NULL,
    guild_id VARCHAR(32) NOT NULL,
    guild_name VARCHAR(100) NULL,
    created_at BIGINT NOT NULL,
    status VARCHAR(12) NOT NULL DEFAULT 'pending',
    asked_at BIGINT NULL,
    decided_by VARCHAR(32) NULL,
    decided_at BIGINT NULL,
    told_at BIGINT NULL,
    INDEX idx_mod_update_reviews_status (status, asked_at)
)`;

interface ReviewRow extends RowDataPacket {
  review_id: string;
  status: string;
  decided_by: string | null;
  decided_at: number | null;
}

export interface Decision {
  id: string;
  approve: boolean;
  by: string | null;
}

const seconds = (time: number) => Math.floor(time / 1000);
let exists: Promise<unknown> | null = null;

async function table() {
  const db = getPool();
  exists ??= db.query(DDL);
  try {
    await exists;
  } catch (error) {
    exists = null;
    throw error;
  }
  return db;
}

const complain = (error: unknown) => console.error("[mod-library] approvals:", (error as { code?: string }).code ?? error);

async function ask(requests: readonly Request[]): Promise<void> {
  if (requests.length === 0) return;
  const db = await table();
  for (const { id, name, workshopId, isNew, reasons, news, addedBy, since } of requests) {
    const [servers] = await db.query<RowDataPacket[]>("SELECT guild_name FROM guild_settings WHERE guild_id = ? LIMIT 1", [addedBy.guildId]);
    const about = [
      name.slice(0, 200), workshopId, isNew ? 1 : 0, JSON.stringify(reasons), JSON.stringify(news), addedBy.id, addedBy.name.slice(0, 64), addedBy.guildId,
      (servers[0]?.guild_name as string | undefined)?.slice(0, 100) ?? null, seconds(since),
    ];
    // Decided once before, and now it is back: that is a new question.
    await db.query(
      `INSERT INTO mod_update_reviews (review_id, mod_name, workshop_id, is_new, reasons, news, added_by, added_by_name, guild_id, guild_name, created_at)
       VALUES (?) ON DUPLICATE KEY UPDATE reasons = VALUES(reasons), news = VALUES(news), added_by = VALUES(added_by), added_by_name = VALUES(added_by_name),
         guild_id = VALUES(guild_id), guild_name = VALUES(guild_name), created_at = VALUES(created_at), status = 'pending', asked_at = NULL,
         decided_by = NULL, decided_at = NULL, told_at = NULL`,
      [[id, ...about]],
    );
  }
}

/** The owner's answers to what is waiting now. Also asks about anything the
 * bot wasn't told of yet. Never throws: without an answer it keeps waiting. */
export async function readDecisions(versions: readonly LibraryVersion[]): Promise<Decision[]> {
  const requests = requestsIn(versions);
  if (requests.length === 0 || isSchedulerDemo()) return [];
  try {
    const db = await table();
    const [rows] = await db.query<ReviewRow[]>("SELECT review_id, status, decided_by, decided_at FROM mod_update_reviews WHERE review_id IN (?)", [requests.map(({ id }) => id)]);
    const answers = new Map(rows.map((row) => [row.review_id, row]));
    /** Said before this was even added: about an earlier time. */
    const isOld = ({ id, since }: Request) => {
      const row = answers.get(id);
      return !row || (row.status !== "pending" && Number(row.decided_at ?? 0) < seconds(since));
    };
    await ask(requests.filter(isOld));
    return requests.flatMap((request) => {
      const row = answers.get(request.id);
      return row && row.status !== "pending" && !isOld(request) ? [{ id: request.id, approve: row.status === "approved", by: row.decided_by }] : [];
    });
  } catch (error) {
    complain(error);
    return [];
  }
}

/** It was decided on the website, or nobody has to be asked any more. The bot
 * still tells whoever added it. */
export async function closeReview(id: string, approve: boolean, by: string | null): Promise<void> {
  if (isSchedulerDemo()) return;
  try {
    const db = await table();
    await db.query("UPDATE mod_update_reviews SET status = ?, decided_by = ?, decided_at = ? WHERE review_id = ? AND status = 'pending'", [
      approve ? "approved" : "declined", by, seconds(Date.now()), id,
    ]);
  } catch (error) {
    complain(error);
  }
}

/** Questions that went away without an answer. Either the same files now count
 * for everyone, or something newer took their place: then the bot says that
 * the update no longer exists. */
export async function settleReviews(before: readonly LibraryVersion[], now: readonly LibraryVersion[]): Promise<void> {
  const open = new Set(requestsIn(now).map(({ id }) => id));
  for (const { id } of requestsIn(before)) {
    if (open.has(id)) continue;
    const asked = before.find((version) => idOf(version) === id)!;
    const isLive = now.some((version) => modKey(version) === modKey(asked) && isSameCopy(version, asked) && !version.waiting && !version.declinedAt);
    if (isLive) await closeReview(id, true, null);
    else if (!isSchedulerDemo()) {
      await table().then((db) => db.query("DELETE FROM mod_update_reviews WHERE review_id = ? AND status = 'pending'", [id])).catch(complain);
    }
  }
}
