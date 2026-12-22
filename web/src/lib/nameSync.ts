import type { ResultSetHeader, RowDataPacket } from "mysql2";
import { getPool } from "@/lib/db";
import { demoDirectory } from "@/lib/liveDemo";
import { forgetPlayerProfile } from "@/lib/playerProfile";
import { isSchedulerDemo } from "@/lib/scheduleStore";

/**
 * Name sync (2026-12-23): a player's name on the site becomes their current
 * Discord name on the server, instead of a nickname they typed. The name
 * comes from Discord, so it's never one Discord doesn't allow.
 *
 * The site shows `users.ingame_nickname` first everywhere, and it is one
 * value for every server. Discord names come from web_member_directory,
 * which the bot refreshes every 10 minutes.
 */

export const NAME_MAX = 64;

export class NameSyncError extends Error {}

interface DirectoryNameRow extends RowDataPacket {
  display_name: string | null;
  username: string | null;
}

/** The member's Discord name on the server: their server nickname, else their Discord name. */
async function discordNameOf(userId: string, guildId: string): Promise<string | null> {
  if (isSchedulerDemo()) {
    const entry = demoDirectory().find((member) => member.discord_id === userId);
    return entry ? (entry.display_name || entry.username || null) : null;
  }
  const [rows] = await getPool().query<DirectoryNameRow[]>(
    "SELECT display_name, username FROM web_member_directory WHERE guild_id = ? AND user_id = CAST(? AS UNSIGNED) LIMIT 1",
    [guildId, userId],
  );
  const row = rows[0];
  if (!row) return null;
  const name = (row.display_name || row.username || "").trim().replace(/\s+/g, " ");
  return name ? name.slice(0, NAME_MAX) : null;
}

/** Copy the player's Discord name into their site name. Returns the old and new name. */
export async function syncPlayerName(userId: string, guildId: string): Promise<{ name: string; previous: string | null }> {
  const name = await discordNameOf(userId, guildId);
  if (!name) {
    throw new NameSyncError(
      "This player isn't in the server's member list yet. The bot updates it every 10 minutes: try again later.",
    );
  }
  if (isSchedulerDemo()) {
    const entry = demoDirectory().find((member) => member.discord_id === userId) as { ingame_nickname: string | null } | undefined;
    const previous = entry?.ingame_nickname ?? null;
    if (entry) entry.ingame_nickname = name;
    return { name, previous };
  }
  const pool = getPool();
  const [found] = await pool.query<RowDataPacket[]>("SELECT ingame_nickname FROM users WHERE discord_id = ?", [userId]);
  const previous = found[0] && typeof found[0].ingame_nickname === "string" ? found[0].ingame_nickname : null;
  const [result] = await pool.query<ResultSetHeader>("UPDATE users SET ingame_nickname = ? WHERE discord_id = ?", [name, userId]);
  if (result.affectedRows === 0) {
    await pool.query("INSERT INTO users (discord_id, ingame_nickname) VALUES (?, ?)", [userId, name]);
  }
  forgetPlayerProfile(userId);
  return { name, previous };
}
