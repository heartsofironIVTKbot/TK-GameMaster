import { isCasinoGame } from "@/lib/casinoSettings";
import { NextRequest, NextResponse } from "next/server";
import type { ResultSetHeader, RowDataPacket } from "mysql2";
import type { PoolConnection } from "mysql2/promise";
import { HOME_GUILD_ID } from "@/lib/currentGuild";
import { getPool, DatabaseConfigError } from "@/lib/db";
import { getSession } from "@/lib/session";
import { demoLobbyState } from "@/lib/liveDemo";
import { liveHub } from "@/lib/live/hub";
import { accessDenied, mapAccessFor } from "@/lib/mapAccess";
import { coopPromotions } from "@/lib/coopPromote";
import { recordAudit } from "@/lib/auditLog";
import { lobbySnapshot, lobbyVersion, versionOf } from "@/lib/lobbySnapshot";
import { canViewSealedMap, sealedGameOf, sealedMapDenied } from "@/lib/sealedMap";
import { gameGuildOf, isSchedulerDemo } from "@/lib/scheduleStore";
import {
  gameClosedRefusal,
  isCoopSlot,
  isFillerSlot,
  nationRefusal,
  parseGameData,
  rulesOf,
  type GameDataDocument,
} from "@/lib/reserveRules";
import { gameNations } from "@/lib/gameNations";
import { TurnTooLate, Turns } from "@/lib/turns";
import tagToSlotJson from "@/lib/tag_to_slot.json";

/** Owner tag -> playable country slot name (bot's canonical naming). */
const tagToSlot = tagToSlotJson as Record<string, string>;

/**
 * /api/reserve
 *
 * GET  ?thread_id=<id>  — reservations + lobby metadata for one game thread.
 * POST {thread_id, slot_key, tag?, switch?} — atomically record a reservation
 *      (`switch: true`: leave the player's current nation for it in the same
 *      step, as long as the host hasn't locked them on it). `tag`
 *      = the map nation's tag, so a lock on the bot's name for it ("Australia")
 *      also covers the map's ("Commonwealth of Australia").
 *
 * ``slot_key`` must be a playable country slot name in the bot's convention
 * (e.g. "Germany", "Soviet Union", "British RAJ"), NOT a map state name or
 * owner tag. Raw owner tags are translated here as a convenience ("GER" ->
 * "Germany") using lib/tag_to_slot.json, and the map UI resolves tags before
 * posting.
 *
 * POST first checks the player and the game's rules with nothing locked
 * (`check`), then mirrors the bot's `_commit_reservation_mysql` transaction
 * (`withGame`): lock the games row and reservation rows, validate (rules
 * unchanged since the checks, duplicate slot, duplicate user, coop parent,
 * optional capacity), insert into `game_reservations`, bump
 * `games.reservations_rev`, enqueue a `reservation_sync_queue` event, and
 * commit. The bot's 10s `reservation_sync_loop` then merges the row into the
 * game document and re-renders the Discord reservation board.
 *
 * DELETE {thread_id} removes the caller's reservation for that game: it
 * deletes their `game_reservations` row, bumps `reservations_rev`, and
 * enqueues an unreserve event (action='unreserve') that the bot's sync loop
 * consumes to strip the user from the game document and re-render the board.
 */

const THREAD_ID_RE = /^\d{10,}$/;

interface GamesRow extends RowDataPacket {
  thread_id: string;
  /** The game's Discord server (multi-server). */
  guild_id?: string | null;
  thread_name?: string | null;
  mode: string | null;
  status: string | null;
  game_started: number | boolean;
  start_timestamp?: number | null;
  game_data: unknown;
}

interface SlotRow extends RowDataPacket {
  slot_key: string;
  user_id: string;
}

const GAME_SQL = `SELECT thread_id, CAST(guild_id AS CHAR) AS guild_id, thread_name, mode, status, game_started,
    start_timestamp, game_data FROM games WHERE thread_id = ?`;

