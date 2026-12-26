import { isCasinoGame, isSecretCasinoGame } from "@/lib/casinoSettings";
import { coHostsOf } from "@/lib/sealedMap";
import crypto from "node:crypto";
import type { RowDataPacket } from "mysql2";
import { HOME_GUILD_ID, isHomeGuild } from "@/lib/currentGuild";
import { readGameMap } from "@/lib/customMaps/gameMap";
import { getPool } from "@/lib/db";
import { buildLobbyDraft, type LobbyDraft } from "@/lib/draft";
import { ironLegionRequired, ironLegionVerifyUrl, parseRequireIronLegion } from "@/lib/ironlegion";
import { lookupMembers } from "@/lib/memberDirectory";
import { memberRoleIds } from "@/lib/memberRoles";
import { moderationOptions } from "@/lib/playerIndex";
import { groupLooks } from "@/lib/nationColors";
import { plainNote } from "@/lib/plainNote";
import { presetLooks } from "@/lib/presetStore";
import { parsePresetData } from "@/lib/presetValidation";
import type { DirectoryMember } from "@/lib/scheduleTypes";
import { settingsOf } from "@/lib/serverSettings";
import { sharedCache } from "@/lib/ttlCache";
import { vipOpenNations } from "@/lib/vipStatus";
import type { LobbyGameLock, LobbyReservation } from "@/lib/types";

/**
 * Lobby state for the live map (GET /api/reserve), built for many viewers
 * (scale plan, Phase 0):
 *
 *  1. `lobbyVersion` — a fingerprint from ONE cheap primary-key read of the
 *     games row: reservations_rev (bumped by every reservation write, web and
 *     bot), status, host, lock state. Viewers send the version they hold and
 *     get "unchanged" without any further queries. The version also rolls
 *     over every REFRESH_BUCKET_MS, so name/avatar edits (and any write that
 *     forgot to bump the rev) still reach everyone within a minute.
 *  2. `lobbySnapshot` — the full payload (reservations + player names), built
 *     once per version and shared by every viewer of that lobby. Names,
 *     badges and nation lists come from the game's own server (multi-server),
 *     never the viewer's.
 */

export interface LobbyGame {
  thread_id: string;
  mode: string | null;
  status: string | null;
  game_started: number | boolean;
  host_id: string | null;
  thread_name: string | null;
  lockdown: boolean;
  locked_regions: string[];
  /** Of the locked nations, the ones VIPs may still reserve. */
  vip_open_regions: string[];
  /** A preset's own nation groups (null = the mode's usual grouping). */
  nation_layout: LobbyGameLock["nation_layout"];
  /** Single nations the preset gives another colour. */
  nation_colors: LobbyGameLock["nation_colors"];
  water: LobbyGameLock["water"];
  /** The host's note from the announcement. */
  note: string | null;
  /** Nations the preset leaves out (not playable). */
  layout_disabled_nations: string[];
  /** Draft games: teams, turn and the shared pool (no notes). */
  draft: LobbyDraft | null;
  /** The game requires IronLegion (and IronLegion is set up there): where to verify. Null otherwise. */
  ironlegion: { verify_url: string | null } | null;
  /** A Casino game: players roll their nation on tkcasino.online (via /casino/<game>), not on the map. */
  casino: boolean;
  /** Casino games: the co-hosts (Discord ids; they see receipts and use the host tools). */
  co_hosts: string[];
  /** Casino games: the rooms that are on (ideology, path, doctrine, build, achievements; nation separately). */
  casino_rooms: string[];
  /** Casino games: the nation wheel is on (a host can "give a roll" without a nation). */
  casino_nation_roll: boolean;
  /** House of Secrets (docs/house-of-secrets.md): the nations are sealed until the host starts the game. */
  casino_secrets: boolean;
  /**
   * Only in the sealed view (`lobbyFor`): the players holding a sealed nation,
   * with no nation. Absent = the viewer sees the real reservations.
   */
  sealed_players?: LobbyReservation[];
}

