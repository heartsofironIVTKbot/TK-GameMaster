"use client";

import Link from "next/link";
import { ChevronDown, ChevronLeft, ChevronRight, Compass } from "lucide-react";
import { useEffect, useRef } from "react";
import { BrandMark, MenuButton, ViewerAvatar } from "@/components/site/SiteMenu";
import { useViewer } from "@/components/site/viewer";
import { SCENARIO_OPTIONS, scenarioIdOf, scenarioOf, type ScenarioId } from "@/data/scenarioData";
import { mapHasTrees } from "@/lib/focusTrees/source";
import { formatSessionTime } from "@/lib/sessionTime";
import type { GameLobby } from "@/lib/types";
import type { AnnouncedGames } from "./ExploreMaps";
import { gameName, isClosed, sameView, stepFrom, type View } from "./views";

interface ExploreBarProps {
  view: View;
  /** The game being looked at; null on a plain map. */
  game: GameLobby | null;
  announced: AnnouncedGames;
  /** What the arrows go through. */
  views: View[];
  picking: boolean;
  onPicking: (picking: boolean) => void;
  onShow: (view: View) => void;
}

const mapOf = (game: GameLobby) => scenarioOf(scenarioIdOf(game) ?? "vanilla_1936").label;
const treesOf = (map: ScenarioId) => (mapHasTrees(map) ? "With focus trees" : "No focus trees yet");
const whenOf = (game: GameLobby) => (game.game_started ? "In progress" : formatSessionTime(game.start_timestamp) || "Start time to be announced");

/** The page's top bar: which map this is, the arrows to the next one, and the
 * list of everything there is. Phones get it on a strip of its own. */
export default function ExploreBar({ view, game, announced, views, picking, onPicking, onShow }: ExploreBarProps) {
  const viewer = useViewer();
  const root = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!picking) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onPicking(false);
    };
    const onDown = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) onPicking(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [picking, onPicking]);

  const name = view.kind === "map" ? scenarioOf(view.id).label : game ? gameName(game) : "Loading…";
  const hint = game ? `${mapOf(game)}, ${whenOf(game)[0].toLowerCase()}${whenOf(game).slice(1)}` : view.kind === "map" ? treesOf(view.id) : "Loading…";

  return (
    <header ref={root} className="absolute inset-x-0 top-0 z-[1100] border-b border-ink-800 bg-ink-950">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] grid-rows-[56px_40px] items-center gap-x-2 px-2 sm:grid-cols-[1fr_minmax(0,auto)_1fr] sm:grid-rows-[56px] sm:px-3">
        <div className="flex min-w-0 items-center gap-1.5">
          <Link href="/" aria-label="GameMaster: home" className="mr-0.5">
            <BrandMark size={30} />
          </Link>
          <MenuButton current="explore" className="hidden sm:inline-flex" />
          <span className="gm-title flex min-w-0 items-center gap-2 truncate pl-1 text-[22px] sm:hidden">
            <Compass aria-hidden className="h-5 w-5 shrink-0 text-brand-400" strokeWidth={1.75} />
            Explore maps
          </span>
        </div>
        {/* On phones the second row of this grid, across all of it. */}
        <div className="order-3 col-span-2 -mx-2 flex h-10 items-center border-t border-ink-800 px-1 sm:order-none sm:col-span-1 sm:mx-0 sm:h-auto sm:border-0 sm:px-0">
          <button type="button" className="gm-btn gm-btn-quiet h-9 w-10 shrink-0 p-0" aria-label="Previous map" title="Previous map" onClick={() => onShow(stepFrom(views, view, -1))}>
            <ChevronLeft aria-hidden />
          </button>
          <button
            type="button"
            className="gm-cut flex min-w-0 flex-1 flex-col items-center px-3 py-1 transition-colors hover:bg-ink-900 sm:w-[clamp(220px,34vw,460px)] sm:flex-none"
            aria-expanded={picking}
            aria-controls="explore-choice"
            onClick={() => onPicking(!picking)}
          >
            <span className="flex max-w-full items-center gap-1.5">
              <span className="gm-title truncate text-lg sm:text-[22px]" aria-live="polite">
                {name}
              </span>
              <ChevronDown aria-hidden className={`h-4 w-4 shrink-0 text-brand-400 transition-transform ${picking ? "rotate-180" : ""}`} />
            </span>
            <span className="mt-1 hidden max-w-full truncate text-xs text-ink-400 sm:block">{hint}</span>
          </button>
          <button type="button" className="gm-btn gm-btn-quiet h-9 w-10 shrink-0 p-0" aria-label="Next map" title="Next map" onClick={() => onShow(stepFrom(views, view, 1))}>
            <ChevronRight aria-hidden />
          </button>
        </div>
        <div className="flex min-w-0 items-center gap-2 justify-self-end">
          {viewer?.loggedIn && (
            <Link href="/profile" title={viewer.name ? `${viewer.name}: my profile` : "My profile"} className="hidden sm:block">
              <ViewerAvatar viewer={viewer} />
            </Link>
          )}
          {viewer && !viewer.loggedIn && (
            <a href="/api/auth/login?next=/explore" className="gm-btn hidden h-8 bg-[#5865F2] px-3 text-xs text-white hover:bg-[#4752c4] sm:inline-flex">
              Log in
            </a>
          )}
          <MenuButton current="explore" label={false} className="sm:hidden" />
        </div>
      </div>

      {picking && (
        <div
          id="explore-choice"
          className="gm-plate absolute inset-x-2 top-[calc(100%+8px)] mx-auto max-h-[calc(100dvh-120px)] max-w-[620px] overflow-y-auto bg-ink-950 p-4 [--cut:14px]"
        >
          <h2 className="text-sm font-semibold text-ink-300">Announced games</h2>
          <div className="mt-2 flex flex-col gap-1">
            <Announced announced={announced} view={view} onShow={onShow} />
          </div>
          <h2 className="mt-4 text-sm font-semibold text-ink-300">Maps</h2>
          <div className="mt-2 grid gap-1 sm:grid-cols-2">
            {SCENARIO_OPTIONS.map(({ id, label }) => (
              <Choice key={id} view={{ kind: "map", id }} current={view} name={label} hint={treesOf(id)} onShow={onShow} />
            ))}
          </div>
        </div>
      )}
    </header>
  );
}

