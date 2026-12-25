import { ChevronRight } from "lucide-react";
import { scenarioIdOf, scenarioOf } from "@/data/scenarioData";
import { formatOwnTime } from "@/lib/sessionTime";
import type { GameLobby } from "@/lib/types";

function aboutGame(game: GameLobby): string {
  const map = scenarioIdOf(game);
  const when = game.game_started ? "in progress" : formatOwnTime(game.start_timestamp) || "start time to be announced";
  return `${map ? scenarioOf(map).label : (game.mode ?? "Its own map")}, ${when}`;
}

/** The Player Panel's "Scheduled games" (Discord) on a server with several games
 * announced, or none: which one to open. Plain links, so that the map loads anew. */
export default function GamePicker({ games, guild }: { games: GameLobby[]; guild: string }) {
  return (
    <div className="absolute inset-0 z-[4000] flex items-center justify-center bg-ink-950/90 p-4 backdrop-blur-sm">
      <div role="dialog" aria-modal="true" aria-labelledby="game-picker" className="gm-plate flex max-h-full w-full max-w-lg flex-col bg-ink-950 p-5 [--cut:14px] sm:p-6">
        <h1 id="game-picker" className="gm-title text-[28px]">
          {games.length > 0 ? "Scheduled games" : "No games announced yet"}
        </h1>
        <p className="mt-2 text-sm text-ink-300">
          {games.length > 0
            ? "Pick a game to see its map and reserve your nation. Times are in your own time zone."
            : "New games are posted in your server's announcement channel. Until then you can plan ahead: look at every map and its focus trees."}
        </p>
        {games.length > 0 && (
          <ul className="mt-4 min-h-0 space-y-2 overflow-y-auto">
            {games.map((game) => (
              <li key={game.thread_id}>
                <a
                  href={`/map?game=${game.thread_id}`}
                  className="gm-cut group flex min-h-14 items-center gap-3 bg-ink-900 px-4 py-2.5 hover:bg-ink-800 focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-ink-100"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-semibold text-ink-100">{game.thread_name?.trim() || "Announced game"}</span>
                    <span className="mt-0.5 block text-[13px] text-ink-400">{aboutGame(game)}</span>
                  </span>
                  <ChevronRight aria-hidden className="h-5 w-5 shrink-0 text-brand-400" strokeWidth={2.5} />
                </a>
              </li>
            ))}
          </ul>
        )}
        <a href={`/explore?guild=${guild}`} className={`gm-btn mt-5 h-11 px-6 ${games.length > 0 ? "gm-btn-secondary" : "gm-btn-primary"}`}>
          Explore maps
        </a>
      </div>
    </div>
  );
}