export interface LobbySnapshot {
  game: LobbyGame | null;
  reservations: LobbyReservation[];
}

/** How long one version check is reused (collapses polling bursts). */
const VERSION_TTL_MS = 1_000;
/** Snapshots are keyed by version, so this only bounds memory. */
const SNAPSHOT_TTL_MS = 60_000;
/** Forced refresh window for data the rev doesn't track (names, avatars). */
const REFRESH_BUCKET_MS = 60_000;

const versions = sharedCache<string>("lobby-version", VERSION_TTL_MS);
const snapshots = sharedCache<LobbySnapshot>("lobby-snapshot", SNAPSHOT_TTL_MS, 200);

interface VersionRow extends RowDataPacket {
  reservations_rev: number | null;
  status: string | null;
  game_started: number | boolean | null;
  mode: string | null;
  host_id: string | null;
  thread_name: string | null;
  lockdown: string | null;
  locked_regions: string | null;
  vip_open_regions: string | null;
  draft: string | null;
  require_ironlegion: string | null;
  co_hosts: string | null;
  add_on: string | null;
  secrets: string | null;
}

function fingerprint(parts: unknown[]): string {
  return crypto.createHash("sha1").update(JSON.stringify(parts)).digest("hex").slice(0, 16);
}

/** Version for any JSON-able payload (preview mode). */
export function versionOf(payload: unknown): string {
  return fingerprint([payload]);
}

/** Current version of a lobby (cached for VERSION_TTL_MS). */
export function lobbyVersion(threadId: string): Promise<string> {
  return versions.get(threadId, async () => {
    const [rows] = await getPool().query<VersionRow[]>(
      `SELECT reservations_rev, status, game_started, mode, CAST(host_id AS CHAR) AS host_id, thread_name,
              CAST(JSON_EXTRACT(game_data, '$.lockdown') AS CHAR) AS lockdown,
              CAST(JSON_EXTRACT(game_data, '$.locked_regions') AS CHAR) AS locked_regions,
              CAST(JSON_EXTRACT(game_data, '$.vip_open_regions') AS CHAR) AS vip_open_regions,
              CAST(JSON_EXTRACT(game_data, '$.draft') AS CHAR) AS draft,
              CAST(JSON_EXTRACT(game_data, '$.require_ironlegion') AS CHAR) AS require_ironlegion,
              CAST(JSON_EXTRACT(game_data, '$.co_hosts') AS CHAR) AS co_hosts,
              CAST(JSON_EXTRACT(game_data, '$.add_on') AS CHAR) AS add_on,
              CONCAT_WS('/', CAST(JSON_EXTRACT(game_data, '$.host_settings.secrets') AS CHAR),
                             CAST(JSON_EXTRACT(game_data, '$.casino_settings.secrets') AS CHAR)) AS secrets
       FROM games WHERE thread_id = ?`,
      [threadId],
    );
    const row = rows[0];
    const bucket = Math.floor(Date.now() / REFRESH_BUCKET_MS);
    return fingerprint(
      row
        ? [row.reservations_rev, row.status, row.game_started, row.mode, row.host_id, row.thread_name, row.lockdown, row.locked_regions, row.vip_open_regions, row.draft, row.require_ironlegion, row.co_hosts, row.add_on, row.secrets, bucket]
        : ["missing", bucket],
    );
  });
}

/** Forget a lobby's cached version after a write made by this server. */
export function invalidateLobby(threadId: string): void {
  versions.delete(threadId);
}

/** Full lobby payload for a version (built once, shared by all viewers). */
export function lobbySnapshot(threadId: string, version: string): Promise<LobbySnapshot> {
  return snapshots.get(`${threadId}:${version}`, () => buildSnapshot(threadId));
}

interface GameRow extends RowDataPacket {
  thread_id: string;
  guild_id: string | null;
  mode: string | null;
  status: string | null;
  game_started: number | boolean;
  host_id: string | null;
  thread_name: string | null;
  game_data: unknown;
  /** game_data.co_hosts as text: the bot stores them as numbers, too long for JSON.parse. */
  co_hosts_raw: string | null;
}