/** As text: a Discord id is too long for a JavaScript number, its last digits would change. */
const SLOTS_SQL = "SELECT slot_key, CAST(user_id AS CHAR) AS user_id FROM game_reservations WHERE thread_id = ?";

/** A plain "no" with the reason for the player. */
class Refused extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

/** Longer than this in line for a game, and the player is asked to try again. */
const MAX_WAIT_MS = 20_000;
const turns = new Turns(MAX_WAIT_MS);
/** A save that takes longer is given up: its connection may be dead. Shorter than MAX_WAIT_MS, so the line still gets its turn. */
const MAX_SAVE_MS = 15_000;

class SaveTooLong extends Error {
  constructor() {
    super("Saving took too long");
    this.name = "SaveTooLong";
  }
}

/**
 * Change a game's reservations: one at a time per game, with its row locked;
 * a Refused undoes everything. The others wait before they take one of the
 * site's few connections. `work` may only use the connection it is given:
 * asking the pool for another one while the game is locked can leave all of
 * them waiting for each other.
 */
function withGame<T>(threadId: string, work: (connection: PoolConnection, game: GamesRow) => Promise<T>): Promise<T> {
  return turns.take(threadId, async () => {
    const connection = await getPool().getConnection();
    const save = async () => {
      try {
        await connection.beginTransaction();
        const [rows] = await connection.query<GamesRow[]>(`${GAME_SQL} FOR UPDATE`, [threadId]);
        if (!rows[0]) throw new Refused("Game not found", 404);
        const result = await work(connection, rows[0]);
        await connection.commit();
        return result;
      } catch (error) {
        await connection.rollback().catch(() => {});
        throw error;
      }
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tooLong = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new SaveTooLong()), MAX_SAVE_MS);
    });
    let givenUp = false;
    try {
      return await Promise.race([save(), tooLong]);
    } catch (error) {
      givenUp = error instanceof SaveTooLong;
      throw error;
    } finally {
      clearTimeout(timer);
      // Closing it undoes what wasn't saved. A rollback would wait behind the stuck question.
      if (givenUp) connection.destroy();
      else connection.release();
    }
  });
}

/** What a request that went wrong gets. */
function failure(error: unknown, method: string): NextResponse {
  if (error instanceof Refused) return jsonError(error.message, error.status);
  if (error instanceof DatabaseConfigError) {
    console.error("[reserve] database configuration error:", error.message);
    return jsonError(error.message, 503);
  }
  console.error(`[reserve] ${method} failed:`, error);
  if (error instanceof TurnTooLate || error instanceof SaveTooLong || (error as { code?: string } | null)?.code === "ER_LOCK_WAIT_TIMEOUT") {
    return jsonError("This game is very busy right now. Try again in a moment.", 503);
  }
  return jsonError("Database unavailable", 503);
}

/**
 * The main player left these slots: move their nations' co-op players up
 * (the first co-op becomes main, lib/coopPromote.ts) in the same transaction,
 * and queue each move for the bot (which DMs the new main).
 */
async function promoteCoops(connection: PoolConnection, threadId: string, leftSlots: string[], nowSec: number): Promise<void> {
  const mains = leftSlots.filter((slot) => !isCoopSlot(slot) && !isFillerSlot(slot));
  if (mains.length === 0) return;
  const [rows] = await connection.query<SlotRow[]>(`${SLOTS_SQL} FOR UPDATE`, [threadId]);
  const moves = coopPromotions(new Map(rows.map((row) => [String(row.slot_key), String(row.user_id)])), mains);
  for (const move of moves) {
    await connection.query("DELETE FROM game_reservations WHERE thread_id = ? AND slot_key = ?", [threadId, move.from]);
  }
  for (const move of moves) {
    await connection.query("INSERT INTO game_reservations (thread_id, slot_key, user_id) VALUES (?, ?, ?)", [threadId, move.to, move.user_id]);
    await connection.query(
      "INSERT INTO reservation_sync_queue (thread_id, user_id, slot_key, created_at) VALUES (?, ?, ?, ?)",
      [threadId, move.user_id, move.to, nowSec],
    );
  }
}

