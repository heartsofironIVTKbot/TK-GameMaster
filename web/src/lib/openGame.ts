import type { GameLobby } from "./types";

/**
 * Which game /map opens. Only one that is certain: the one in the link, or the
 * only one there is. Otherwise the viewer picks (components/GamePicker.tsx).
 * Without a game the map looks like one where every nation is locked, so it is
 * never shown bare.
 */

/** Why the viewer picks: several games are open, none is, or the link's game isn't open any more. */
export type GameChoice = "several" | "none" | "over";

type Listed = Pick<GameLobby, "thread_id" | "start_timestamp" | "game_started">;

export function gameToOpen<Game extends Listed>(games: Game[], linked: string | null): { game: Game } | { choose: GameChoice } {
  if (linked) {
    const game = games.find((entry) => entry.thread_id === linked);
    return game ? { game } : { choose: "over" };
  }
  if (games.length === 1) return { game: games[0] };
  return { choose: games.length === 0 ? "none" : "several" };
}

/** How long after its announcement a game that isn't saved yet is waited for. */
const JUST_POSTED_MS = 3 * 60_000;

/**
 * The link's game isn't known at all yet: was it announced only a moment ago?
 * Its id is its announcement's, and a Discord id says when it was made. The
 * viewer's clock can be off, hence both ways.
 */
export function justPosted(threadId: string, nowMs: number): boolean {
  if (!/^\d{17,20}$/.test(threadId)) return false;
  const postedMs = Number(BigInt(threadId) >> BigInt(22)) + 1_420_070_400_000;
  return Math.abs(nowMs - postedMs) < JUST_POSTED_MS;
}

/** Running games first, then the next ones by their start, then those without a time or whose time has passed. */
export function inOrder<Game extends Listed>(games: Game[], nowSec: number): Game[] {
  const rank = (game: Game) => {
    if (game.game_started) return 0;
    const start = Number(game.start_timestamp ?? 0);
    if (start <= 0) return 2;
    return start >= nowSec ? 1 : 3;
  };
  return [...games].sort((a, b) => rank(a) - rank(b) || Number(a.start_timestamp ?? 0) - Number(b.start_timestamp ?? 0));
}