interface SlotRow extends RowDataPacket {
  slot_key: string;
  user_id: string;
  rerolls_used: number;
}

/** The map's Verify prompt: only when the game requires IronLegion and IronLegion is set up there. */
async function snapshotIronLegion(gameSwitch: unknown, guildId: string): Promise<{ verify_url: string | null } | null> {
  const server = Boolean((await settingsOf(guildId).catch(() => null))?.features.ironlegion);
  if (!ironLegionRequired(parseRequireIronLegion(gameSwitch), server)) return null;
  const roles = await memberRoleIds(guildId).catch(() => null);
  if (!roles?.ironlegion_on) return null;
  return { verify_url: ironLegionVerifyUrl(guildId, roles.ironlegion_verify_channel) };
}

interface PlayerRow extends RowDataPacket {
  discord_id: string;
  ingame_nickname: string | null;
  hoi4_verified: number | boolean;
  hoi4_host_tier: string | null;
}

function parseGameData(raw: unknown): {
  preset_id?: unknown;
  custom_map?: unknown;
  description?: unknown;
  lockdown?: unknown;
  locked_regions?: unknown;
  nation_layout?: unknown;
  layout_disabled_nations?: unknown;
  is_draft?: unknown;
  draft?: unknown;
  require_ironlegion?: unknown;
  add_on?: unknown;
  randomizer_only?: unknown;
  co_hosts?: unknown;
  host_settings?: unknown;
  casino_settings?: unknown;
} {
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw) ?? {};
    } catch {
      return {};
    }
  }
  return typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
}

/** Roster badges: nickname (users, every server) + verified / host tier (the
 *  game's server's records). */
async function playerBadges(userIds: string[], guildId: string): Promise<Map<string, PlayerRow>> {
  const pool = getPool();
  const players = new Map<string, PlayerRow>();
  if (userIds.length === 0) return players;
  const [rows] = await pool.query<PlayerRow[]>(
    `SELECT discord_id, ingame_nickname, hoi4_verified, hoi4_host_tier
     FROM users WHERE discord_id IN (?)`,
    [userIds],
  );
  for (const row of rows) {
    players.set(String(row.discord_id), isHomeGuild(guildId) ? row : ({ ...row, hoi4_verified: 0, hoi4_host_tier: null } as PlayerRow));
  }
  if (!isHomeGuild(guildId)) {
    const [records] = await pool.query<PlayerRow[]>(
      `SELECT discord_id, hoi4_verified, hoi4_host_tier FROM guild_users WHERE guild_id = ? AND discord_id IN (?)`,
      [guildId, userIds],
    );
    for (const row of records) {
      const id = String(row.discord_id);
      const known = players.get(id);
      players.set(id, { ...row, ingame_nickname: known?.ingame_nickname ?? null } as PlayerRow);
    }
  }
  return players;
}

