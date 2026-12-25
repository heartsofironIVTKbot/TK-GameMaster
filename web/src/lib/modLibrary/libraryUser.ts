import type { RowDataPacket } from "mysql2";
import { currentGuildId, hostServersOf } from "@/lib/currentGuild";
import { getPool } from "@/lib/db";
import { normalizeSettings } from "@/lib/serverSettingsTypes";
import { getSession } from "@/lib/session";
import { isSystemAdmin } from "@/lib/systemAdmin";
import { sharedCache } from "@/lib/ttlCache";
import { libraryAccess, type LibraryAccess } from "./libraryAccess.ts";
import { serverDoubt, type Sender } from "./libraryReview.ts";

/**
 * The person asking for the mod library, checked on every request. Hosts come
 * from the bot's host list, developers from its member list (both refreshed
 * every few minutes), so someone who loses the role loses the library too.
 */

type Access = LibraryAccess & Pick<Sender, "isOwner" | "doubt">;
export type LibraryUser = LibraryAccess & Sender;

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
  is_home: number | boolean;
  since: number | null;
  members: string | null;
}

/** A page asks for many small pieces at once: one look-up serves them all. */
const answers = sharedCache<Access | null>("mod-library-access", 60_000);

async function lookUp(userId: string, current: string): Promise<Access | null> {
  const db = getPool();
  const [isOwner, hosted, [members]] = await Promise.all([
    isSystemAdmin(userId),
    hostServersOf(userId),
    db.query<MemberRow[]>("SELECT guild_id, role_ids FROM web_member_directory WHERE user_id = CAST(? AS UNSIGNED)", [userId]),
  ]);
  // Digits only: as numbers, JSON would round these ids.
  const roles = new Map(members.map((row) => [String(row.guild_id), new Set(row.role_ids?.match(/\d{5,25}/g) ?? [])]));
  const ids = [...new Set([...hosted.map((server) => server.id), ...roles.keys()])];
  if (ids.length === 0) return null;
  const [servers] = await db.query<ServerRow[]>(
    `SELECT s.guild_id, s.guild_name, s.settings, s.is_home, COALESCE(s.setup_completed_at, s.joined_at) AS since,
            CAST(JSON_EXTRACT(g.data, '$.guild.member_count') AS CHAR) AS members
       FROM guild_settings s LEFT JOIN web_guild_snapshot g ON g.guild_id = s.guild_id
      WHERE s.guild_id IN (?) AND s.bot_present = 1 AND (s.status = 'active' OR s.is_home = 1)`,
    [ids],
  );
  const access = libraryAccess(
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
  const server = servers.find((row) => String(row.guild_id) === access?.guildId);
  if (!access || !server) return null;
  const about = { name: server.guild_name ?? "", isHome: Boolean(Number(server.is_home)), since: server.since === null ? null : Number(server.since), members: Number(server.members) || null };
  return { ...access, isOwner, doubt: isOwner ? null : serverDoubt(about) };
}

export async function getLibraryUser(): Promise<LibraryUserStatus> {
  // `npm run dev` on a PC without Discord login set up: only its owner is there.
  if (process.env.NODE_ENV === "development" && !process.env.SESSION_SECRET) {
    // LIBRARY_GUEST=1: as any other host sees it.
    return { status: "ok", user: { id: "0", name: "This PC", guildId: await currentGuildId(), as: "host", isOwner: process.env.LIBRARY_GUEST !== "1", doubt: null } };
  }
  const session = await getSession();
  if (!session) return { status: "anonymous" };
  const { discord_id: id, username } = session;
  const current = await currentGuildId();
  const access = await answers.get(`${id}:${current}`, () => lookUp(id, current));
  return access ? { status: "ok", user: { ...access, id, name: username } } : { status: "no_access", username };
}
