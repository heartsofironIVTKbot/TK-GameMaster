import crypto from "node:crypto";
import type { PoolConnection, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { getPool } from "@/lib/db";
import { HOME_GUILD_ID } from "@/lib/currentGuild";
import { recordAudit } from "@/lib/auditLog";
import { TtlCache } from "@/lib/ttlCache";
import { GAME_ACTIVITY_SQL, GAME_COLUMNS, rawGames, stableId, type GameRow, type RawAttendanceGame } from "@/lib/attendance";
import { loadRaw, phaseOf } from "@/lib/gameControl";
import { demoControlRaw } from "@/lib/gameControlDemo";
import { demoLobbyState } from "@/lib/liveDemo";
import { branchOfMode } from "@/lib/hostBranches";
import { lookupMembers } from "@/lib/memberDirectory";
import { getRequest, insertRequest, isSchedulerDemo } from "@/lib/scheduleStore";
import type { DirectoryMember, HostProfile } from "@/lib/scheduleTypes";
import {
  COOP_STARS,
  WANTED_MAX_COMMEND_CHANGE,
  WANTED_MAX_PEOPLE,
  WANTED_MAX_STAR_CHANGE,
  WANTED_MAX_STARS,
  WANTED_REASON_MAX,
  WANTED_REASON_MIN,
  WANTED_ROLE_LABELS,
  bountyOf,
  nationStars,
  tierOf,
  type WantedAction,
  type WantedBoard,
  type WantedEntry,
  type WantedGameOption,
  type WantedNation,
  type WantedPlayer,
  type WantedHall,
  type WantedHallGame,
  type WantedHallPerson,
  type WantedHallRow,
  type WantedPoster,
  type WantedRole,
  type WantedRosterPlayer,
} from "@/lib/wantedTypes";

/**
 * Wanted system (docs/wanted-system.md). The website owns it: player stars in
 * `wanted_stars`, every change in `wanted_ledger` (with its reason), and the
 * bot only pays the commends — each payout is an ordinary "moderation"
 * request, so Trusted roles and the Discord log work as for any commend.
 * The bot carries one flag, `game_data.wanted`, from the Calendar setup.
 *
 * Ratings use each main player's stars at the game's start: their stars now
 * minus every change recorded since (so a kill mid-game doesn't move that
 * game's bounties). Co-ops count from the roster.
 */

const DDL = [
  `CREATE TABLE IF NOT EXISTS wanted_stars (
    guild_id VARCHAR(32) NOT NULL,
    user_id VARCHAR(32) NOT NULL,
    stars INT NOT NULL DEFAULT 0,
    updated_at BIGINT NOT NULL,
    PRIMARY KEY (guild_id, user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS wanted_ledger (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    guild_id VARCHAR(32) NOT NULL,
    created_at BIGINT NOT NULL,
    game_id VARCHAR(64) NULL,
    game_name VARCHAR(255) NULL,
    kill_id VARCHAR(36) NULL,
    user_id VARCHAR(32) NOT NULL,
    role VARCHAR(16) NOT NULL,
    nation VARCHAR(64) NULL,
    victim_nation VARCHAR(64) NULL,
    delta_stars INT NOT NULL DEFAULT 0,
    stars_after INT NULL,
    delta_commends INT NOT NULL DEFAULT 0,
    commend_mode VARCHAR(16) NULL,
    commend_request_id VARCHAR(64) NULL,
    reason VARCHAR(600) NOT NULL,
    host_id VARCHAR(32) NOT NULL,
    reverses_id BIGINT NULL,
    reversed_by BIGINT NULL,
    INDEX idx_wanted_user (guild_id, user_id, created_at),
    INDEX idx_wanted_game (guild_id, game_id, victim_nation),
    INDEX idx_wanted_kill (guild_id, kill_id)
  )`,
];

let ready: Promise<void> | null = null;
async function ensureTables(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      for (const statement of DDL) await getPool().query(statement);
    })().catch((error: unknown) => {
      ready = null;
      throw error;
    });
  }
  await ready;
}

/** A refusal the host should read (400). */
export class WantedError extends Error {}

const nowSec = () => Math.floor(Date.now() / 1000);
const num = (value: unknown) => (typeof value === "number" ? value : Number(value) || 0);

// --- Storage -----------------------------------------------------------------------
// MySQL, or an in-memory store in the preview (SCHEDULER_DEMO=1).

interface LedgerRow {
  id: number;
  guild_id: string;
  created_at: number;
  game_id: string | null;
  game_name: string | null;
  kill_id: string | null;
  user_id: string;
  role: WantedRole;
  nation: string | null;
  victim_nation: string | null;
  delta_stars: number;
  stars_after: number | null;
  delta_commends: number;
  commend_mode: string | null;
  commend_request_id: string | null;
  reason: string;
  host_id: string;
  reverses_id: number | null;
  reversed_by: number | null;
}

type NewLedgerRow = Omit<LedgerRow, "id" | "reversed_by">;

interface DemoWanted {
  stars: Map<string, number>;
  ledger: LedgerRow[];
}

function demo(): DemoWanted {
  const holder = globalThis as { __gmWantedDemoV2?: DemoWanted };
  if (!holder.__gmWantedDemoV2) {
    // A few rated players, so the preview's boards aren't flat.
    const stars = new Map<string, number>();
    const seed = [3, 2, 0, 1, 3, 2, 1, 4, 0, 1, 2, 0, 1, 3];
    const people = demoControlRaw().flatMap((raw) => Object.values(raw.reservations));
    [...new Set(people)].sort().forEach((id, index) => {
      if (index % 5 !== 4) stars.set(starKey(HOME_GUILD_ID, id), seed[index % seed.length]);
    });
    holder.__gmWantedDemoV2 = { stars, ledger: [] };
  }
  return holder.__gmWantedDemoV2;
}

const starKey = (guildId: string, userId: string) => `${guildId}:${userId}`;

/** Unit of work: one guild-wide lock, so two kills can't both spend the last of a bounty. */
interface Tx {
  starsOf(userIds: string[]): Promise<Map<string, number>>;
  setStars(userId: string, stars: number): Promise<void>;
  insert(row: NewLedgerRow): Promise<number>;
  markReversed(id: number, by: number): Promise<void>;
}