async function buildSnapshot(threadId: string): Promise<LobbySnapshot> {
  const pool = getPool();
  const [[gameRows], [slotRows]] = await Promise.all([
    pool.query<GameRow[]>(
      `SELECT thread_id, CAST(guild_id AS CHAR) AS guild_id, mode, status, game_started,
              CAST(host_id AS CHAR) AS host_id, thread_name, game_data,
              CAST(JSON_EXTRACT(game_data, '$.co_hosts') AS CHAR) AS co_hosts_raw
       FROM games WHERE thread_id = ?`,
      [threadId],
    ),
    pool.query<SlotRow[]>(
      // Snowflakes exceed 2^53: read them as text so they stay exact.
      `SELECT slot_key, CAST(user_id AS CHAR) AS user_id, rerolls_used
       FROM game_reservations WHERE thread_id = ? ORDER BY slot_key`,
      [threadId],
    ),
  ]);

  // Player metadata for the roster tags + popover badges. Best-effort:
  // when the `ingame_nickname` migration hasn't run yet the query fails —
  // reservations must never 503 over a badge.
  const userIds = [...new Set(slotRows.map((row) => String(row.user_id)))];
  const guildId = gameRows[0]?.guild_id ? String(gameRows[0].guild_id) : HOME_GUILD_ID;
  const [players, directory] = await Promise.all([
    playerBadges(userIds, guildId).catch((error: unknown) => {
      console.error("[reserve] player metadata lookup failed (run the ingame_nickname migration):", error);
      return new Map<string, PlayerRow>();
    }),
    // Discord names/avatars from the bot-mirrored member directory.
    lookupMembers(userIds, guildId),
  ]);

  const reservations: LobbyReservation[] = slotRows.map((row) => {
    const player = players.get(String(row.user_id));
    const member = directory.get(String(row.user_id));
    return {
      slot_key: row.slot_key,
      user_id: row.user_id,
      rerolls_used: row.rerolls_used,
      ingame_nickname: player?.ingame_nickname ?? null,
      hoi4_verified: player ? Boolean(player.hoi4_verified) : null,
      host_tier: player?.hoi4_host_tier ?? null,
      username: member?.username ?? null,
      display_name: member?.display_name ?? null,
      avatar_url: member?.avatar_url ?? null,
    };
  });

  const gameRow = gameRows[0] ?? null;
  const gameData = parseGameData(gameRow?.game_data);
  const draft = gameRow && gameData.is_draft ? await snapshotDraft(gameData, gameRow.mode, guildId) : null;
  const ironlegion = gameRow ? await snapshotIronLegion(gameData.require_ironlegion, guildId) : null;
  // A host's own map has its colours in its own drawing. Without them the map is just its usual self.
  const looks =
    typeof gameData.preset_id === "string" && (!gameData.custom_map || readGameMap(gameData.custom_map)?.mode)
      ? await presetLooks(gameData.preset_id, guildId)
      : null;
  const layout = parsePresetData({ layout: gameData.nation_layout ?? null }).layout;
  const marks = layout && looks ? groupLooks(layout, looks.groups) : [];
  return {
    game: gameRow
      ? {
          thread_id: gameRow.thread_id,
          mode: gameRow.mode,
          status: gameRow.status,
          game_started: gameRow.game_started,
          host_id: gameRow.host_id ?? null,
          thread_name: gameRow.thread_name ?? null,
          // Host lock state (the Reservation Board's Locked Nations section):
          // `locked_regions` lists disabled nation names or whole
          // categories; `lockdown` freezes all claims.
          lockdown: Boolean(gameData.lockdown),
          locked_regions: Array.isArray(gameData.locked_regions) ? gameData.locked_regions.map(String) : [],
          vip_open_regions: vipOpenNations(gameData as Record<string, unknown>),
          // Preset games: the roster follows the preset's groups and leaves
          // its not-playable nations out (set once, at the announcement).
          nation_layout: layout?.map((group, index) => ({
            name: group.name,
            tiers: group.tiers.map((tier) => ({ label: tier.label, nations: tier.nations })),
            ...marks[index],
          })) ?? null,
          nation_colors: looks?.nations ?? null,
          water: looks?.water ?? null,
          note: plainNote(typeof gameData.description === "string" ? gameData.description : null) || null,
          layout_disabled_nations: Array.isArray(gameData.layout_disabled_nations)
            ? gameData.layout_disabled_nations.map(String)
            : [],
          draft,
          ironlegion,
          casino: isCasinoGame(gameData),
          co_hosts: coHostsOf(gameRow.co_hosts_raw),
          ...casinoRoomsOf(gameData),
          casino_secrets:
            isSecretCasinoGame(gameData) && !gameRow.game_started && !["ended", "cancelled"].includes(String(gameRow.status ?? "")),
        }
      : null,
    reservations,
  };
}

const sealedViews = new WeakMap<LobbySnapshot, LobbySnapshot>();