function jsonError(message: string, status: number): NextResponse {
  return NextResponse.json({ error: message }, { status });
}

/** "Germany", "the Germany co-op slot", "a filler slot (Spare)". */
function slotLabel(slotKey: string): string {
  if (isFillerSlot(slotKey)) {
    const name = slotKey.slice("_FILL_".length).replace(/_/g, " ").trim();
    return name ? `a filler slot (${name})` : "a filler slot";
  }
  if (isCoopSlot(slotKey)) return `the ${slotKey.split("_coop", 1)[0]} co-op slot`;
  return slotKey;
}

function auditReservation(
  game: GamesRow,
  threadId: string,
  session: { discord_id: string; username: string; ingame_nickname?: string | null },
  action: "reserve" | "reserve_coop" | "reserve_filler" | "unreserve",
  slotKey: string,
) {
  const who = session.ingame_nickname || session.username;
  const verb = action === "unreserve" ? "unreserved" : "reserved";
  const where = game.thread_name ? ` in ${game.thread_name}` : "";
  void recordAudit({
    guildId: game.guild_id ? String(game.guild_id) : HOME_GUILD_ID,
    category: "reservation",
    action,
    summary: `${who} ${verb} ${slotKey ? slotLabel(slotKey) : "their slot"}${where}`,
    actorId: session.discord_id,
    actorName: who,
    gameId: threadId,
    details: { slot: slotKey || null },
  });
}

/**
 * GET ?thread_id=<id>[&known=<version>]
 *
 * Lobby state for the live map. Viewers pass the `version` from their last
 * response as `known`; while nothing changed they get a tiny
 * `{ unchanged: true, version }` reply (one cheap primary-key read on our
 * side, shared across viewers). See lib/lobbySnapshot.ts.
 */
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const threadId = searchParams.get("thread_id");
  if (!threadId || !THREAD_ID_RE.test(threadId)) {
    return jsonError("thread_id query param is required", 400);
  }
  const known = searchParams.get("known");
  if (isSchedulerDemo()) {
    const demo = demoLobbyState(threadId);
    if (demo) {
      // The preview's start time is "now + 26h" (moves every second), so it
      // stays out of the version.
      const version = versionOf({ game: { ...demo.game, start_timestamp: null }, reservations: demo.reservations });
      return NextResponse.json(known === version ? { unchanged: true, version } : { ...demo, version });
    }
  }

  try {
    // Only the game's server's members, signed in (lib/mapAccess.ts).
    const guildId = await gameGuildOf(threadId);
    const access = await mapAccessFor(guildId);
    if (!access.ok) return accessDenied(access);
    const version = await lobbyVersion(threadId);
    // Built once per version and shared, so checking it on every poll is cheap.
    const snapshot = await lobbySnapshot(threadId, version);
    // House of Secrets: the map is closed until the start, except to the host,
    // co-hosts and Host Management (lib/sealedMap.ts). Checked before the
    // "unchanged" reply too, so nobody keeps a view they had before.
    if (snapshot.game?.casino_secrets) {
      // Read fresh and exact (co-host ids are stored as numbers too long for JSON.parse).
      const game = await sealedGameOf(threadId);
      if (game?.sealed && !(await canViewSealedMap(game, access.userId))) return sealedMapDenied();
    }
    if (known === version) return NextResponse.json({ unchanged: true, version });
    return NextResponse.json({ ...snapshot, version });
  } catch (error) {
    if (error instanceof DatabaseConfigError) {
      console.error("[reserve] database configuration error:", error.message);
      return jsonError(error.message, 503);
    }
    console.error("[reserve] GET failed:", error);
    return jsonError("Database unavailable", 503);
  }
}