function Announced({ announced, view, onShow }: { announced: AnnouncedGames; view: View; onShow: (view: View) => void }) {
  if (announced.status === "loading") return <p className="text-sm text-ink-400">Loading…</p>;
  if (announced.status === "refused") {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <p className="min-w-0 flex-1 text-sm text-ink-400">{announced.reason === "login" ? "Log in to see your server's games here." : announced.message}</p>
        {announced.reason === "login" && (
          <a href="/api/auth/login?next=/explore" className="gm-btn h-8 bg-[#5865F2] px-3 text-xs text-white hover:bg-[#4752c4]">
            Log in
          </a>
        )}
      </div>
    );
  }
  if (announced.games.length === 0) return <p className="text-sm text-ink-400">No games are announced right now.</p>;
  return announced.games.map((game) => (
    <Choice
      key={game.thread_id}
      view={{ kind: "game", thread: game.thread_id }}
      current={view}
      name={gameName(game)}
      hint={game.sealed_map ? "Sealed until the host starts it" : `${mapOf(game)}, ${whenOf(game)[0].toLowerCase()}${whenOf(game).slice(1)}`}
      closed={isClosed(game)}
      onShow={onShow}
    />
  ));
}

function Choice({ view, current, name, hint, closed = false, onShow }: { view: View; current: View; name: string; hint: string; closed?: boolean; onShow: (view: View) => void }) {
  const chosen = sameView(view, current);
  return (
    <button
      type="button"
      disabled={closed}
      aria-current={chosen || undefined}
      onClick={() => onShow(view)}
      className={`gm-cut flex min-h-11 min-w-0 flex-col justify-center px-3 py-1.5 text-left transition-colors [--cut:8px] disabled:opacity-50 ${
        chosen ? "bg-brand-400/15 text-brand-300" : "bg-ink-900 text-ink-100 enabled:hover:bg-ink-800"
      }`}
    >
      <span className="max-w-full truncate text-sm font-semibold">{name}</span>
      <span className="max-w-full truncate text-xs text-ink-400">{hint}</span>
    </button>
  );
}
