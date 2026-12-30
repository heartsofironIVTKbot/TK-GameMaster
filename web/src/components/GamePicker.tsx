import { ChevronRight, LoaderCircle, RefreshCw } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { scenarioIdOf, scenarioOf } from "@/data/scenarioData";
import type { GameChoice } from "@/lib/openGame";
import { formatOwnTime } from "@/lib/sessionTime";
import type { GameLobby } from "@/lib/types";

function aboutGame(game: GameLobby): string {
  const map = scenarioIdOf(game);
  const when = game.game_started ? "in progress" : formatOwnTime(game.start_timestamp) || "start time to be announced";
  return `${map ? scenarioOf(map).label : (game.mode ?? "Its own map")}, ${when}`;
}

function Window({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <div className="absolute inset-0 z-[4000] flex items-center justify-center bg-ink-950/90 p-4 backdrop-blur-sm">
      <div role="dialog" aria-modal="true" aria-labelledby="game-picker" className="gm-plate flex max-h-full w-full max-w-lg flex-col bg-ink-950 p-5 [--cut:14px] sm:p-6">
        <h1 id="game-picker" className="gm-title text-[28px]">
          {title}
        </h1>
        <p className="mt-2 text-sm text-ink-300">{text}</p>
        {children}
      </div>
    </div>
  );
}

const exploreHref = (guild: string | null) => (guild ? `/explore?guild=${encodeURIComponent(guild)}` : "/explore");

const PICK = "Pick a game to see its map and reserve your nation. Times are in your own time zone.";
const NONE = "New games are posted in your server's announcement channel. Until then you can plan ahead: look at every map and its focus trees.";

/** The map without a game to open for certain (lib/openGame.ts): several are
 * announced, none is, or the link's game is over. Plain links, so that the map loads anew. */
export default function GamePicker({ choose, games, guild }: { choose: GameChoice; games: GameLobby[]; guild: string | null }) {
  const title = choose === "over" ? "This game isn't open any more" : games.length > 0 ? "Scheduled games" : "No games announced yet";
  const text = `${choose === "over" ? "It has ended, was cancelled, or its time has passed. " : ""}${games.length > 0 ? PICK : NONE}`;
  return (
    <Window title={title} text={text}>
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
      <a href={exploreHref(guild)} className={`gm-btn mt-5 h-11 px-6 ${games.length > 0 ? "gm-btn-secondary" : "gm-btn-primary"}`}>
        Explore maps
      </a>
    </Window>
  );
}

/** Longer than this, and the loading screen says it goes on by itself. */
const SLOW_MS = 8_000;
/** Longer than this, and it offers a fresh try. */
const STUCK_MS = 30_000;

/**
 * The loading screen: over the whole page until the game, its map and who has
 * which nation are all here. Before that every nation would look locked, or
 * free although it's taken.
 */
export function GameOpening({ name, justPosted }: { name: string | null; justPosted: boolean }) {
  const [waited, setWaited] = useState<"short" | "slow" | "stuck">("short");
  useEffect(() => {
    const timers = [window.setTimeout(() => setWaited("slow"), SLOW_MS), window.setTimeout(() => setWaited("stuck"), STUCK_MS)];
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, []);
  const note = justPosted
    ? "It was announced only a moment ago. It opens by itself in a few seconds, no need to reload."
    : waited === "short"
      ? null
      : "This is taking longer than usual. It opens by itself as soon as it's ready, no need to reload.";
  // Tours wait: they would open on top of it.
  return (
    <div data-tutorial-wait className="absolute inset-0 z-[4000] flex items-center justify-center bg-ink-950 p-4">
      <div role="status" className="flex max-w-md flex-col items-center text-center">
        <LoaderCircle aria-hidden className="h-9 w-9 animate-spin text-brand-400 motion-reduce:animate-none" />
        <p className="gm-title mt-4 text-[26px]">Opening the game…</p>
        {name && <p className="mt-1 text-[15px] text-ink-200">{name}</p>}
        {note && <p className="mt-3 text-sm text-ink-300">{note}</p>}
        {waited === "stuck" && (
          <button type="button" onClick={() => window.location.reload()} className="gm-btn gm-btn-secondary mt-5 h-11 px-6">
            <RefreshCw aria-hidden /> Try again
          </button>
        )}
      </div>
    </div>
  );
}

/** The list of games or the map's drawing can't be loaded. */
export function OpeningFailed({ what, guild, onRetry }: { what: "games" | "map"; guild: string | null; onRetry: () => void }) {
  return (
    <Window
      title={what === "map" ? "Couldn't load the map" : "Couldn't load the games"}
      text={`${what === "map" ? "The map" : "The list of games"} didn't arrive. Check your connection and try again. If you use a VPN, try it without.`}
    >
      <button type="button" onClick={onRetry} className="gm-btn gm-btn-primary mt-5 h-11 px-6">
        <RefreshCw aria-hidden /> Try again
      </button>
      <a href={exploreHref(guild)} className="gm-btn gm-btn-secondary mt-2 h-11 px-6">
        Explore maps
      </a>
    </Window>
  );
}