export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session) {
    return jsonError("Not authenticated — log in with Discord first", 401);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid JSON body", 400);
  }
  const payload = (body ?? {}) as Record<string, unknown>;
  const threadId = payload.thread_id;
  const slotKey = payload.slot_key;
  const mapTag = typeof payload.tag === "string" && /^[A-Z0-9]{2,4}$/.test(payload.tag) ? payload.tag : null;
  const switching = payload.switch === true;

  if (typeof threadId !== "string" || !THREAD_ID_RE.test(threadId)) {
    return jsonError("thread_id must be a valid Discord thread id", 400);
  }
  if (
    typeof slotKey !== "string" ||
    !slotKey.trim() ||
    slotKey.length > 128
  ) {
    return jsonError("slot_key must be a non-empty string (max 128 chars)", 400);
  }

  // Translate raw owner tags to the bot's playable slot names when a client
  // posts a tag (e.g. "GER" -> "Germany").
  const asked: Asked = {
    threadId,
    slotKey: tagToSlot[slotKey.trim().toUpperCase()] ?? slotKey.trim(),
    mapTag,
    userId: session.discord_id,
    switching,
  };

  try {
    for (let attempt = 1; ; attempt++) {
      const checked = await check(asked);
      if (checked instanceof Response) return checked;
      const game = await save(asked, checked);
      if (!game) {
        // The host changed the game's rules in between: check again.
        if (attempt < MAX_CHECKS) continue;
        return jsonError("The host is changing this game right now. Try again in a moment.", 409);
      }
      const { slot } = checked;
      liveHub().release(threadId, session.discord_id);
      liveHub().lobbyChanged(threadId);
      auditReservation(game, threadId, session, isFillerSlot(slot) ? "reserve_filler" : isCoopSlot(slot) ? "reserve_coop" : "reserve", slot);
      return NextResponse.json({
        ok: true,
        reservation: {
          thread_id: threadId,
          slot_key: slot,
          user_id: session.discord_id,
        },
      });
    }
  } catch (error) {
    return failure(error, "POST");
  }
}

interface Asked {
  threadId: string;
  slotKey: string;
  mapTag: string | null;
  userId: string;
  switching: boolean;
}

interface Checked {
  /** The bot's name for the nation. */
  slot: string;
  /** The rules it was checked by (rulesOf). */
  rules: string;
}

/** How often a reservation is checked anew because the game's rules changed meanwhile. */
const MAX_CHECKS = 3;

/** May this player take this nation? Nothing is locked yet, so this can take its time and ask the database freely. */
async function check({ threadId, slotKey, mapTag, userId }: Asked): Promise<Checked | Response> {
  const [rows] = await getPool().query<GamesRow[]>(GAME_SQL, [threadId]);
  const game = rows[0] ?? null;
  // Only the game's server's members (lib/mapAccess.ts).
  const access = await mapAccessFor(game && (game.guild_id || HOME_GUILD_ID));
  if (!access.ok) return accessDenied(access);
  if (!game) return jsonError("Game not found", 404);
  const gameData = parseGameData(game.game_data);
  // The map's nation name ("German Reich") → the bot's for the game's mode
  // ("Germany"), so the bot accepts it and one nation can't be taken twice.
  const nations = await gameNations(game.guild_id ?? undefined, String(game.mode ?? ""), gameData.custom_map);
  const slot = nations.slotOf(mapTag, slotKey);
  if (slot === null) return jsonError("That nation isn't playable in this game", 409);

  // Closed games, locks, bans, access levels and IronLegion (lib/reserveRules.ts,
  // shared with the map's 30-second hold).
  const refusal =
    gameClosedRefusal(game, gameData) ??
    (await nationRefusal(getPool(), { game, gameData, slot, mapTag, userId, modeMajors: nations.lists?.majors ?? null }));
  if (refusal) return jsonError(refusal.message, refusal.status);
  return { slot, rules: rulesOf(game, gameData) };
}

