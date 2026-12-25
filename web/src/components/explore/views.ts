// What /explore can show: the site's maps and the announced games, and how
// the address names them.
import { SCENARIO_OPTIONS, scenarioIdOf, type ScenarioId } from "@/data/scenarioData";
import type { GameLobby } from "@/lib/types";

export type View = { kind: "map"; id: ScenarioId } | { kind: "game"; thread: string };

export const sameView = (a: View, b: View) =>
  a.kind === "map" ? b.kind === "map" && a.id === b.id : b.kind === "game" && a.thread === b.thread;

export const gameName = (game: GameLobby) => game.thread_name?.trim() || "Announced game";

/** Sealed until its host starts it (House of Secrets), or on a map this site doesn't have. */
export const isClosed = (game: GameLobby) => Boolean(game.sealed_map) || scenarioIdOf(game) === null;

/** Everything the arrows go through: the games first, then the maps. */
export const viewsOf = (games: GameLobby[]): View[] => [
  ...games.filter((game) => !isClosed(game)).map((game): View => ({ kind: "game", thread: game.thread_id })),
  ...SCENARIO_OPTIONS.map(({ id }): View => ({ kind: "map", id })),
];

/** The one before (-1) or after (1), round and round. */
export function stepFrom(views: View[], current: View, by: 1 | -1): View {
  const at = views.findIndex((view) => sameView(view, current));
  return views[(at + by + views.length) % views.length] ?? current;
}

/** What an address asks for; null: nothing in particular. */
export function readAddress(search: string): { view: View | null; nation: string | null; guild: string | null } {
  const query = new URLSearchParams(search);
  const [thread, map, guild] = [query.get("game"), query.get("map"), query.get("guild")];
  const known = SCENARIO_OPTIONS.find(({ id }) => id === map);
  return {
    view: thread && /^\d{10,25}$/.test(thread) ? { kind: "game", thread } : known ? { kind: "map", id: known.id } : null,
    nation: query.get("nation"),
    // The server whose games to list (its Player Panel in Discord).
    guild: guild && /^\d{15,25}$/.test(guild) ? guild : null,
  };
}

export function addressOf(view: View, nation: string | null, guild: string | null): string {
  const query = new URLSearchParams(view.kind === "game" ? { game: view.thread } : { map: view.id });
  if (nation) query.set("nation", nation);
  if (guild) query.set("guild", guild);
  return `/explore?${query}`;
}