async function withTx<T>(guildId: string, work: (tx: Tx) => Promise<T>): Promise<T> {
  if (isSchedulerDemo()) {
    const store = demo();
    return work({
      async starsOf(userIds) {
        const out = new Map<string, number>();
        for (const id of userIds) {
          const value = store.stars.get(starKey(guildId, id));
          if (value !== undefined) out.set(id, value);
        }
        return out;
      },
      async setStars(userId, stars) {
        store.stars.set(starKey(guildId, userId), stars);
      },
      async insert(row) {
        const id = (store.ledger.at(-1)?.id ?? 0) + 1;
        store.ledger.push({ ...row, id, reversed_by: null });
        return id;
      },
      async markReversed(id, by) {
        const entry = store.ledger.find((row) => row.id === id);
        if (entry) entry.reversed_by = by;
      },
    });
  }
  await ensureTables();
  const conn: PoolConnection = await getPool().getConnection();
  const lockName = `gm_wanted_${guildId}`;
  try {
    const [locked] = await conn.query<RowDataPacket[]>("SELECT GET_LOCK(?, 10) AS ok", [lockName]);
    if (Number(locked[0]?.ok) !== 1) throw new WantedError("Another Wanted change is being saved — try again in a moment.");
    await conn.beginTransaction();
    try {
      const result = await work({
        async starsOf(userIds) {
          const out = new Map<string, number>();
          if (userIds.length === 0) return out;
          const [rows] = await conn.query<RowDataPacket[]>(
            "SELECT user_id, stars FROM wanted_stars WHERE guild_id = ? AND user_id IN (?) FOR UPDATE",
            [guildId, userIds],
          );
          for (const row of rows) out.set(String(row.user_id), num(row.stars));
          return out;
        },
        async setStars(userId, stars) {
          await conn.query(
            `INSERT INTO wanted_stars (guild_id, user_id, stars, updated_at) VALUES (?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE stars = VALUES(stars), updated_at = VALUES(updated_at)`,
            [guildId, userId, stars, nowSec()],
          );
        },
        async insert(row) {
          const [result] = await conn.query<ResultSetHeader>(
            `INSERT INTO wanted_ledger (guild_id, created_at, game_id, game_name, kill_id, user_id, role, nation,
               victim_nation, delta_stars, stars_after, delta_commends, commend_mode, commend_request_id, reason,
               host_id, reverses_id)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              row.guild_id, row.created_at, row.game_id, row.game_name, row.kill_id, row.user_id, row.role, row.nation,
              row.victim_nation, row.delta_stars, row.stars_after, row.delta_commends, row.commend_mode,
              row.commend_request_id, row.reason, row.host_id, row.reverses_id,
            ],
          );
          return result.insertId;
        },
        async markReversed(id, by) {
          await conn.query("UPDATE wanted_ledger SET reversed_by = ? WHERE guild_id = ? AND id = ?", [by, guildId, id]);
        },
      });
      await conn.commit();
      return result;
    } catch (error) {
      await conn.rollback().catch(() => {});
      throw error;
    }
  } finally {
    await conn.query("SELECT RELEASE_LOCK(?)", [lockName]).catch(() => {});
    conn.release();
  }
}

/** Current stars (players with none are Unrated and left out). */
async function starsNow(guildId: string, userIds: string[]): Promise<Map<string, number>> {
  if (isSchedulerDemo()) {
    const out = new Map<string, number>();
    for (const id of userIds) {
      const value = demo().stars.get(starKey(guildId, id));
      if (value !== undefined) out.set(id, value);
    }
    return out;
  }
  const out = new Map<string, number>();
  if (userIds.length === 0) return out;
  await ensureTables();
  const [rows] = await getPool().query<RowDataPacket[]>(
    "SELECT user_id, stars FROM wanted_stars WHERE guild_id = ? AND user_id IN (?)",
    [guildId, userIds],
  );
  for (const row of rows) out.set(String(row.user_id), num(row.stars));
  return out;
}

/** Each player's star changes recorded after `since`. */
async function starChangesSince(guildId: string, userIds: string[], since: number): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (userIds.length === 0) return out;
  if (isSchedulerDemo()) {
    for (const row of demo().ledger) {
      if (row.guild_id === guildId && row.created_at > since && userIds.includes(row.user_id)) {
        out.set(row.user_id, (out.get(row.user_id) ?? 0) + row.delta_stars);
      }
    }
    return out;
  }
  await ensureTables();
  const [rows] = await getPool().query<RowDataPacket[]>(
    `SELECT user_id, SUM(delta_stars) AS total FROM wanted_ledger
     WHERE guild_id = ? AND user_id IN (?) AND created_at > ? GROUP BY user_id`,
    [guildId, userIds, since],
  );
  for (const row of rows) out.set(String(row.user_id), num(row.total));
  return out;
}

/** Commends paid per victim nation in one game (reversals count back). */
async function paidByNation(guildId: string, gameId: string): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (isSchedulerDemo()) {
    for (const row of demo().ledger) {
      if (row.guild_id === guildId && row.game_id === gameId && row.victim_nation && row.role !== "manual") {
        out.set(row.victim_nation, (out.get(row.victim_nation) ?? 0) + row.delta_commends);
      }
    }
    return out;
  }
  await ensureTables();
  const [rows] = await getPool().query<RowDataPacket[]>(
    `SELECT victim_nation, delta_commends, commend_request_id FROM wanted_ledger
     WHERE guild_id = ? AND game_id = ? AND victim_nation IS NOT NULL AND role <> 'manual' AND delta_commends <> 0`,
    [guildId, gameId],
  );
  // A payout the bot refused paid nothing, so it doesn't use up the bounty.
  // (Two queries, not a join: the two tables' text columns may not share a collation.)
  const requestIds = rows.map((row) => row.commend_request_id).filter((id): id is string => typeof id === "string" && id !== "");
  const refused = new Set<string>();
  if (requestIds.length > 0) {
    const [failed] = await getPool().query<RowDataPacket[]>(
      "SELECT request_id FROM web_schedule_requests WHERE status = 'error' AND request_id IN (?)",
      [requestIds],
    );
    for (const row of failed) refused.add(String(row.request_id));
  }
  for (const row of rows) {
    if (row.commend_request_id && refused.has(String(row.commend_request_id))) continue;
    const nation = String(row.victim_nation);
    out.set(nation, (out.get(nation) ?? 0) + num(row.delta_commends));
  }
  return out;
}

function ledgerRow(row: RowDataPacket): LedgerRow {
  return {
    id: num(row.id),
    guild_id: String(row.guild_id),
    created_at: num(row.created_at),
    game_id: row.game_id === null ? null : String(row.game_id),
    game_name: row.game_name === null ? null : String(row.game_name),
    kill_id: row.kill_id === null ? null : String(row.kill_id),
    user_id: String(row.user_id),
    role: String(row.role) as WantedRole,
    nation: row.nation === null ? null : String(row.nation),
    victim_nation: row.victim_nation === null ? null : String(row.victim_nation),
    delta_stars: num(row.delta_stars),
    stars_after: row.stars_after === null ? null : num(row.stars_after),
    delta_commends: num(row.delta_commends),
    commend_mode: row.commend_mode === null ? null : String(row.commend_mode),
    commend_request_id: row.commend_request_id === null ? null : String(row.commend_request_id),
    reason: String(row.reason),
    host_id: String(row.host_id),
    reverses_id: row.reverses_id === null ? null : num(row.reverses_id),
    reversed_by: row.reversed_by === null ? null : num(row.reversed_by),
  };
}

async function historyRows(guildId: string, userId: string): Promise<LedgerRow[]> {
  if (isSchedulerDemo()) {
    return demo()
      .ledger.filter((row) => row.guild_id === guildId && row.user_id === userId)
      .sort((a, b) => b.created_at - a.created_at || b.id - a.id)
      .slice(0, 100);
  }
  await ensureTables();
  const [rows] = await getPool().query<RowDataPacket[]>(
    "SELECT * FROM wanted_ledger WHERE guild_id = ? AND user_id = ? ORDER BY created_at DESC, id DESC LIMIT 100",
    [guildId, userId],
  );
  return rows.map(ledgerRow);
}

async function entryById(guildId: string, id: number): Promise<LedgerRow | null> {
  if (isSchedulerDemo()) return demo().ledger.find((row) => row.guild_id === guildId && row.id === id) ?? null;
  await ensureTables();
  const [rows] = await getPool().query<RowDataPacket[]>("SELECT * FROM wanted_ledger WHERE guild_id = ? AND id = ?", [guildId, id]);
  return rows[0] ? ledgerRow(rows[0]) : null;
}

async function entriesOfKill(guildId: string, killId: string): Promise<LedgerRow[]> {
  if (isSchedulerDemo()) return demo().ledger.filter((row) => row.guild_id === guildId && row.kill_id === killId);
  const [rows] = await getPool().query<RowDataPacket[]>(
    "SELECT * FROM wanted_ledger WHERE guild_id = ? AND kill_id = ? ORDER BY id",
    [guildId, killId],
  );
  return rows.map(ledgerRow);
}

/** The bot's answers to the commend payouts. */
async function requestStatuses(rows: LedgerRow[]): Promise<Map<string, { status: string; error: string | null }>> {
  const out = new Map<string, { status: string; error: string | null }>();
  const withRequest = rows.filter((row) => row.commend_request_id);
  if (withRequest.length === 0) return out;
  if (isSchedulerDemo()) {
    for (const row of withRequest) {
      const request = await getRequest(row.commend_request_id as string, row.host_id);
      if (request) out.set(row.commend_request_id as string, { status: request.status, error: request.error ?? null });
    }
    return out;
  }
  const [found] = await getPool().query<RowDataPacket[]>(
    "SELECT request_id, status, error FROM web_schedule_requests WHERE request_id IN (?)",
    [withRequest.map((row) => row.commend_request_id)],
  );
  for (const row of found) out.set(String(row.request_id), { status: String(row.status), error: row.error ? String(row.error) : null });
  return out;
}

// --- Games ---------------------------------------------------------------------------

type Phase = WantedBoard["phase"];

function phaseOfGame(raw: RawAttendanceGame): Phase {
  const phase = phaseOf(raw, nowSec());
  if (phase === "starting" || phase === "announced") return "announced";
  if (phase === "ending") return "ended";
  return phase;
}

function gameName(raw: RawAttendanceGame): string {
  return (raw.thread_name || `${raw.mode ?? "Game"} ${stableId(raw)}`).replace(/\s*Reservations\s*$/i, "");
}

const isFiller = (slot: string) => slot.startsWith("_FILL_");
const isCoop = (slot: string) => slot.includes("_coop");
/** "Germany_coop", "Germany_coop_2" → "Germany". */
const baseNation = (slot: string) => slot.replace(/_coop(_\d+)?$/, "");

/** The player's seats in a game: main nation, co-op of a nation, or filler. */
function seatsOf(raw: RawAttendanceGame): { user_id: string; slot: string; nation: string; kind: WantedRosterPlayer["kind"] }[] {
  return Object.entries(raw.reservations)
    .filter(([, userId]) => userId && userId !== "0")
    .map(([slot, userId]) => ({
      user_id: userId,
      slot,
      nation: isFiller(slot) ? "Filler" : baseNation(slot),
      kind: isFiller(slot) ? ("filler" as const) : isCoop(slot) ? ("coop" as const) : ("main" as const),
    }));
}

/** A game on a server. The preview's map lobbies aren't Games-page games: build those from the lobby. */
async function loadGame(gameId: string, guildId: string): Promise<RawAttendanceGame | null> {
  const raw = await loadRaw(gameId, guildId);
  if (raw || !isSchedulerDemo()) return raw;
  const lobby = demoLobbyState(gameId);
  if (!lobby) return null;
  const game = lobby.game as Record<string, unknown>;
  return {
    storage_key: gameId,
    mode: typeof game.mode === "string" ? game.mode : null,
    status: "active",
    thread_name: typeof game.thread_name === "string" ? game.thread_name : null,
    host_id: game.host_id ? String(game.host_id) : null,
    start_timestamp: num(game.start_timestamp) || null,
    data: { wanted: game.wanted === true, game_started: Boolean(game.game_started), game_started_at: game.game_started ? num(game.start_timestamp) : 0 },
    reservations: Object.fromEntries(lobby.reservations.map((entry) => [entry.slot_key, String(entry.user_id)])),
  };
}

async function wantedGame(gameId: string, guildId: string): Promise<RawAttendanceGame> {
  const raw = await loadGame(gameId, guildId);
  if (!raw) throw new WantedError("That game isn't on this server.");
  if (raw.data.wanted !== true) throw new WantedError("That isn't a Wanted game.");
  return raw;
}

/** When the game's ratings were fixed: its start, or now while it hasn't started. */
function ratingTime(raw: RawAttendanceGame): number {
  return num(raw.data.game_started_at) || (raw.data.game_started ? num(raw.start_timestamp) : 0) || nowSec();
}

/** A player's name as the rest of the site shows it: in-game nickname first. */
function memberName(names: Map<string, DirectoryMember>, id: string): string {
  const member = names.get(id);
  return member?.ingame_nickname || member?.display_name || member?.username || `#${id}`;
}

async function buildBoard(raw: RawAttendanceGame, guildId: string, forHost: boolean): Promise<WantedBoard> {
  const seats = seatsOf(raw);
  const mains = seats.filter((seat) => seat.kind === "main");
  const mainIds = [...new Set(mains.map((seat) => seat.user_id))];
  const at = ratingTime(raw);
  const gameId = stableId(raw);
  const [current, since, paid, names] = await Promise.all([
    starsNow(guildId, mainIds),
    starChangesSince(guildId, mainIds, at),
    paidByNation(guildId, gameId),
    lookupMembers(seats.map((seat) => seat.user_id), guildId, true),
  ]);
  const nameOf = (id: string) => memberName(names, id);
  const nations: WantedNation[] = mains.map((seat) => {
    const playerStars = current.has(seat.user_id) ? Math.max(0, (current.get(seat.user_id) ?? 0) - (since.get(seat.user_id) ?? 0)) : null;
    const coops = seats
      .filter((other) => other.kind === "coop" && other.nation === seat.nation)
      .map((other) => ({ user_id: other.user_id, name: nameOf(other.user_id) }));
    const rating = nationStars(seat.nation) + (playerStars ?? 0) + coops.length * COOP_STARS;
    const bounty = bountyOf(rating);
    const spent = Math.max(0, paid.get(seat.nation) ?? 0);
    return {
      nation: seat.nation,
      nation_stars: nationStars(seat.nation),
      player: { user_id: seat.user_id, name: nameOf(seat.user_id), avatar_url: names.get(seat.user_id)?.avatar_url ?? null },
      ...(forHost ? { player_stars: playerStars } : {}),
      coops,
      rating,
      bounty,
      paid: spent,
      left: Math.max(0, bounty - spent),
    };
  });
  nations.sort((a, b) => b.rating - a.rating || a.nation.localeCompare(b.nation));
  const board: WantedBoard = { game_id: gameId, name: gameName(raw), mode: raw.mode ?? "Unknown", phase: phaseOfGame(raw), nations };
  if (forHost) {
    board.roster = seats
      .map((seat) => ({
        user_id: seat.user_id,
        name: nameOf(seat.user_id),
        avatar_url: names.get(seat.user_id)?.avatar_url ?? null,
        nation: seat.nation,
        kind: seat.kind,
      }))
      .sort((a, b) => a.nation.localeCompare(b.nation) || (a.kind === "main" ? -1 : 1));
  }
  return board;
}

/** A Wanted game's board (null: not a Wanted game, or not on that server). Hosts also get player stars and the roster. */
export async function getWantedBoard(gameId: string, guildId: string, forHost: boolean): Promise<WantedBoard | null> {
  const raw = await loadGame(gameId, guildId);
  if (!raw || raw.data.wanted !== true) return null;
  return buildBoard(raw, guildId, forHost);
}

async function wantedGamesOf(userId: string, guildId: string): Promise<RawAttendanceGame[]> {
  if (isSchedulerDemo()) {
    return demoControlRaw().filter((raw) => raw.data.wanted === true && Object.values(raw.reservations).includes(userId));
  }
  const [rows] = await getPool().query<GameRow[]>(
    `SELECT ${GAME_COLUMNS} FROM games
     WHERE guild_id = ? AND JSON_UNQUOTE(JSON_EXTRACT(game_data, '$.wanted')) = 'true'
       AND thread_id IN (SELECT thread_id FROM game_reservations WHERE user_id = ?)
     ORDER BY ${GAME_ACTIVITY_SQL} DESC LIMIT 20`,
    [guildId, userId],
  );
  return rawGames(rows);
}

// --- Hall of Fame ----------------------------------------------------------------

const HALL_TOP = 10;
const HALL_GAMES = 30;
const hallCache = new TtlCache<WantedHall>(30_000, 50);

/** Every ledger row of a server, oldest first. */
async function allLedgerRows(guildId: string): Promise<LedgerRow[]> {
  if (isSchedulerDemo()) {
    return demo()
      .ledger.filter((row) => row.guild_id === guildId)
      .sort((a, b) => a.created_at - b.created_at || a.id - b.id);
  }
  await ensureTables();
  const [rows] = await getPool().query<RowDataPacket[]>(
    "SELECT * FROM wanted_ledger WHERE guild_id = ? ORDER BY created_at ASC, id ASC LIMIT 50000",
    [guildId],
  );
  return rows.map(ledgerRow);
}

/** Everyone's stars on a server, highest first. */
async function allStars(guildId: string): Promise<{ user_id: string; stars: number }[]> {
  if (isSchedulerDemo()) {
    const prefix = `${guildId}:`;
    return [...demo().stars.entries()]
      .filter(([key]) => key.startsWith(prefix))
      .map(([key, stars]) => ({ user_id: key.slice(prefix.length), stars }))
      .sort((a, b) => b.stars - a.stars);
  }
  await ensureTables();
  const [rows] = await getPool().query<RowDataPacket[]>(
    "SELECT user_id, stars FROM wanted_stars WHERE guild_id = ? AND stars > 0 ORDER BY stars DESC LIMIT 100",
    [guildId],
  );
  return rows.map((row) => ({ user_id: String(row.user_id), stars: num(row.stars) }));
}

/** A server's Wanted games, newest first. */
async function allWantedGames(guildId: string): Promise<RawAttendanceGame[]> {
  if (isSchedulerDemo()) return demoControlRaw().filter((raw) => raw.data.wanted === true);
  const [rows] = await getPool().query<GameRow[]>(
    `SELECT ${GAME_COLUMNS} FROM games
     WHERE guild_id = ? AND JSON_UNQUOTE(JSON_EXTRACT(game_data, '$.wanted')) = 'true'
     ORDER BY ${GAME_ACTIVITY_SQL} DESC LIMIT ${HALL_GAMES * 2}`,
    [guildId],
  );
  return rawGames(rows);
}

/**
 * Who held the most stars for longest: replays every star change (reversals
 * included, as they happened). Ties keep the player already on top.
 */
function longestOnTop(rows: LedgerRow[], now: number): { user_id: string; seconds: number; current: boolean } | null {
  const stars = new Map<string, number>();
  const held = new Map<string, number>();
  let leader: string | null = null;
  let since = 0;
  for (const row of rows) {
    if (row.stars_after === null) continue;
    if (leader) held.set(leader, (held.get(leader) ?? 0) + Math.max(0, row.created_at - since));
    since = row.created_at;
    stars.set(row.user_id, row.stars_after);
    const top = Math.max(0, ...stars.values());
    if (top === 0) leader = null;
    else if (!leader || (stars.get(leader) ?? 0) < top) {
      leader = [...stars.entries()].filter(([, value]) => value === top).map(([id]) => id).sort()[0];
    }
  }
  if (leader) held.set(leader, (held.get(leader) ?? 0) + Math.max(0, now - since));
  const best = [...held.entries()].sort((a, b) => b[1] - a[1])[0];
  return best && best[1] > 0 ? { user_id: best[0], seconds: best[1], current: best[0] === leader } : null;
}

async function buildHall(guildId: string): Promise<WantedHall> {
  const [rows, starRows, rawList] = await Promise.all([allLedgerRows(guildId), allStars(guildId), allWantedGames(guildId)]);
  const statuses = await requestStatuses(rows.filter((row) => row.delta_commends > 0));
  const standing = rows.filter((row) => row.role !== "reversal" && row.reversed_by === null);
  const paidOf = (row: LedgerRow) =>
    (row.role === "killer" || row.role === "helper") && row.delta_commends > 0 && (!row.commend_request_id || statuses.get(row.commend_request_id)?.status !== "error")
      ? row.delta_commends
      : 0;

  // Leaderboards.
  const tally = (pick: (row: LedgerRow) => number) => {
    const out = new Map<string, number>();
    for (const row of standing) {
      const value = pick(row);
      if (value > 0) out.set(row.user_id, (out.get(row.user_id) ?? 0) + value);
    }
    return [...out.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, HALL_TOP);
  };
  const collected = tally(paidOf);
  const kills = tally((row) => (row.role === "killer" ? 1 : 0));
  const assists = tally((row) => (row.role === "helper" ? 1 : 0));
  const deaths = tally((row) => (row.role === "victim" || row.role === "coop" ? 1 : 0));
  const stars = starRows.filter((row) => row.stars > 0).slice(0, HALL_TOP).map((row) => [row.user_id, row.stars] as [string, number]);

  // Kills, grouped.
  const groups = new Map<string, LedgerRow[]>();
  for (const row of standing) {
    if (!row.kill_id) continue;
    const list = groups.get(row.kill_id) ?? [];
    list.push(row);
    groups.set(row.kill_id, list);
  }
  const killList = [...groups.values()]
    .map((group) => {
      const killer = group.find((row) => row.role === "killer") ?? null;
      return {
        killer,
        game_id: group[0].game_id,
        game_name: group[0].game_name,
        at: group[0].created_at,
        victim_nation: group[0].victim_nation ?? "?",
        helpers: group.filter((row) => row.role === "helper").length,
        commends: group.reduce((sum, row) => sum + paidOf(row), 0),
      };
    })
    .filter((kill) => kill.killer);

  // Records.
  const biggest = [...killList].sort((a, b) => b.commends - a.commends || a.at - b.at)[0];
  const perGame = new Map<string, { user_id: string; game_name: string | null; kills: number }>();
  for (const kill of killList) {
    const key = `${kill.killer?.user_id}:${kill.game_id}`;
    const entry = perGame.get(key) ?? { user_id: kill.killer?.user_id as string, game_name: kill.game_name, kills: 0 };
    entry.kills += 1;
    perGame.set(key, entry);
  }
  const mostInGame = [...perGame.values()].sort((a, b) => b.kills - a.kills)[0];
  const onTop = longestOnTop(rows, nowSec());

  // Games.
  const games = rawList.filter((raw) => phaseOfGame(raw) !== "cancelled").slice(0, HALL_GAMES);
  const boards = await Promise.all(games.map((raw) => buildBoard(raw, guildId, false).catch(() => null)));

  // Names.
  const ids = new Set<string>([...collected, ...kills, ...assists, ...deaths, ...stars].map(([id]) => id));
  for (const kill of killList) if (kill.killer) ids.add(kill.killer.user_id);
  if (mostInGame) ids.add(mostInGame.user_id);
  if (onTop) ids.add(onTop.user_id);
  for (const row of standing) if (paidOf(row) > 0) ids.add(row.user_id);
  for (const gameBoard of boards) {
    const top = gameBoard?.nations[0]?.player;
    if (top) ids.add(top.user_id);
  }
  const names = await lookupMembers([...ids], guildId, true);
  const person = (id: string): WantedHallPerson => ({ user_id: id, name: memberName(names, id), avatar_url: names.get(id)?.avatar_url ?? null });
  const board = (list: [string, number][]): WantedHallRow[] => list.map(([id, value]) => ({ ...person(id), value }));

  const hallGames: WantedHallGame[] = games.map((raw, index) => {
    const id = stableId(raw);
    const top = boards[index]?.nations[0] ?? null;
    const earned = new Map<string, number>();
    for (const row of standing) {
      if (row.game_id !== id) continue;
      const value = paidOf(row);
      if (value > 0) earned.set(row.user_id, (earned.get(row.user_id) ?? 0) + value);
    }
    const earner = [...earned.entries()].sort((a, b) => b[1] - a[1])[0];
    return {
      game_id: id,
      name: gameName(raw),
      mode: raw.mode ?? "Unknown",
      phase: phaseOfGame(raw),
      at: num(raw.data.game_started_at) || raw.start_timestamp || null,
      top_wanted: top ? { nation: top.nation, rating: top.rating, bounty: top.bounty, player: top.player ? person(top.player.user_id) : null } : null,
      top_earner: earner ? { ...person(earner[0]), commends: earner[1] } : null,
      kills: killList
        .filter((kill) => kill.game_id === id)
        .sort((a, b) => a.at - b.at)
        .map((kill) => ({
          at: kill.at,
          victim_nation: kill.victim_nation,
          killer: kill.killer ? person(kill.killer.user_id) : null,
          killer_nation: kill.killer?.nation ?? null,
          helpers: kill.helpers,
          commends: kill.commends,
        })),
    };
  });

  return {
    totals: {
      games: games.length,
      kills: killList.length,
      commends: standing.reduce((sum, row) => sum + paidOf(row), 0),
    },
    boards: { stars: board(stars), collected: board(collected), kills: board(kills), assists: board(assists), deaths: board(deaths) },
    records: {
      biggest_bounty:
        biggest && biggest.commends > 0 && biggest.killer
          ? { ...person(biggest.killer.user_id), commends: biggest.commends, victim_nation: biggest.victim_nation, game_name: biggest.game_name, at: biggest.at }
          : null,
      most_kills_in_game: mostInGame ? { ...person(mostInGame.user_id), kills: mostInGame.kills, game_name: mostInGame.game_name } : null,
      longest_on_top: onTop ? { ...person(onTop.user_id), seconds: onTop.seconds, current: onTop.current } : null,
    },
    games: hallGames,
  };
}

/** A server's Wanted Hall of Fame (cached for 30 seconds; the preview is never cached). */
export async function getWantedHall(guildId: string): Promise<WantedHall> {
  if (isSchedulerDemo()) return buildHall(guildId);
  return hallCache.get(guildId, () => buildHall(guildId));
}

/** A player's stars, history and the Wanted games they were in. Hosts only. */
/** Every kill-related row of one player that still stands (not reversed, not a reversal). */
async function standingKillRows(guildId: string, userId: string): Promise<LedgerRow[]> {
  const roles = new Set<WantedRole>(["killer", "helper", "victim", "coop", "loser"]);
  if (isSchedulerDemo()) {
    return demo()
      .ledger.filter((row) => row.guild_id === guildId && row.user_id === userId && roles.has(row.role) && row.reversed_by === null)
      .sort((a, b) => b.created_at - a.created_at || b.id - a.id);
  }
  await ensureTables();
  const [rows] = await getPool().query<RowDataPacket[]>(
    `SELECT * FROM wanted_ledger
     WHERE guild_id = ? AND user_id = ? AND role IN ('killer', 'helper', 'victim', 'coop', 'loser') AND reversed_by IS NULL
     ORDER BY created_at DESC, id DESC`,
    [guildId, userId],
  );
  return rows.map(ledgerRow);
}

/** A player's public Wanted poster, or null when they've never been in Wanted. */
export async function getWantedPoster(userId: string, guildId: string): Promise<WantedPoster | null> {
  const [current, rows] = await Promise.all([starsNow(guildId, [userId]), standingKillRows(guildId, userId)]);
  if (!current.has(userId) && rows.length === 0) return null;
  const statuses = await requestStatuses(rows);
  const paid = (row: LedgerRow) => !row.commend_request_id || statuses.get(row.commend_request_id)?.status !== "error";
  const kills = rows.filter((row) => row.role === "killer");
  const byNation = new Map<string, number>();
  for (const row of kills) {
    if (row.victim_nation) byNation.set(row.victim_nation, (byNation.get(row.victim_nation) ?? 0) + 1);
  }
  const names = await lookupMembers([userId], guildId, true);
  const last = kills.find((row) => row.victim_nation);
  return {
    user_id: userId,
    name: memberName(names, userId),
    avatar_url: names.get(userId)?.avatar_url ?? null,
    stars: current.has(userId) ? (current.get(userId) as number) : null,
    collected: rows
      .filter((row) => (row.role === "killer" || row.role === "helper") && row.delta_commends > 0 && paid(row))
      .reduce((sum, row) => sum + row.delta_commends, 0),
    kills: kills.length,
    assists: rows.filter((row) => row.role === "helper").length,
    deaths: rows.filter((row) => row.role === "victim" || row.role === "coop").length,
    kills_by_nation: [...byNation.entries()].map(([nation, count]) => ({ nation, count })).sort((a, b) => b.count - a.count || a.nation.localeCompare(b.nation)),
    last_kill: last ? { victim_nation: last.victim_nation as string, game_name: last.game_name, at: last.created_at } : null,
  };
}

export async function getWantedPlayer(userId: string, guildId: string): Promise<WantedPlayer> {
  const [current, rows, games] = await Promise.all([starsNow(guildId, [userId]), historyRows(guildId, userId), wantedGamesOf(userId, guildId)]);
  const [statuses, hosts] = await Promise.all([requestStatuses(rows), lookupMembers(rows.map((row) => row.host_id), guildId)]);
  const stars = current.has(userId) ? (current.get(userId) as number) : null;
  const history: WantedEntry[] = rows.map((row) => {
    const status = row.commend_request_id ? statuses.get(row.commend_request_id) : undefined;
    const host = hosts.get(row.host_id);
    return {
      id: row.id,
      created_at: row.created_at,
      game_id: row.game_id,
      game_name: row.game_name,
      kill_id: row.kill_id,
      role: row.role,
      nation: row.nation,
      victim_nation: row.victim_nation,
      delta_stars: row.delta_stars,
      stars_after: row.stars_after,
      delta_commends: row.delta_commends,
      commend_status: row.commend_request_id
        ? status?.status === "done" || status?.status === "error"
          ? status.status
          : "pending"
        : null,
      commend_error: status?.error ?? null,
      reason: row.reason,
      host_id: row.host_id,
      host_name: host?.display_name || host?.username || null,
      reverses_id: row.reverses_id,
      reversed: row.reversed_by !== null,
    };
  });
  const gameOptions: WantedGameOption[] = games.map((raw) => {
    const seat = seatsOf(raw).find((entry) => entry.user_id === userId);
    return {
      game_id: stableId(raw),
      name: gameName(raw),
      mode: raw.mode ?? "Unknown",
      phase: phaseOfGame(raw),
      at: num(raw.data.game_started_at) || num(raw.start_timestamp) || null,
      nation: seat ? (seat.kind === "coop" ? `${seat.nation} (co-op)` : seat.nation) : "?",
    };
  });
  return { user_id: userId, stars, tier: tierOf(stars), history, games: gameOptions };
}

// --- Changes ---------------------------------------------------------------------------

const SNOWFLAKE_RE = /^\d{5,25}$/;

function reasonOf(raw: unknown): string {
  const reason = typeof raw === "string" ? raw.trim() : "";
  if (reason.length < WANTED_REASON_MIN) throw new WantedError("Write a reason: it's kept with the change for everyone to see.");
  if (reason.length > WANTED_REASON_MAX) throw new WantedError(`Keep the reason under ${WANTED_REASON_MAX} characters.`);
  return reason;
}

function intIn(raw: unknown, min: number, max: number, what: string): number {
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) throw new WantedError(`${what} must be a whole number from ${min} to ${max}.`);
  return value;
}

function userIdOf(raw: unknown): string {
  if (typeof raw !== "string" || !SNOWFLAKE_RE.test(raw)) throw new WantedError("Invalid player.");
  return raw;
}

/** The commend track of a game's mode. */
const commendModeOf = (mode: string | null) => (branchOfMode(mode ?? "") === "HIST" ? "Historical" : "Roleplay");

const clampStars = (value: number) => Math.max(0, Math.min(WANTED_MAX_STARS, value));

export interface WantedResult {
  summary: string;
  /** Commend payouts queued for the bot. */
  queued: number;
}

const signed = (value: number) => (value > 0 ? `+${value}` : String(value));

async function recordKill(host: HostProfile, raw: unknown): Promise<WantedResult> {
  const body = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const gameId = typeof body.game_id === "string" && SNOWFLAKE_RE.test(body.game_id) ? body.game_id : null;
  if (!gameId) throw new WantedError("Pick the game.");
  const game = await wantedGame(gameId, host.guild_id);
  const phase = phaseOfGame(game);
  if (phase === "announced") throw new WantedError("Kills can be recorded once the game has started.");
  if (phase === "cancelled") throw new WantedError("That game was cancelled.");
  const seats = seatsOf(game);
  const victimNation = String(body.victim_nation ?? "");
  const victimSeat = seats.find((seat) => seat.kind === "main" && seat.nation === victimNation);
  if (!victimSeat) throw new WantedError("Pick the nation that was killed, from this game's roster.");
  const reason = reasonOf(body.reason);

  const seatOf = (userId: string) => seats.find((seat) => seat.user_id === userId);
  const collectorsRaw = Array.isArray(body.collectors) ? body.collectors : [];
  const losersRaw = Array.isArray(body.losers) ? body.losers : [];
  if (collectorsRaw.length === 0) throw new WantedError("Pick who made the kill.");
  if (collectorsRaw.length + losersRaw.length > WANTED_MAX_PEOPLE * 2) throw new WantedError("That's too many players for one kill.");
  const seen = new Set<string>();
  const collectors = collectorsRaw.map((entry, index) => {
    const item = (typeof entry === "object" && entry !== null ? entry : {}) as Record<string, unknown>;
    const userId = userIdOf(item.user_id);
    const seat = seatOf(userId);
    if (!seat) throw new WantedError("Everyone in a kill must be in this game's roster.");
    if (seat.nation === victimNation) throw new WantedError(`${victimNation}'s own players can't collect its bounty.`);
    if (seen.has(userId)) throw new WantedError("Each player can only be in a kill once.");
    seen.add(userId);
    return {
      userId,
      seat,
      role: (index === 0 ? "killer" : "helper") as WantedRole,
      commends: intIn(item.commends ?? 0, 0, WANTED_MAX_COMMEND_CHANGE, "Commends"),
      stars: intIn(item.stars ?? 0, -WANTED_MAX_STAR_CHANGE, WANTED_MAX_STAR_CHANGE, "A star change"),
    };
  });
  const losers = losersRaw.map((entry) => {
    const item = (typeof entry === "object" && entry !== null ? entry : {}) as Record<string, unknown>;
    const userId = userIdOf(item.user_id);
    const seat = seatOf(userId);
    if (!seat) throw new WantedError("Everyone in a kill must be in this game's roster.");
    if (seen.has(userId)) throw new WantedError("A player can't be on both sides of a kill.");
    seen.add(userId);
    const role: WantedRole = seat.nation === victimNation ? (seat.kind === "coop" ? "coop" : "victim") : "loser";
    return { userId, seat, role, commends: 0, stars: intIn(item.stars ?? 0, -WANTED_MAX_STAR_CHANGE, WANTED_MAX_STAR_CHANGE, "A star change") };
  });
  if (seen.has(host.discord_id)) throw new WantedError("You're part of this kill — ask another host to record it.");

  const board = await buildBoard(game, host.guild_id, true);
  const victim = board.nations.find((nation) => nation.nation === victimNation);
  if (!victim) throw new WantedError("Pick the nation that was killed, from this game's roster.");
  const totalCommends = collectors.reduce((sum, entry) => sum + entry.commends, 0);
  const name = gameName(game);
  const id = stableId(game);
  const mode = commendModeOf(game.mode);
  const killId = crypto.randomUUID();
  const at = nowSec();
  const people = [...collectors, ...losers];

  const queued: { userId: string; amount: number; rowIndex: number }[] = [];
  let paidBefore = 0;
  const rows = await withTx(host.guild_id, async (tx) => {
    // The cap is checked again under the lock: another host may have just recorded a kill.
    const paid = Math.max(0, (await paidByNation(host.guild_id, id)).get(victimNation) ?? 0);
    paidBefore = paid;
    const left = Math.max(0, victim.bounty - paid);
    if (totalCommends > left) {
      throw new WantedError(
        left === 0
          ? `${victimNation}'s bounty (${victim.bounty}) has already been paid out in this game. Stars can still change: set every commend to 0.`
          : `${victimNation} has ${left} of its ${victim.bounty} commends left in this game — you've handed out ${totalCommends}.`,
      );
    }
    const current = await tx.starsOf(people.map((entry) => entry.userId));
    const inserted: NewLedgerRow[] = [];
    for (const entry of people) {
      const rated = current.has(entry.userId);
      const before = current.get(entry.userId) ?? 0;
      const after = clampStars(before + entry.stars);
      const delta = after - before;
      if (delta !== 0) await tx.setStars(entry.userId, after);
      const row: NewLedgerRow = {
        guild_id: host.guild_id,
        created_at: at,
        game_id: id,
        game_name: name,
        kill_id: killId,
        user_id: entry.userId,
        role: entry.role,
        nation: entry.seat.kind === "coop" ? `${entry.seat.nation} (co-op)` : entry.seat.nation,
        victim_nation: victimNation,
        delta_stars: delta,
        stars_after: delta !== 0 || rated ? after : null,
        delta_commends: entry.commends,
        commend_mode: entry.commends > 0 ? mode : null,
        commend_request_id: null,
        reason,
        host_id: host.discord_id,
        reverses_id: null,
      };
      if (entry.commends > 0) queued.push({ userId: entry.userId, amount: entry.commends, rowIndex: inserted.length });
      inserted.push(row);
    }
    // The payout request ids are known before the rows go in, so a row always names its request.
    for (const item of queued) inserted[item.rowIndex].commend_request_id = crypto.randomUUID();
    for (const row of inserted) await tx.insert(row);
    return inserted;
  });

  for (const item of queued) {
    const row = rows[item.rowIndex];
    await insertRequestWithId(host, row.commend_request_id as string, item.userId, item.amount, mode, `Wanted bounty for ${victimNation} (${name}): ${reason}`, id);
  }

  const names = await lookupMembers(people.map((entry) => entry.userId), host.guild_id, true);
  const nameOf = (userId: string) => memberName(names, userId);
  const killer = collectors[0];
  const summary = `${nameOf(killer.userId)} (${killer.seat.nation}) killed ${victimNation}${
    collectors.length > 1 ? `, helped by ${collectors.slice(1).map((entry) => `${nameOf(entry.userId)} (${entry.seat.nation})`).join(", ")}` : ""
  } — ${totalCommends} of ${victim.bounty} commends`;
  void recordAudit({
    guildId: host.guild_id,
    category: "wanted",
    action: "wanted_kill",
    summary: `${host.display_name || host.username} recorded a Wanted kill in ${name}: ${summary} — ${reason}`,
    actorId: host.discord_id,
    actorName: host.display_name || host.username,
    targetId: victimSeat.user_id,
    targetName: nameOf(victimSeat.user_id),
    gameId: id,
    details: {
      kill_id: killId,
      victim_nation: victimNation,
      rating: victim.rating,
      bounty: victim.bounty,
      people: rows.map((row) => ({
        user_id: row.user_id,
        name: nameOf(row.user_id),
        role: WANTED_ROLE_LABELS[row.role],
        stars: signed(row.delta_stars),
        commends: row.delta_commends,
      })),
      reason,
    },
  });
  await queueBountyPost(host, {
    kind: "kill",
    game_id: id,
    game_name: name,
    victim_nation: victimNation,
    rating: victim.rating,
    bounty: victim.bounty,
    paid: paidBefore + totalCommends,
    people: rows.map((row) => ({ user_id: row.user_id, nation: row.nation, role: row.role, commends: row.delta_commends, stars: row.delta_stars })),
    reason,
  });
  return { summary, queued: queued.length };
}

/**
 * The Discord post for a kill or a kill's reversal (the bot puts it in the
 * game's thread while the game runs, else in the mode's live-posts channel).
 * A post that can't be queued never undoes the kill.
 */
async function queueBountyPost(host: HostProfile, payload: Record<string, unknown>): Promise<void> {
  try {
    await insertRequest({ requestId: crypto.randomUUID(), action: "wanted_post", slotId: null, hostId: host.discord_id, guildId: host.guild_id, payload });
  } catch (error) {
    console.error("[wanted] bounty post not queued:", error);
  }
}

async function insertRequestWithId(
  host: HostProfile,
  requestId: string,
  userId: string,
  amount: number,
  mode: string,
  reason: string,
  gameId: string | null,
): Promise<void> {
  // The bot ties a commend to a game only once that game has ended, so a
  // payout during the game goes in untied (its reason still names the game).
  let tiedGame: string | null = null;
  if (gameId && SNOWFLAKE_RE.test(gameId)) {
    const game = await loadGame(gameId, host.guild_id).catch(() => null);
    if (game && phaseOf(game, nowSec()) === "ended") tiedGame = gameId;
  }
  await insertRequest({
    requestId,
    action: "moderation",
    slotId: null,
    hostId: host.discord_id,
    guildId: host.guild_id,
    payload: {
      user_id: userId,
      op: amount > 0 ? "give" : "take",
      kind: "commend",
      mode,
      amount: Math.abs(amount),
      reason: reason.slice(0, 1000),
      game_id: tiedGame,
    },
  });
}

async function adjust(host: HostProfile, raw: unknown, setTo: boolean): Promise<WantedResult> {
  const body = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const userId = userIdOf(body.user_id);
  if (userId === host.discord_id) throw new WantedError("You can't change your own Wanted record — ask another host.");
  const reason = reasonOf(body.reason);
  const stars = setTo
    ? intIn(body.stars, 0, WANTED_MAX_STARS, "Stars")
    : intIn(body.stars ?? 0, -WANTED_MAX_STAR_CHANGE, WANTED_MAX_STAR_CHANGE, "The star change");
  const commends = setTo ? 0 : intIn(body.commends ?? 0, -WANTED_MAX_COMMEND_CHANGE, WANTED_MAX_COMMEND_CHANGE, "The commend change");
  if (!setTo && stars === 0 && commends === 0) throw new WantedError("Change the stars or the commends (or both).");

  let game: RawAttendanceGame | null = null;
  const gameId = typeof body.game_id === "string" && body.game_id ? body.game_id : null;
  if (gameId) {
    if (!SNOWFLAKE_RE.test(gameId)) throw new WantedError("Invalid game.");
    game = await loadGame(gameId, host.guild_id);
    if (!game) throw new WantedError("That game isn't on this server.");
  }
  let mode: string | null = null;
  if (commends !== 0) {
    mode = game ? commendModeOf(game.mode) : body.mode === "Roleplay" || body.mode === "Historical" ? body.mode : null;
    if (!mode) throw new WantedError("Pick which commends: Roleplay or Historical.");
  }

  const requestId = commends !== 0 ? crypto.randomUUID() : null;
  const row = await withTx(host.guild_id, async (tx) => {
    const current = await tx.starsOf([userId]);
    const before = current.get(userId) ?? 0;
    const after = clampStars(setTo ? stars : before + stars);
    const delta = after - before;
    const willRate = setTo || current.has(userId) || delta !== 0;
    if (willRate && (delta !== 0 || !current.has(userId))) await tx.setStars(userId, after);
    const entry: NewLedgerRow = {
      guild_id: host.guild_id,
      created_at: nowSec(),
      game_id: game ? stableId(game) : null,
      game_name: game ? gameName(game) : null,
      kill_id: null,
      user_id: userId,
      role: setTo ? "set" : "manual",
      nation: null,
      victim_nation: null,
      delta_stars: delta,
      stars_after: willRate ? after : null,
      delta_commends: commends,
      commend_mode: mode,
      commend_request_id: requestId,
      reason,
      host_id: host.discord_id,
      reverses_id: null,
    };
    await tx.insert(entry);
    return entry;
  });
  if (requestId && mode) {
    await insertRequestWithId(host, requestId, userId, commends, mode, `Wanted adjustment${game ? ` (${gameName(game)})` : ""}: ${reason}`, row.game_id);
  }
  const names = await lookupMembers([userId], host.guild_id, true);
  const who = memberName(names, userId);
  const summary = setTo
    ? `${who}'s stars set to ${row.stars_after} (${tierOf(row.stars_after)})`
    : `${who}: ${row.delta_stars !== 0 ? `${signed(row.delta_stars)} stars` : ""}${row.delta_stars !== 0 && commends !== 0 ? ", " : ""}${commends !== 0 ? `${signed(commends)} commends` : ""}`;
  void recordAudit({
    guildId: host.guild_id,
    category: "wanted",
    action: setTo ? "wanted_set" : "wanted_adjust",
    summary: `${host.display_name || host.username}: ${summary} — ${reason}`,
    actorId: host.discord_id,
    actorName: host.display_name || host.username,
    targetId: userId,
    targetName: who,
    gameId: row.game_id,
    details: { stars: row.delta_stars, stars_after: row.stars_after, commends, mode, reason },
  });
  return { summary, queued: requestId ? 1 : 0 };
}

async function reverse(host: HostProfile, raw: unknown): Promise<WantedResult> {
  const body = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const entryId = intIn(body.entry_id, 1, Number.MAX_SAFE_INTEGER, "The entry");
  const reason = reasonOf(body.reason);
  const entry = await entryById(host.guild_id, entryId);
  if (!entry) throw new WantedError("That entry isn't on this server.");
  if (entry.role === "reversal") throw new WantedError("That entry is itself a reversal — record a new change instead.");
  if (entry.reversed_by !== null) throw new WantedError("That entry was reversed already.");
  // A kill is reversed as a whole: everyone in it.
  const group = (entry.kill_id ? await entriesOfKill(host.guild_id, entry.kill_id) : [entry]).filter(
    (row) => row.role !== "reversal" && row.reversed_by === null,
  );
  if (group.some((row) => row.user_id === host.discord_id)) throw new WantedError("You're part of this entry — ask another host to reverse it.");
  const statuses = await requestStatuses(group);

  const takes: { userId: string; amount: number; mode: string; requestId: string; gameId: string | null }[] = [];
  const written = await withTx(host.guild_id, async (tx) => {
    const current = await tx.starsOf(group.map((row) => row.user_id));
    const out: NewLedgerRow[] = [];
    for (const row of group) {
      const rated = current.has(row.user_id);
      const before = current.get(row.user_id) ?? 0;
      const after = clampStars(before - row.delta_stars);
      const delta = after - before;
      if (delta !== 0) {
        await tx.setStars(row.user_id, after);
        current.set(row.user_id, after);
      }
      // A payout the bot refused never reached the player: nothing to take back.
      const refused = row.commend_request_id ? statuses.get(row.commend_request_id)?.status === "error" : false;
      const requestId = row.delta_commends !== 0 && !refused && row.commend_mode ? crypto.randomUUID() : null;
      if (requestId && row.commend_mode) {
        takes.push({ userId: row.user_id, amount: -row.delta_commends, mode: row.commend_mode, requestId, gameId: row.game_id });
      }
      const reversal: NewLedgerRow = {
        guild_id: host.guild_id,
        created_at: nowSec(),
        game_id: row.game_id,
        game_name: row.game_name,
        kill_id: row.kill_id,
        user_id: row.user_id,
        role: "reversal",
        nation: row.nation,
        victim_nation: row.victim_nation,
        delta_stars: delta,
        stars_after: rated || delta !== 0 ? after : null,
        // Nothing to take back when the bot refused the payout.
        delta_commends: refused ? 0 : -row.delta_commends,
        commend_mode: row.commend_mode,
        commend_request_id: requestId,
        reason,
        host_id: host.discord_id,
        reverses_id: row.id,
      };
      const newId = await tx.insert(reversal);
      await tx.markReversed(row.id, newId);
      out.push(reversal);
    }
    return out;
  });
  for (const take of takes) {
    await insertRequestWithId(host, take.requestId, take.userId, take.amount, take.mode, `Wanted reversal${entry.game_name ? ` (${entry.game_name})` : ""}: ${reason}`, take.gameId);
  }
  if (entry.kill_id && entry.game_id) {
    await queueBountyPost(host, {
      kind: "reversal",
      game_id: entry.game_id,
      game_name: entry.game_name,
      victim_nation: entry.victim_nation,
      people: written.map((row, index) => ({
        user_id: row.user_id,
        nation: row.nation,
        role: group[index].role,
        commends: row.delta_commends,
        stars: row.delta_stars,
      })),
      reason,
    });
  }
  const summary = entry.kill_id
    ? `Reversed the kill of ${entry.victim_nation ?? "a nation"}${entry.game_name ? ` in ${entry.game_name}` : ""} (${written.length} player${written.length === 1 ? "" : "s"})`
    : `Reversed a Wanted ${entry.role === "set" ? "star setting" : "adjustment"}`;
  void recordAudit({
    guildId: host.guild_id,
    category: "wanted",
    action: "wanted_reverse",
    summary: `${host.display_name || host.username}: ${summary} — ${reason}`,
    actorId: host.discord_id,
    actorName: host.display_name || host.username,
    targetId: entry.user_id,
    gameId: entry.game_id,
    details: { entry_id: entryId, kill_id: entry.kill_id, reversed: group.map((row) => row.id), reason },
  });
  return { summary, queued: takes.length };
}

/** Apply one host action. Throws WantedError with a message for the host. */
export async function applyWantedAction(host: HostProfile, request: WantedAction | Record<string, unknown>): Promise<WantedResult> {
  const action = (request as { action?: unknown }).action;
  const payload = (request as { payload?: unknown }).payload;
  if (action === "kill") return recordKill(host, payload);
  if (action === "adjust") return adjust(host, payload, false);
  if (action === "set") return adjust(host, payload, true);
  if (action === "reverse") return reverse(host, payload);
  throw new WantedError("Unknown Wanted action.");
}
