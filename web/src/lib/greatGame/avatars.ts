import type { RowDataPacket } from "mysql2";
import { getPool } from "@/lib/db";
import { isSchedulerDemo } from "@/lib/scheduleStore";
import { shownAccount } from "./accounts";
import type { GGConfig } from "./model";
import type { GGPublicProfile } from "./public";

/**
 * Discord profile pictures for an event's people, from web_member_directory
 * (the bot mirrors every member of the servers it's in; the web never talks
 * to Discord). Someone in several servers has several rows: the newest wins.
 * Someone the bot has never seen gets none, and the page falls back to their
 * initial. Cached for ten minutes.
 */

interface AvatarRow extends RowDataPacket {
  user_id: string;
  avatar_url: string | null;
}

const CACHE_MS = 10 * 60 * 1000;
const cache = ((globalThis as { __ggAvatars?: Map<string, { at: number; urls: Record<string, string> }> }).__ggAvatars ??= new Map());

/** Preview mode: Discord's own default pictures, so the demo shows real-looking balls. */
function demoAvatars(ids: string[]): Record<string, string> {
  return Object.fromEntries(ids.map((id, i) => [id, `https://cdn.discordapp.com/embed/avatars/${i % 6}.png`]));
}

export async function avatarsFor(slug: string, config: GGConfig): Promise<Record<string, string>> {
  const ids = config.people.map((person) => person.id).filter((id) => /^\d{15,25}$/.test(id));
  if (isSchedulerDemo()) return demoAvatars(ids);
  const key = `${slug}:${ids.join(",")}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.urls;
  const urls: Record<string, string> = {};
  if (ids.length) {
    try {
      const [rows] = await getPool().query<AvatarRow[]>(
        `SELECT CAST(user_id AS CHAR) AS user_id, avatar_url FROM web_member_directory
         WHERE avatar_url IS NOT NULL AND user_id IN (${ids.map(() => "CAST(? AS UNSIGNED)").join(", ")})
         ORDER BY updated_at ASC`,
        ids.map(shownAccount),
      );
      // Newest last, so it overwrites older rows for the same person.
      const newest = new Map(rows.map((row) => [row.user_id, row.avatar_url]));
      for (const id of ids) {
        const url = newest.get(shownAccount(id));
        if (url) urls[id] = url;
      }
    } catch {
      // No directory (or no database): initials only.
    }
  }
  cache.set(key, { at: Date.now(), urls });
  return urls;
}

interface ProfileRow extends RowDataPacket {
  user_id: string;
  username: string | null;
  avatar_url: string | null;
  banner_hash?: string | null;
  accent_color?: number | null;
}

const profileCache = ((globalThis as { __ggProfiles?: Map<string, { at: number; profiles: Record<string, GGPublicProfile> }> }).__ggProfiles ??= new Map());

function hex(accent: number | null | undefined): string | null {
  return typeof accent === "number" && Number.isFinite(accent) ? `#${(accent & 0xffffff).toString(16).padStart(6, "0")}` : null;
}

/** Preview mode: Discord's default pictures, and a few made-up accent colours (no banners). */
function demoProfiles(ids: string[]): Record<string, GGPublicProfile> {
  const accents = ["#8e44ad", "#16a085", null, "#c0392b", null, "#2471a3"];
  return Object.fromEntries(
    ids.map((id, i) => [id, { avatar: `https://cdn.discordapp.com/embed/avatars/${i % 6}.png`, banner: null, accent: accents[i % accents.length], username: null }]),
  );
}

/**
 * The front page's roster cards: picture, banner (saved when someone logs in
 * on the web), accent colour and @handle per Discord id, from the bot's member
 * mirror across every server it's in (newest row wins for each field, so a
 * banner known from one server isn't lost to another). Cached ten minutes.
 */
export async function profilesFor(ids: string[]): Promise<Record<string, GGPublicProfile>> {
  const valid = [...new Set(ids.filter((id) => /^\d{15,25}$/.test(id)))];
  if (isSchedulerDemo()) return demoProfiles(valid);
  const key = [...valid].sort().join(",");
  const hit = profileCache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.profiles;
  const profiles: Record<string, GGPublicProfile> = {};
  if (valid.length) {
    const accounts = valid.map(shownAccount);
    const personOf = new Map(valid.map((id, i) => [accounts[i], id]));
    const where = `user_id IN (${valid.map(() => "CAST(? AS UNSIGNED)").join(", ")})`;
    const base = "CAST(user_id AS CHAR) AS user_id, username, avatar_url";
    let rows: ProfileRow[] = [];
    try {
      [rows] = await getPool().query<ProfileRow[]>(`SELECT ${base}, banner_hash, accent_color FROM web_member_directory WHERE ${where} ORDER BY updated_at ASC`, accounts);
    } catch (error) {
      // The bot hasn't added the profile-card columns yet: pictures only.
      if ((error as { code?: string } | null)?.code === "ER_BAD_FIELD_ERROR") {
        [rows] = await getPool()
          .query<ProfileRow[]>(`SELECT ${base} FROM web_member_directory WHERE ${where} ORDER BY updated_at ASC`, accounts)
          .catch(() => [[] as ProfileRow[]] as const);
      }
    }
    for (const row of rows) {
      const entry = (profiles[personOf.get(row.user_id) ?? row.user_id] ??= { avatar: null, banner: null, accent: null, username: null });
      if (row.avatar_url) entry.avatar = row.avatar_url;
      if (row.username && !/^\d+$/.test(row.username)) entry.username = row.username;
      if (row.banner_hash) entry.banner = `https://cdn.discordapp.com/banners/${row.user_id}/${row.banner_hash}.${row.banner_hash.startsWith("a_") ? "gif" : "png"}?size=600`;
      const accent = hex(row.accent_color);
      if (accent) entry.accent = accent;
    }
  }
  profileCache.set(key, { at: Date.now(), profiles });
  return profiles;
}
