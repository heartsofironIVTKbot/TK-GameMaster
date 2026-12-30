import type { RowDataPacket } from "mysql2";
import { getPool } from "@/lib/db";

/**
 * What the site worked out from a game's data, kept until that game changes.
 *
 * A game holds a lot, and opening hundreds of them to sort a list takes the
 * database seconds. Its row says when it last changed (`updated_at`, and
 * `reservations_rev` for its players), and reading that opens nothing. So
 * only new and changed games are opened, and each one again after an hour.
 */

const KEEP_MS = 60 * 60_000;

export interface GameMark {
  id: string;
  /** Changes whenever the game does. Null: it changed just now and may again within the same second. */
  mark: string | null;
}

export class KeptByMark<T> {
  private readonly kept = new Map<string, { mark: string; value: T; until: number }>();

  constructor(private readonly maxEntries = 2000) {}

  /** The value of each game; `load` is asked for the ones that aren't known (any more). */
  async of(games: GameMark[], load: (ids: string[]) => Promise<Map<string, T>>): Promise<Map<string, T>> {
    const values = new Map<string, T>();
    const unknown: GameMark[] = [];
    for (const game of games) {
      const known = this.kept.get(game.id);
      if (known && known.mark === game.mark && known.until > Date.now()) values.set(game.id, known.value);
      else unknown.push(game);
    }
    if (unknown.length === 0) return values;
    const loaded = await load(unknown.map((game) => game.id));
    for (const { id, mark } of unknown) {
      const value = loaded.get(id);
      this.kept.delete(id);
      if (value === undefined) continue; // gone in the meantime
      values.set(id, value);
      if (mark !== null) this.kept.set(id, { mark, value, until: Date.now() + KEEP_MS });
    }
    for (const oldest of this.kept.keys()) {
      if (this.kept.size <= this.maxEntries) break;
      this.kept.delete(oldest);
    }
    return values;
  }

  clear(): void {
    this.kept.clear();
  }
}

export interface GameTimes extends GameMark {
  /** Not ended or cancelled (announced, starting or running). */
  open: boolean;
  /** When it ended or was cancelled (0 = it hasn't). */
  finished_at: number;
  /** Its latest real event: finished, started, or its start time. */
  active_at: number;
}

interface LightRow extends RowDataPacket {
  thread_id: string;
  is_open: number;
  start_timestamp: number | string | null;
  mark: string;
  settled: number;
}

interface TimesRow extends RowDataPacket {
  thread_id: string;
  finished: string | null;
  started: string | null;
}

const seconds = (value: unknown) => (Number.isFinite(Number(value)) ? Math.max(0, Math.trunc(Number(value))) : 0);
/** The latest of some times in a game's data ("[1798…, null]"). */
const latest = (json: string | null) => Math.max(0, ...(json ? (JSON.parse(json) as unknown[]) : []).map(seconds));

export const keptTimes = new KeptByMark<{ finished: number; started: number }>();

/**
 * The games that match, most recently active first, open ones before the rest.
 * By the games' own times, not `updated_at`: a save marks a game changed even
 * when nothing happened in it (2026-11-13).
 */
export async function gamesByActivity(where: string, params: unknown[]): Promise<GameTimes[]> {
  const pool = getPool();
  const [rows] = await pool.query<LightRow[]>(
    `SELECT thread_id, (status IS NULL OR status NOT IN ('ended', 'cancelled')) AS is_open, start_timestamp,
            CONCAT(reservations_rev, ':', UNIX_TIMESTAMP(updated_at)) AS mark,
            updated_at < NOW() - INTERVAL 10 SECOND AS settled
       FROM games WHERE ${where}`,
    params,
  );
  const light = rows.map((row) => ({ row, id: String(row.thread_id), mark: Number(row.settled) ? String(row.mark) : null }));
  const times = await keptTimes.of(light, async (ids) => {
    // Several paths give a list, so the one for the start is asked twice.
    const [found] = await pool.query<TimesRow[]>(
      `SELECT thread_id,
              CAST(JSON_EXTRACT(game_data, '$.game_end_completed_at', '$.ended_at', '$.cancelled_at') AS CHAR) AS finished,
              CAST(JSON_EXTRACT(game_data, '$.game_started_at', '$.game_started_at') AS CHAR) AS started
         FROM games WHERE thread_id IN (?)`,
      [ids],
    );
    return new Map(found.map((row) => [String(row.thread_id), { finished: latest(row.finished), started: latest(row.started) }]));
  });
  return light
    .flatMap(({ row, id, mark }): GameTimes[] => {
      const known = times.get(id);
      if (!known) return [];
      const active_at = Math.max(known.finished, known.started, seconds(row.start_timestamp));
      return [{ id, mark, open: Boolean(Number(row.is_open)), finished_at: known.finished, active_at }];
    })
    .sort((a, b) => Number(b.open) - Number(a.open) || b.active_at - a.active_at);
}
