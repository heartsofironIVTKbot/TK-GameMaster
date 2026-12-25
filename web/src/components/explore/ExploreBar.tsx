"use client";

import Link from "next/link";
import { ChevronDown, ChevronLeft, ChevronRight, Compass, Map as MapIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { BrandMark, MenuButton, ViewerAvatar } from "@/components/site/SiteMenu";
import { useViewer } from "@/components/site/viewer";
import { SCENARIO_OPTIONS, scenarioIdOf, scenarioOf, type ScenarioId } from "@/data/scenarioData";
import { mapHasTrees } from "@/lib/focusTrees/source";
import { formatSessionTime } from "@/lib/sessionTime";
import type { GameLobby } from "@/lib/types";
import type { AnnouncedGames } from "./ExploreMaps";
import { gameName, isClosed, sameView, stepFrom, type View } from "./views";

interface ExploreBarProps {
  loginHref: string;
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

const aboutGame = (game: GameLobby) => `${mapOf(game)}, ${whenOf(game)[0].toLowerCase()}${whenOf(game).slice(1)}`;
function nameOf(view: View, announced: AnnouncedGames): string {
  if (view.kind === "map") return scenarioOf(view.id).label;
  const game = announced.status === "ready" ? announced.games.find(({ thread_id }) => thread_id === view.thread) : null;
  return game ? gameName(game) : "Loading…";
}

/** The page's top bar: one big green button with the map's name, which opens
 * the list of everything there is, between arrows to the previous and next. */
export default function ExploreBar({ loginHref, view, game, announced, views, picking, onPicking, onShow }: ExploreBarProps) {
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

  const [seen, setSeen] = useState(false);
  const show = (next: View) => {
    setSeen(true);
    onShow(next);
  };
  const [before, after] = [stepFrom(views, view, -1), stepFrom(views, view, 1)];
  const hint = game ? aboutGame(game) : view.kind === "map" ? treesOf(view.id) : "Loading…";
  const arrow = "gm-btn gm-btn-secondary h-full w-10 shrink-0 gap-2 bg-ink-950 px-0 text-[13px] text-ink-300 hover:text-ink-100 sm:w-14 xl:w-[184px] xl:px-3";

  return (
    <header
      ref={root}
      className="absolute inset-x-0 top-0 z-[1100] border-b border-brand-400/40 bg-ink-950 bg-[radial-gradient(44rem_9rem_at_50%_60%,color-mix(in_oklab,var(--color-brand-400)_20%,transparent),transparent)]"
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto] grid-rows-[56px_72px] items-center gap-x-2 px-2 sm:grid-cols-[1fr_auto_1fr] sm:grid-rows-[96px] sm:gap-x-4 sm:px-3">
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
        {/* The page's one big control. On phones the second row of this grid. */}
        <div className="order-3 col-span-2 flex h-[60px] min-w-0 items-stretch gap-1.5 self-start sm:gap-2 sm:order-none sm:col-span-1 sm:h-[68px] sm:self-center">
          <button type="button" className={`${arrow} xl:justify-start`} aria-label={`Previous: ${nameOf(before, announced)}`} title={nameOf(before, announced)} onClick={() => show(before)}>
            <ChevronLeft aria-hidden className="h-7 w-7 text-brand-400" strokeWidth={2.5} />
            <span className="hidden min-w-0 truncate py-1 xl:inline">{nameOf(before, announced)}</span>
          </button>
          <div className="gm-reserve min-w-0 flex-1 [--cut:12px] sm:w-[clamp(270px,42vw,560px)] sm:flex-none">
            {/* Until it was used once: everything else on the page starts here. */}
            {!seen && (
              <>
                <span aria-hidden className="gm-reserve-halo" />
                <span aria-hidden className="gm-reserve-halo" />
              </>
            )}
            <button
              type="button"
              className={`gm-btn gm-btn-primary h-full w-full justify-start gap-3 px-3 text-left sm:px-4 ${seen ? "animate-none!" : ""}`}
              aria-expanded={picking}
              aria-controls="explore-choice"
              onClick={() => onPicking(!picking)}
            >
              <MapIcon aria-hidden className="hidden h-8 w-8 lg:block" strokeWidth={1.75} />
              <span className="min-w-0 flex-1">
                <span className={`gm-title py-px text-brand-950 ${game ? "line-clamp-2 whitespace-normal text-[17px] leading-none lg:text-[21px] min-[1400px]:text-[25px]" : "block truncate text-[21px] sm:text-[25px] lg:text-[28px] xl:text-[32px]"}`} aria-live="polite">
                  {nameOf(view, announced)}
                </span>
                <span className="mt-0.5 block truncate text-xs leading-tight">{hint}</span>
              </span>
              <span className="gm-cut flex h-9 shrink-0 items-center gap-1.5 bg-brand-950 px-2.5 text-[13px] text-brand-300 [--cut:7px] sm:px-3">
                <span className="hidden min-[380px]:inline sm:hidden md:inline">
                  Change<span className="hidden lg:inline"> map</span>
                </span>
                <ChevronDown aria-hidden className={`transition-transform ${picking ? "rotate-180" : ""}`} strokeWidth={2.5} />
              </span>
            </button>
          </div>
          <button type="button" className={`${arrow} xl:justify-end`} aria-label={`Next: ${nameOf(after, announced)}`} title={nameOf(after, announced)} onClick={() => show(after)}>
            <span className="hidden min-w-0 truncate py-1 xl:inline">{nameOf(after, announced)}</span>
            <ChevronRight aria-hidden className="h-7 w-7 text-brand-400" strokeWidth={2.5} />
          </button>
        </div>
        <div className="flex min-w-0 items-center gap-2 justify-self-end">
          {viewer?.loggedIn && (
            <Link href="/profile" title={viewer.name ? `${viewer.name}: my profile` : "My profile"} className="hidden sm:block">
              <ViewerAvatar viewer={viewer} />
            </Link>
          )}
          {viewer && !viewer.loggedIn && (
            <a href={loginHref} className="gm-btn hidden h-8 bg-[#5865F2] px-3 text-xs text-white hover:bg-[#4752c4] sm:inline-flex">
              Log in
            </a>
          )}
          <MenuButton current="explore" label={false} className="sm:hidden" />
        </div>
      </div>

      {picking && (
        <div
          id="explore-choice"
          className="gm-plate absolute inset-x-2 top-[calc(100%+8px)] mx-auto max-h-[calc(100dvh-150px)] max-w-[720px] overflow-y-auto bg-ink-950 p-4 [--cut:14px]"
        >
          <h2 className="text-sm font-semibold text-ink-300">Announced games</h2>
          <div className="mt-2 flex flex-col gap-1">
            <Announced loginHref={loginHref} announced={announced} view={view} onShow={show} />
          </div>
          <h2 className="mt-4 text-sm font-semibold text-ink-300">Maps</h2>
          <div className="mt-2 grid gap-1 sm:grid-cols-2">
            {SCENARIO_OPTIONS.map(({ id, label }) => (
              <Choice key={id} view={{ kind: "map", id }} current={view} name={label} hint={treesOf(id)} onShow={show} />
            ))}
          </div>
        </div>
      )}
    </header>
  );
}

function Announced({ loginHref, announced, view, onShow }: { loginHref: string; announced: AnnouncedGames; view: View; onShow: (view: View) => void }) {
  if (announced.status === "loading") return <p className="text-sm text-ink-400">Loading…</p>;
  if (announced.status === "refused") {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <p className="min-w-0 flex-1 text-sm text-ink-400">{announced.reason === "login" ? "Log in to see your server's games here." : announced.message}</p>
        {announced.reason === "login" && (
          <a href={loginHref} className="gm-btn h-8 bg-[#5865F2] px-3 text-xs text-white hover:bg-[#4752c4]">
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
      hint={game.sealed_map ? "Sealed until the host starts it" : aboutGame(game)}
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