/** Write a checked reservation down. Null: the game's rules aren't those it was checked by any more. */
function save({ threadId, mapTag, userId, switching }: Asked, { slot, rules }: Checked): Promise<GamesRow | null> {
  return withGame(threadId, async (connection, game) => {
    const gameData = parseGameData(game.game_data);
    if (rulesOf(game, gameData) !== rules) return null;
    // Its time can have passed since.
    const closed = gameClosedRefusal(game, gameData);
    if (closed) throw new Refused(closed.message, closed.status);

    // Someone else picked this nation first: it's theirs for 30 s (lib/live/hub.ts).
    // Co-op and filler slots aren't held.
    if (!isFillerSlot(slot) && !isCoopSlot(slot)) {
      const holder = liveHub().holderOf(threadId, mapTag);
      if (holder && holder.user_id !== userId) {
        const seconds = Math.max(1, Math.ceil(holder.ends_in_ms / 1000));
        throw new Refused(`${holder.name} is picking this nation right now. Try again in ${seconds}s if they don't take it.`, 409);
      }
    }

    // Lock the reservation rows and validate the slot.
    const [slotRows] = await connection.query<SlotRow[]>(`${SLOTS_SQL} FOR UPDATE`, [threadId]);
    const takenSlots = new Map(slotRows.map((row) => [String(row.slot_key), String(row.user_id)]));

    if (takenSlots.has(slot)) throw new Refused(`${slot} is already reserved`, 409);
    const mine = [...takenSlots.entries()].filter(([, holder]) => holder === userId).map(([key]) => key);
    if (mine.length > 0 && !switching) throw new Refused("You already have a reservation in this game", 409);
    const nowSec = Math.floor(Date.now() / 1000);
    if (mine.length > 0) {
      // Switching nation: leave the old one in the same step (unless the host placed them).
      const lockUntil = hostLockOf(gameData, userId);
      if (lockUntil === 0) throw new Refused("The host placed you on your nation: ask a host if you need to change it.", 409);
      if (lockUntil > nowSec) {
        throw new Refused(`The host just placed you on your nation: you can change it in ${lockUntil - nowSec}s.`, 409);
      }
      await connection.query("DELETE FROM game_reservations WHERE thread_id = ? AND user_id = ?", [threadId, userId]);
      await connection.query(
        `INSERT INTO reservation_sync_queue (thread_id, user_id, slot_key, action, created_at) VALUES (?, ?, '', 'unreserve', ?)`,
        [threadId, userId, nowSec],
      );
      for (const key of mine) takenSlots.delete(key);
      // Leaving a major: its first co-op takes over.
      await promoteCoops(connection, threadId, mine, nowSec);
    }
    if (isCoopSlot(slot)) {
      const mainNation = slot.split("_coop", 1)[0];
      if (!takenSlots.has(mainNation)) throw new Refused(`${mainNation} must be reserved before its co-op slot`, 409);
    }
    // Best-effort capacity check: only when the game document carries a
    // numeric `capacity` (the bot enforces mode-specific caps server-side).
    if (!isCoopSlot(slot) && !isFillerSlot(slot) && typeof gameData.capacity === "number") {
      const nationCount = [...takenSlots.keys()].filter((key) => !isCoopSlot(key) && !isFillerSlot(key)).length;
      if (nationCount >= gameData.capacity) throw new Refused("All nation slots are filled", 409);
    }

    try {
      await connection.query("INSERT INTO game_reservations (thread_id, slot_key, user_id) VALUES (?, ?, ?)", [threadId, slot, userId]);
    } catch (error) {
      if ((error as { code?: string } | null)?.code !== "ER_DUP_ENTRY") throw error;
      // UNIQUE(thread_id, slot_key): someone the lock doesn't cover was faster.
      console.error("[reserve] insert conflict:", error);
      throw new Refused(`${slot} is already reserved`, 409);
    }

    // Bump the optimistic-lock revision so stale bot-side saves cannot
    // overwrite this reservation, and queue the bot's board re-render.
    await connection.query("UPDATE games SET reservations_rev = reservations_rev + 1 WHERE thread_id = ?", [threadId]);
    await connection.query(
      `INSERT INTO reservation_sync_queue (thread_id, user_id, slot_key, created_at)
       VALUES (?, ?, ?, ?)`,
      [threadId, userId, slot, nowSec],
    );
    return game;
  });
}

