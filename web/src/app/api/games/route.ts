import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2";
import { HOME_GUILD_ID, currentGuildId, hostServersOf } from "@/lib/currentGuild";
import { scenarioIdFromMode } from "@/data/scenarioData";
import { drawnMap, readGameMap } from "@/lib/customMaps/gameMap";
import { getPool, DatabaseConfigError } from "@/lib/db";
import { gameResourceEntries } from "@/lib/gameControl";
import { demoLobbies } from "@/lib/liveDemo";
import { hasTrees, versionFor, type MapVersion } from "@/lib/mapVersions";
import { moderationOptions } from "@/lib/playerIndex";
import { gameGuildOf, isSchedulerDemo } from "@/lib/scheduleStore";
import { ACCESS_MESSAGES, mapAccessFor, memberGuildFor } from "@/lib/mapAccess";
import { getSession } from "@/lib/session";
import { CASINO_SWITCHES_SQL, canViewSealedMap, coHostsOf, sealedNow } from "@/lib/sealedMap";
import { UNSTARTED_GAME_CLOSES_AFTER_SEC } from "@/lib/gameWindow";
import { sharedCache } from "@/lib/ttlCache";

/**
 * GET /api/games[?game=<thread id> | ?guild=<server id>]
 *
 * Game lobbies for the live map: open games that have not started, then
 * games already in progress (started within the last day) — players can ask
 * to hot-join those and report crashes, hosts add late joiners.
 * Reads the same `games` table the bot owns.
 *
 * One server's games (multi-server): the server of ?game= (the bot's
 * announcement / reminder links), else ?guild= (its Player Panel), else the one the viewer's host pages are on,
 * else (players) a GameMaster server they're a member of.
 * Only for that server's members, signed in (lib/mapAccess.ts): anyone else
 * gets no games and `access` ("login" / "not_member") with the reason.
 * `missing`: the game of ?game= isn't saved (yet).
 */

const THREAD_RE = /^\d{10,25}$/;

/** How long after its start a running game still shows up. */
const STARTED_WINDOW_SEC = 24 * 3600;

interface GameRow extends RowDataPacket {
  thread_id: string;
  mode: string | null;
  status: string | null;
  thread_name: string | null;
  game_started: number | boolean;
  host_id: string | number | null;
  start_timestamp: number | null;
  /** The Casino switches and co-hosts, for House of Secrets (not sent to the browser). */
  casino?: string | null;
  co_hosts?: string | null;
  /** Wanted game (docs/wanted-system.md). */
  wanted?: number | null;
  custom_map?: string | null;
  /** The mod list it was announced or last edited with, and older games' additions. */
  managed_mods?: string | null;
  custom_mods?: string | null;
}

/** Which version of its mode's map a game's mods are. Null: a map without trees, where it makes no difference. */
async function mapVersionOf(guildId: string, mode: string | null, managed: string | null = null, custom: string | null = null): Promise<MapVersion | null> {
  const map = scenarioIdFromMode(mode);
  if (!hasTrees(map)) return null;
  const data = { managed_mods: managed && JSON.parse(managed), custom_mods: custom && JSON.parse(custom) };
  // Only a game without a list of its own needs its mode's.
  const options = Array.isArray(data.managed_mods) ? null : await moderationOptions(guildId).catch(() => null);
  return versionFor(map, gameResourceEntries(data, "mods", options?.mode_resources?.[mode ?? ""]?.mods ?? [], false));
}

/**
 * No game link: a host's current server; a player's own GameMaster server;
 * null for a player in none (no longer the home server for everyone). Not
 * signed in: the home server, which then asks them to log in.
 */
async function defaultGuild(): Promise<string | null> {
  const session = await getSession().catch(() => null);
  if (!session) return HOME_GUILD_ID;
  const hosts = await hostServersOf(session.discord_id).catch(() => []);
  if (hosts.length > 0) return currentGuildId();
  return memberGuildFor(session.discord_id, HOME_GUILD_ID);
}

/** When a game is announced, everybody asks for the same list at the same moment. */
const openGames = sharedCache<GameRow[]>("open-games", 1_000, 50);

/** A server's open games. `linked`: a game that is there for sure, so a list from just before it was saved won't do. */
async function openGamesOf(guildId: string, linked: string | null): Promise<GameRow[]> {
  const read = () => readOpenGames(guildId);
  const rows = await openGames.get(guildId, read);
  if (linked === null || rows.some((row) => String(row.thread_id) === linked)) return rows;
  openGames.delete(guildId);
  return openGames.get(guildId, read);
}

