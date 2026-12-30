import type { RowDataPacket } from "mysql2";
import { getPool } from "@/lib/db";
import { sharedCache } from "@/lib/ttlCache";

/**
 * Finding one game by its id without reading every game.
 *
 * A game is stored under its `thread_id`, and links use that id. Older games
 * were moved to another key when they ended; their first id is only inside
 * game_data, and looking there means opening every game. So the moved games
 * are kept as a small list: old id → the key the game is stored under now.
 */

interface IdRow extends RowDataPacket {
  thread_id: string;
  lobby: string | null;
  original: string | null;
}

/** The bot doesn't move games any more, so the list hardly ever changes. */
const moved = sharedCache<Map<string, string[]>>("moved-games", 10 * 60_000, 1);

async function loadMoved(): Promise<Map<string, string[]>> {
  const [rows] = await getPool().query<IdRow[]>(
    `SELECT thread_id, JSON_UNQUOTE(JSON_EXTRACT(game_data, '$.lobby_thread_id')) AS lobby,
            JSON_UNQUOTE(JSON_EXTRACT(game_data, '$.original_thread_id')) AS original
       FROM games`,
  );
  const keys = new Map<string, string[]>();
  for (const row of rows) {
    const key = String(row.thread_id);
    for (const old of new Set([row.lobby, row.original])) {
      if (!old || old === "null" || old === key) continue;
      keys.set(old, [...(keys.get(old) ?? []), key]);
    }
  }
  return keys;
}

/** `load` with the key the game is stored under: the id itself, or where an older game was moved to. */
export async function findGame<T>(id: string, load: (key: string) => Promise<T | null>): Promise<T | null> {
  const direct = await load(id);
  if (direct) return direct;
  for (const key of (await moved.get("all", loadMoved)).get(id) ?? []) {
    const game = await load(key);
    if (game) return game;
  }
  return null;
}
