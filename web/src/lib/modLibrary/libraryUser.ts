import type { RowDataPacket } from "mysql2";
import { currentGuildId, hostServersOf } from "@/lib/currentGuild";
import { getPool } from "@/lib/db";
import { normalizeSettings } from "@/lib/serverSettingsTypes";
import { getSession } from "@/lib/session";
import { sharedCache } from "@/lib/ttlCache";
import { libraryAccess, type LibraryAccess } from "./libraryAccess.ts";

/**
 * The person asking for the mod library, checked on every request. Hosts come
 * from the bot's host list, developers from its member list (both refreshed
 * every few minutes), so someone who loses the role loses the library too.
 */

export interface LibraryUser extends LibraryAccess {
  id: string;
  name: string;
}

export type LibraryUserStatus =
  | { status: "ok"; user: LibraryUser }
  | { status: "anonymous" }
  | { status: "no_access"; username: string };

interface MemberRow extends RowDataPacket {
  guild_id: string;
  role_ids: string | null;
}
interface ServerRow extends RowDataPacket {
  guild_id: string;
  guild_name: string | null;
  settings: unknown;
}

/** A page asks for many small pieces at once: one look-up serves them all. */
const answers = sharedCache<LibraryAccess | null>("mod-library-access", 60_000);

async function lookUp(userId: string, current: string): Promise<LibraryAccess | null> {
  const db = getPool();
  const [hosted, [members]] = await Promise.all([
    hostServersOf(userId),
    db.query<MemberRow[]>("SELECT guild_id, role_ids FROM web_member_directory WHERE user_id = CAST(? AS UNSIGNED)", [userId]),
  ]);
  // Digits only: as numbers, JSON would round these ids.
  const roles = new Map(members.map((row) => [String(row.guild_id), new Set(row.role_ids?.match(/\d{5,25}/g) ?? [])]));
  const ids = [...new Set([...hosted.map((server) => server.id), ...roles.keys()])];
  if (ids.length === 0) return null;
  const [servers] = await db.query<ServerRow[]>(
    "SELECT guild_id, guild_name, settings FROM guild_settings WHERE guild_id IN (?) AND bot_present = 1 AND (status = 'active' OR is_home = 1)",
    [ids],
  );
  return libraryAccess(
    servers.map(({ guild_id, guild_name, settings }) => {
      const id = String(guild_id);
      const raw = typeof settings === "string" ? (JSON.parse(settings) as unknown) : settings;
      return {
        id,
        isHost: hosted.some((server) => server.id === id),
        roleIds: roles.get(id) ?? new Set<string>(),
        developerRoles: raw ? normalizeSettings(raw as Record<string, unknown>, guild_name ?? "").access.developer_roles : [],
      };
    }),
    current,
  );
}

export async function getLibraryUser(): Promise<LibraryUserStatus> {
  // `npm run dev` on a PC without Discord login set up: only its owner is there.
  if (process.env.NODE_ENV === "development" && !process.env.SESSION_SECRET) {
    return { status: "ok", user: { id: "0", name: "This PC", guildId: await currentGuildId(), as: "host" } };
  }
  const session = await getSession();
  if (!session) return { status: "anonymous" };
  const { discord_id: id, username } = session;
  const current = await currentGuildId();
  const access = await answers.get(`${id}:${current}`, () => lookUp(id, current));
  return access ? { status: "ok", user: { ...access, id, name: username } } : { status: "no_access", username };
}
