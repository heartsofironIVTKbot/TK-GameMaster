import type { RowDataPacket } from "mysql2";
import { isSecretCasinoGame } from "@/lib/casinoSettings";
import { HOME_GUILD_ID } from "@/lib/currentGuild";
import { getPool } from "@/lib/db";
import { hostEntryOn, isSchedulerDemo } from "@/lib/scheduleStore";
import { sharedCache } from "@/lib/ttlCache";

/**
 * House of Secrets (docs/house-of-secrets.md): a sealed game's map is closed
 * until the host starts the game. Only the game's host, its co-hosts and Host
 * Management (staff on the game's server) may open it; everyone else gets no
 * reservations, no live feed, and a "the map is closed" screen (Niko,
 * 2026-12-05: players could open the map and see the viewer count).
 */

export const SEALED_MAP_MESSAGE =
  "This is a House of Secrets game: nobody knows their nation until the host starts it, so its map stays closed until then. Only the host, co-hosts and Host Management can open it.";

/** A sealed game's map isn't for this viewer (the map shows SEALED_MAP_MESSAGE). */
export function sealedMapDenied(): Response {
  return Response.json(
    { error: SEALED_MAP_MESSAGE, access: "sealed" },
    { status: 403, headers: { "Cache-Control": "no-store" } },
  );
}

/** Host Management on a server, for a minute (the map asks on every poll). */
const staffCache = sharedCache<boolean>("sealed-map-staff", 60_000, 5_000);

/** Can't tell (database trouble): not staff, so the map stays closed rather than the page failing. */
function isStaffOn(userId: string, guildId: string): Promise<boolean> {
  return staffCache
    .get(`${guildId}:${userId}`, async () => Boolean((await hostEntryOn(userId, guildId))?.is_staff))
    .catch((error: unknown) => {
      console.error("[sealed map] staff check failed:", error);
      return false;
    });
}

export interface SealedGame {
  host_id: string | null;
  co_hosts: string[];
  guild_id: string;
}

/** May this viewer open a sealed game's map: its host, a co-host, or Host Management there. */
export async function canViewSealedMap(game: SealedGame, userId: string | null | undefined): Promise<boolean> {
  if (isSchedulerDemo()) return true;
  if (!userId) return false;
  if (game.host_id === userId || game.co_hosts.includes(userId)) return true;
  return isStaffOn(userId, game.guild_id);
}

/** A game is sealed now: House of Secrets, and not started, ended or cancelled. */
export function sealedNow(row: { game_started: unknown; status: unknown; casino: unknown }): boolean {
  if (Number(row.game_started) || row.game_started === true) return false;
  if (row.status === "ended" || row.status === "cancelled") return false;
  try {
    const data = typeof row.casino === "string" ? JSON.parse(row.casino) : row.casino;
    return isSecretCasinoGame(data && typeof data === "object" ? data : null);
  } catch {
    return false;
  }
}

/** The SQL for `sealedNow`'s `casino` column (the Casino switches only, not the whole game_data). */
export const CASINO_SWITCHES_SQL = `CAST(JSON_OBJECT('add_on', JSON_EXTRACT(game_data, '$.add_on'),
                       'randomizer_only', JSON_EXTRACT(game_data, '$.randomizer_only'),
                       'host_settings', JSON_EXTRACT(game_data, '$.host_settings'),
                       'casino_settings', JSON_EXTRACT(game_data, '$.casino_settings')) AS CHAR)`;

interface GameRow extends RowDataPacket {
  host_id: string | null;
  guild_id: string | null;
  status: string | null;
  game_started: number | boolean | null;
  casino: string | null;
  co_hosts: string | null;
}

/** One game's House of Secrets state (null = no such game). Throws on a database error. */
export async function sealedGameOf(threadId: string): Promise<(SealedGame & { sealed: boolean; casino: boolean }) | null> {
  if (isSchedulerDemo()) return null;
  const [rows] = await getPool().query<GameRow[]>(
    `SELECT CAST(host_id AS CHAR) AS host_id, CAST(guild_id AS CHAR) AS guild_id, status, game_started,
            ${CASINO_SWITCHES_SQL} AS casino,
            CAST(JSON_EXTRACT(game_data, '$.co_hosts') AS CHAR) AS co_hosts
       FROM games WHERE thread_id = ? LIMIT 1`,
    [threadId],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    host_id: row.host_id ? String(row.host_id) : null,
    co_hosts: coHostsOf(row.co_hosts),
    guild_id: row.guild_id ? String(row.guild_id) : HOME_GUILD_ID,
    sealed: sealedNow(row),
    casino: casinoOf(row.casino),
  };
}

function casinoOf(raw: string | null): boolean {
  try {
    const data = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    return data.randomizer_only === true || data.add_on === "randomizer";
  } catch {
    return false;
  }
}

/** game_data.co_hosts as digit strings (snowflakes may be stored as JSON numbers). */
export function coHostsOf(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map(String);
  if (typeof raw !== "string") return [];
  return raw.match(/\d{5,25}/g) ?? [];
}
