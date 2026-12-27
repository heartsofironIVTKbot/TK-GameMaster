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