/** Until when the host keeps a player where the Host Tool placed them (epoch s; 0 = until a host changes it, -1 = not at all). */
function hostLockOf(gameData: GameDataDocument, userId: string): number {
  const locks = gameData.host_locks && typeof gameData.host_locks === "object" ? (gameData.host_locks as Record<string, unknown>) : {};
  return Number(locks[userId] ?? -1);
}

export async function DELETE(request: NextRequest) {
  const session = await getSession();
  if (!session) {
    return jsonError("Not authenticated — log in with Discord first", 401);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid JSON body", 400);
  }
  const payload = (body ?? {}) as Record<string, unknown>;
  const threadId = payload.thread_id;

  if (typeof threadId !== "string" || !THREAD_ID_RE.test(threadId)) {
    return jsonError("thread_id must be a valid Discord thread id", 400);
  }

  try {
    const { game, held } = await withGame(threadId, async (connection, game) => {
      // Mirror the bot's /unreserve guard: reservations are locked once the
      // game has started or ended.
      if (game.game_started || ["ended", "cancelled"].includes(game.status ?? "")) {
        throw new Refused("Reservations are locked — this game has started or ended", 409);
      }
      const gameData = parseGameData(game.game_data);
      const [heldRows] = await connection.query<SlotRow[]>(`${SLOTS_SQL} AND user_id = ?`, [threadId, session.discord_id]);
      const held = heldRows.map((row) => String(row.slot_key));
      // Casino games: a plain unreserve would hand out a free re-roll; only
      // Emergency Unreserve (api/casino/<game>/unreserve) or the host can.
      // A co-op never rolled anything, so they may simply leave (2026-11-15).
      if (isCasinoGame(gameData) && !(held.length > 0 && held.every(isCoopSlot))) {
        throw new Refused("This is a Casino game: if you can't play, use Emergency Unreserve under your nation.", 409);
      }
      // The Host Tool placed them: they can't undo it themselves for a while (bot _host_lock).
      const lockUntil = hostLockOf(gameData, session.discord_id);
      const nowSec = Math.floor(Date.now() / 1000);
      if (lockUntil === 0) throw new Refused("The host placed you on this nation: ask a host if you need to change it.", 409);
      if (lockUntil > nowSec) {
        throw new Refused(`The host just placed you on this nation: you can change it in ${lockUntil - nowSec}s.`, 409);
      }

      const [result] = await connection.query<ResultSetHeader>(
        "DELETE FROM game_reservations WHERE thread_id = ? AND user_id = ?",
        [threadId, session.discord_id],
      );
      if (result.affectedRows === 0) throw new Refused("You have no reservation in this game", 404);
      // Leaving a major: its first co-op takes over (drafts: the captains decide).
      if (!gameData.is_draft) await promoteCoops(connection, threadId, held, nowSec);

      // Bump the optimistic-lock revision and queue the unreserve so the bot's
      // reservation_sync_loop strips the user from the game document and
      // re-renders the Discord reservation board.
      await connection.query("UPDATE games SET reservations_rev = reservations_rev + 1 WHERE thread_id = ?", [threadId]);
      await connection.query(
        `INSERT INTO reservation_sync_queue (thread_id, user_id, slot_key, action, created_at)
         VALUES (?, ?, '', 'unreserve', ?)`,
        [threadId, session.discord_id, nowSec],
      );
      return { game, held };
    });
    liveHub().lobbyChanged(threadId);
    auditReservation(game, threadId, session, "unreserve", held.join(", "));
    return NextResponse.json({
      ok: true,
      unreserved: {
        thread_id: threadId,
        user_id: session.discord_id,
      },
    });
  } catch (error) {
    return failure(error, "DELETE");
  }
}