/** The host and co-hosts of a sealed game see its real reservations; nobody else does. */
export function seesSealedNations(snapshot: LobbySnapshot, viewerId: string | null | undefined): boolean {
  const game = snapshot.game;
  if (!game?.casino_secrets) return true;
  if (!viewerId) return false;
  return game.host_id === viewerId || game.co_hosts.includes(viewerId);
}

/**
 * House of Secrets (docs/house-of-secrets.md): the lobby as one viewer may
 * see it. Until the host starts the game, everyone but the host and
 * co-hosts gets no nation reservations at all, not even which nations are
 * taken (that would narrow down a player's own), only who holds a sealed
 * nation (`sealed_players`). Built once per snapshot and shared.
 */
export function lobbyFor(snapshot: LobbySnapshot, viewerId: string | null | undefined): LobbySnapshot {
  if (seesSealedNations(snapshot, viewerId) || !snapshot.game) return snapshot;
  const cached = sealedViews.get(snapshot);
  if (cached) return cached;
  const seen = new Set<string>();
  const sealed: LobbyReservation[] = [];
  const kept: LobbyReservation[] = [];
  for (const row of snapshot.reservations) {
    if (String(row.slot_key).startsWith("_FILL_")) {
      kept.push(row);
      continue;
    }
    const id = String(row.user_id);
    if (seen.has(id)) continue;
    seen.add(id);
    sealed.push({ ...row, slot_key: "", rerolls_used: 0 });
  }
  const view: LobbySnapshot = { game: { ...snapshot.game, sealed_players: sealed }, reservations: kept };
  sealedViews.set(snapshot, view);
  return view;
}

/** A draft game's public state: teams, turn, the pool (names, no notes). */
async function snapshotDraft(
  gameData: Record<string, unknown>,
  mode: string | null,
  guildId: string,
): Promise<LobbyDraft | null> {
  const draftData = (typeof gameData.draft === "object" && gameData.draft !== null ? gameData.draft : {}) as Record<string, unknown>;
  const teams = Array.isArray(draftData.teams) ? draftData.teams : [];
  const ids = [
    ...Object.keys((draftData.pool as Record<string, unknown> | undefined) ?? {}),
    ...teams.map((team) => String((team as Record<string, unknown>).captain_id ?? "")),
  ].filter(Boolean);
  const [directory, options] = await Promise.all([
    lookupMembers(ids, guildId).catch(() => new Map<string, DirectoryMember>()),
    moderationOptions(guildId).catch(() => null),
  ]);
  const hidden = new Set(Array.isArray(gameData.layout_disabled_nations) ? gameData.layout_disabled_nations.map(String) : []);
  const lists = options?.mode_nations?.[mode ?? ""];
  return buildLobbyDraft(
    gameData,
    (id) => {
      const member = directory.get(id);
      return {
        name: member ? member.ingame_nickname || member.display_name || member.username : null,
        avatar_url: member?.avatar_url ?? null,
      };
    },
    lists
      ? { majors: lists.majors.filter((name) => !hidden.has(name)), minors: lists.minors.filter((name) => !hidden.has(name)) }
      : null,
  );
}

const CASINO_ROOM_KEYS = ["ideology", "path", "doctrine", "build", "achievements"];

/** A Casino game's rooms that are on (the bot's synced host_settings, else the setup's casino_settings). */
export function casinoRoomsOf(gameData: { host_settings?: unknown; casino_settings?: unknown }): { casino_rooms: string[]; casino_nation_roll: boolean } {
  const boxesOf = (source: unknown) => {
    const boxes = source && typeof source === "object" ? (source as Record<string, unknown>).randomizers : null;
    return boxes && typeof boxes === "object" && Object.keys(boxes).length > 0 ? (boxes as Record<string, unknown>) : null;
  };
  const boxes = boxesOf(gameData.host_settings) ?? boxesOf(gameData.casino_settings) ?? {};
  const on = (room: string) => {
    const box = boxes[room];
    return !(box && typeof box === "object" && (box as Record<string, unknown>).enabled === false);
  };
  return { casino_rooms: CASINO_ROOM_KEYS.filter(on), casino_nation_roll: on("nation") };
}