async function readOpenGames(guildId: string): Promise<GameRow[]> {
  const nowSec = Math.floor(Date.now() / 1000);
  const startedSince = nowSec - STARTED_WINDOW_SEC;
  // Never started and its time long gone: closed (lib/gameWindow.ts).
  const unstartedSince = nowSec - UNSTARTED_GAME_CLOSES_AFTER_SEC;
  const [rows] = await getPool().query<GameRow[]>(
    // host_id as text: snowflakes exceed 2^53 and would be rounded.
    `SELECT thread_id, mode, status, thread_name, game_started, CAST(host_id AS CHAR) AS host_id, start_timestamp,
            ${CASINO_SWITCHES_SQL} AS casino,
            CAST(JSON_EXTRACT(game_data, '$.co_hosts') AS CHAR) AS co_hosts,
            JSON_UNQUOTE(JSON_EXTRACT(game_data, '$.wanted')) = 'true' AS wanted,
            CAST(JSON_EXTRACT(game_data, '$.custom_map') AS CHAR) AS custom_map,
            CAST(JSON_EXTRACT(game_data, '$.managed_mods') AS CHAR) AS managed_mods,
            CAST(JSON_EXTRACT(game_data, '$.custom_mods') AS CHAR) AS custom_mods
     FROM games
     WHERE guild_id = ? AND (status IS NULL OR status NOT IN ('ended', 'cancelled'))
       AND (
         (game_started = 0 AND (start_timestamp IS NULL OR start_timestamp = 0 OR start_timestamp >= ?))
         OR (game_started <> 0 AND COALESCE(start_timestamp, 0) >= ?)
       )
     ORDER BY game_started ASC, updated_at DESC
     LIMIT 50`,
    [guildId, unstartedSince, startedSince],
  );
  return rows;
}

export async function GET(request: NextRequest) {
  // Accessing request data keeps this handler out of build-time prerendering
  // (Cache Components is enabled, and `export const dynamic` is not allowed
  // in that mode — a prerendered games list would be stale forever).
  const linked = request.nextUrl.searchParams.get("game") ?? "";
  const asked = request.nextUrl.searchParams.get("guild") ?? "";
  const server = THREAD_RE.test(asked) ? asked : null;
  // The link's game isn't saved at all: over long ago, or announced this very
  // moment (then the map waits for it, lib/openGame.ts justPosted).
  let missing = false;
  try {
    // The sample lobbies belong to the home server.
    if (isSchedulerDemo()) {
      const demoGuild = (THREAD_RE.test(linked) ? await gameGuildOf(linked) : null) ?? server ?? (await currentGuildId());
      if (demoGuild !== HOME_GUILD_ID) return NextResponse.json({ games: [] });
      return NextResponse.json({ games: await Promise.all(demoLobbies(true).map(async (game) => ({ ...game, version: await mapVersionOf(demoGuild, game.mode) }))) });
    }
    const linkedGuild = THREAD_RE.test(linked) ? await gameGuildOf(linked) : null;
    missing = linkedGuild === null && THREAD_RE.test(linked);
    const guildId = linkedGuild ?? server ?? (await defaultGuild());
    if (guildId === null) {
      return NextResponse.json(
        { games: [], missing, access: "not_member", error: ACCESS_MESSAGES.no_server },
        { status: 403, headers: { "Cache-Control": "no-store" } },
      );
    }

    const access = await mapAccessFor(guildId);
    if (!access.ok) {
      return NextResponse.json(
        { games: [], missing, access: access.reason, error: access.message },
        { status: access.reason === "login" ? 401 : 403, headers: { "Cache-Control": "no-store" } },
      );
    }

    const rows = await openGamesOf(guildId, linkedGuild === null ? null : linked);
    // House of Secrets: a sealed game stays listed, but its map is closed to
    // everyone but its host, co-hosts and Host Management (lib/sealedMap.ts).
    const games = await Promise.all(
      rows.map(async ({ casino, co_hosts: coHosts, wanted, custom_map: customMap, managed_mods: managed, custom_mods: custom, ...rest }) => {
        const own = readGameMap(customMap);
        const version = own ? null : await mapVersionOf(guildId, rest.mode, managed, custom);
        const game = { ...rest, wanted: Boolean(wanted), custom_map: own && drawnMap(own), version };
        if (!sealedNow({ game_started: game.game_started, status: game.status, casino })) return game;
        const hostId = game.host_id === null ? null : String(game.host_id);
        const open = await canViewSealedMap({ host_id: hostId, co_hosts: coHostsOf(coHosts), guild_id: guildId }, access.userId);
        return open ? { ...game, sealed: true } : { ...game, sealed: true, sealed_map: true };
      }),
    );
    return NextResponse.json({ games, missing });
  } catch (error) {
    if (error instanceof DatabaseConfigError) {
      // Missing MYSQL_* env vars: tell the client exactly what to fix.
      // The message names keys only, never values, so it is safe to expose.
      console.error("[games] database configuration error:", error.message);
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    console.error("[games] GET failed:", error);
    return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
  }
}
