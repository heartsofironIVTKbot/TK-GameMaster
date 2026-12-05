import type { RowDataPacket } from "mysql2";
import type { AuditEvent } from "@/lib/auditTypes";
import { getPool } from "@/lib/db";
import { moderationOptions } from "@/lib/playerIndex";
import { CASINO_SWITCHES_SQL, sealedNow } from "@/lib/sealedMap";
import { sharedCache } from "@/lib/ttlCache";

/**
 * House of Secrets (docs/house-of-secrets.md) in the audit log. The bot, the
 * Casino and this website write each roll, re-roll, host action and
 * unreserve with its nation, and Host Management can read the log, so until
 * a sealed game starts its entries are shown with every nation name taken
 * out and their details hidden (Niko, 2026-12-05). The rows themselves stay
 * as written (the log is append-only); once the game starts they read in
 * full again. Text search skips sealed games' entries, or a search for a
 * nation would say who has it.
 */

export const SEALED_NATION_TEXT = "a sealed nation";
const HIDDEN_DETAILS = { hidden: "House of Secrets: hidden until the host starts the game" };

/** Sealed game id → the nation names to take out of its entries. */
export type SealedGames = Map<string, string[]>;

interface GameRow extends RowDataPacket {
  thread_id: string;
  mode: string | null;
  status: string | null;
  game_started: number | boolean | null;
  casino: string | null;
}

interface SlotRow extends RowDataPacket {
  thread_id: string;
  slot_key: string;
}

const cache = sharedCache<SealedGames>("audit-sealed-games", 15_000, 200);

/** The server's sealed games right now (for 15 seconds). */
export function sealedGamesOf(guildId: string): Promise<SealedGames> {
  return cache.get(guildId, () => loadSealedGames(guildId));
}

async function loadSealedGames(guildId: string): Promise<SealedGames> {
  const pool = getPool();
  const [rows] = await pool.query<GameRow[]>(
    `SELECT thread_id, mode, status, game_started, ${CASINO_SWITCHES_SQL} AS casino
       FROM games
      WHERE guild_id = ? AND COALESCE(game_started, 0) = 0 AND (status IS NULL OR status NOT IN ('ended', 'cancelled'))`,
    [guildId],
  );
  const sealed = rows.filter((row) => sealedNow(row));
  const games: SealedGames = new Map();
  if (sealed.length === 0) return games;

  // Every nation name the server's modes know (a re-roll's or an unreserve's
  // old nation is no longer reserved), plus what the games hold now.
  const options = await moderationOptions(guildId).catch(() => null);
  const known = new Set<string>();
  for (const list of [...Object.values(options?.mode_nations ?? {}), ...Object.values(options?.nations ?? {})]) {
    for (const name of [...(list?.majors ?? []), ...(list?.minors ?? [])]) if (name) known.add(String(name));
  }
  const ids = sealed.map((row) => String(row.thread_id));
  const [slots] = await pool.query<SlotRow[]>("SELECT thread_id, slot_key FROM game_reservations WHERE thread_id IN (?)", [ids]);
  for (const id of ids) {
    const names = new Set(known);
    for (const slot of slots) {
      if (String(slot.thread_id) !== id) continue;
      const key = String(slot.slot_key);
      if (key.startsWith("_FILL_")) continue;
      names.add(key.split("_coop", 1)[0]);
    }
    // Longest first, so "Soviet Union" goes before "Union" and the like.
    games.set(id, [...names].filter((name) => name.trim().length > 1).sort((a, b) => b.length - a.length));
  }
  return games;
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** One summary with the nation names taken out. */
export function sealSummary(summary: string, names: string[]): string {
  let out = summary;
  for (const name of names) {
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escape(name)}(?![\\p{L}\\p{N}])`, "giu"), SEALED_NATION_TEXT);
  }
  return out;
}

/** A page of events as the log may show them while their games are sealed. */
export function sealAuditEvents(events: AuditEvent[], sealed: SealedGames): AuditEvent[] {
  if (sealed.size === 0) return events;
  return events.map((event) => {
    const names = event.game_id ? sealed.get(event.game_id) : undefined;
    if (!names) return event;
    return { ...event, summary: sealSummary(event.summary, names), details: event.details ? HIDDEN_DETAILS : null };
  });
}
