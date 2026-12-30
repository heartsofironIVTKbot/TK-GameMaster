"use client";

import type { LobbyGameLock, LobbyReservation } from "@/lib/types";

/** Asking the server for a game's lobby (GET /api/reserve), and reading what it says. */

export type LobbyReply =
  | { unchanged: true; version: string }
  | {
      unchanged: false;
      version: string | null;
      reservations: LobbyReservation[];
      lock: LobbyGameLock | null;
    };

/** A lobby payload (GET /api/reserve, or pushed by /api/live) → map state. */
export function parseLobby(raw: unknown): LobbyReply | null {
  if (typeof raw !== "object" || raw === null) return null;
  const result = raw as {
    unchanged?: boolean;
    version?: string;
    reservations?: LobbyReservation[];
    game?: {
      lockdown?: boolean;
      locked_regions?: string[];
      vip_open_regions?: string[];
      nation_layout?: LobbyGameLock["nation_layout"];
      nation_colors?: LobbyGameLock["nation_colors"];
      water?: string | null;
      note?: string | null;
      layout_disabled_nations?: string[];
      draft?: LobbyGameLock["draft"];
      ironlegion?: LobbyGameLock["ironlegion"];
      casino?: boolean;
      co_hosts?: string[];
      casino_rooms?: string[];
      casino_nation_roll?: boolean;
      casino_secrets?: boolean;
      sealed_players?: LobbyReservation[];
    } | null;
  };
  if (result.unchanged && result.version) return { unchanged: true, version: result.version };
  const game = result.game ?? null;
  return {
    unchanged: false,
    version: result.version ?? null,
    reservations: Array.isArray(result.reservations) ? result.reservations : [],
    lock: game
      ? {
          lockdown: Boolean(game.lockdown),
          locked_regions: Array.isArray(game.locked_regions)
            ? game.locked_regions
            : [],
          vip_open_regions: Array.isArray(game.vip_open_regions) ? game.vip_open_regions : [],
          nation_layout: Array.isArray(game.nation_layout) ? game.nation_layout : null,
          nation_colors: game.nation_colors ?? null,
          water: game.water ?? null,
          note: game.note ?? null,
          hidden_nations: Array.isArray(game.layout_disabled_nations)
            ? game.layout_disabled_nations
            : [],
          draft: game.draft ?? null,
          ironlegion: game.ironlegion ?? null,
          casino: Boolean(game.casino),
          co_hosts: Array.isArray(game.co_hosts) ? game.co_hosts.map(String) : [],
          casino_rooms: Array.isArray(game.casino_rooms) ? game.casino_rooms.map(String) : [],
          casino_nation_roll: game.casino_nation_roll !== false,
          casino_secrets: Boolean(game.casino_secrets),
          sealed_players: Array.isArray(game.sealed_players) ? game.sealed_players : null,
        }
      : null,
  };
}

/** A lobby request that hangs this long counts as lost. */
const LOBBY_TIMEOUT_MS = 15_000;

/**
 * Fetch a lobby's reservations + host lock state; null on any failure.
 * `known` is the version from the previous response: while the lobby is
 * unchanged the server answers `{ unchanged: true }` without rebuilding it.
 */
async function askLobby(threadId: string, known: string | null): Promise<LobbyReply | null> {
  try {
    const params = new URLSearchParams({ thread_id: threadId });
    if (known) params.set("known", known);
    const response = await fetch(`/api/reserve?${params}`, { cache: "no-store", signal: AbortSignal.timeout(LOBBY_TIMEOUT_MS) });
    if (!response.ok) return null;
    return parseLobby(await response.json());
  } catch {
    return null;
  }
}

/** An early answer older than this is out of date. */
const EARLY_MS = 10_000;
let early: { threadId: string; asked: number; answer: Promise<LobbyReply | null> } | null = null;

/** The page knows the game from its link: ask now, not after the games list and the map's code. */
export function askLobbyEarly(threadId: string): void {
  early = { threadId, asked: Date.now(), answer: askLobby(threadId, null) };
}

/** The lobby: the early answer if there is a good one (only once), else a new one. */
export async function fetchLobby(threadId: string, known: string | null): Promise<LobbyReply | null> {
  const ahead = early;
  early = null;
  if (ahead && !known && ahead.threadId === threadId && Date.now() - ahead.asked < EARLY_MS) {
    const answer = await ahead.answer;
    // Without a game it was asked before the game was saved.
    if (answer && !answer.unchanged && answer.lock) return answer;
  }
  return askLobby(threadId, known);
}
