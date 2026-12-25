"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import MapViewer from "@/components/MapViewer";
import ReservationDrawer from "@/components/ReservationDrawer";
import { useTutorialFacts } from "@/components/tutorial/TutorialProvider";
import { DEFAULT_SCENARIO, scenarioIdOf, scenarioOf } from "@/data/scenarioData";
import type { AuthUser, GameLobby, LobbyGameLock, LobbyReservation, NationFeatureProps, RosterNation } from "@/lib/types";
import ExploreBar from "./ExploreBar";
import { addressOf, isClosed, readAddress, viewsOf, type View } from "./views";

/** The announced games, as far as this viewer may see them. */
export type AnnouncedGames = { status: "loading" } | { status: "ready"; games: GameLobby[] } | { status: "refused"; reason: "login" | "other"; message: string };

/** The map most games are played on, and one with focus trees. */
const FIRST: View = { kind: "map", id: "road_to_56_tk" };
const NO_GAMES: GameLobby[] = [];

/**
 * Looking around: every map of the site and every announced game, without the
 * reservation map's 30 seconds. Nothing here holds or reserves a nation; a
 * game's free nations link to its own map for that.
 */
export default function ExploreMaps() {
  const [asked] = useState(() => readAddress(window.location.search));
  const [view, setView] = useState<View>(asked.view ?? FIRST);
  const [picking, setPicking] = useState(asked.view === null);
  // By tag, so that the same nation stays picked from one map to the next.
  const [tag, setTag] = useState<string | null>(asked.nation);
  const [nations, setNations] = useState<{ mapUrl: string; list: RosterNation[] } | null>(null);
  const [flyTo, setFlyTo] = useState<{ tag: string; nonce: number } | null>(asked.nation ? { tag: asked.nation, nonce: 0 } : null);
  const [panelFolded, setPanelFolded] = useState(false);
  const [listOpen, setListOpen] = useState<boolean | null>(null);

  const [announced, setAnnounced] = useState<AnnouncedGames>({ status: "loading" });
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [reservations, setReservations] = useState<LobbyReservation[]>([]);
  const [gameLock, setGameLock] = useState<LobbyGameLock | null>(null);
  const [lockedTags, setLockedTags] = useState<string[]>([]);

  useTutorialFacts({ helpHidden: true });

  useEffect(() => {
    let gone = false;
    const thread = asked.view?.kind === "game" ? asked.view.thread : null;
    fetch(`/api/games${thread ? `?game=${thread}` : asked.guild ? `?guild=${asked.guild}` : ""}`, { cache: "no-store" })
      .then(async (response) => {
        const body = (await response.json().catch(() => null)) as { games?: GameLobby[]; access?: string; error?: string } | null;
        if (gone) return;
        if (response.ok && body?.games) setAnnounced({ status: "ready", games: body.games });
        else setAnnounced({ status: "refused", reason: body?.access === "login" ? "login" : "other", message: body?.error || "The announced games couldn't be loaded." });
      })
      .catch(() => {
        if (!gone) setAnnounced({ status: "refused", reason: "other", message: "The announced games couldn't be loaded." });
      });
    fetch("/api/auth/me", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((me: { authenticated?: boolean; user?: AuthUser } | null) => {
        if (!gone && me?.authenticated && me.user) setAuthUser(me.user);
      })
      .catch(() => {});
    return () => {
      gone = true;
    };
  }, [asked]);

  const games = announced.status === "ready" ? announced.games : NO_GAMES;
  const game = view.kind === "game" ? (games.find((entry) => entry.thread_id === view.thread) ?? null) : null;
  // A link to a game that is over, sealed or not for this viewer: the choice instead.
  if (view.kind === "game" && announced.status !== "loading" && (!game || isClosed(game))) {
    setView(FIRST);
    setPicking(true);
  }
  const scenarioId = view.kind === "map" ? view.id : ((game && scenarioIdOf(game)) ?? null);
  const thread = game?.thread_id ?? "";
  const { mapUrl } = scenarioOf(scenarioId ?? DEFAULT_SCENARIO);
  const here = nations?.mapUrl === mapUrl ? nations.list : null;
  const selected = useMemo(() => here?.find((nation) => nation.tag === tag) ?? null, [here, tag]);

  useEffect(() => {
    window.history.replaceState(window.history.state, "", addressOf(view, tag, asked.guild));
  }, [view, tag, asked]);

  const show = useCallback((next: View) => {
    setView(next);
    setPicking(false);
    // The camera stays where it is.
    setFlyTo(null);
  }, []);
  const select = useCallback((nation: NationFeatureProps | null) => {
    setTag(nation?.tag ?? null);
    if (nation) setPanelFolded(false);
  }, []);
  const nationsChanged = useCallback((list: RosterNation[], of: string) => setNations({ mapUrl: of, list }), []);

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#0f1d21]">
      {/* The bar is taller than the reservation map's, which the panels leave room for. */}
      <div className="absolute inset-x-0 bottom-0 top-8 sm:top-10">
        {scenarioId ? (
          <>
            <MapViewer
              browse
              className="relative h-full w-full overflow-hidden bg-[#0f1d21]"
              scenarioId={scenarioId}
              games={games}
              selectedThread={thread}
              selected={selected}
              onSelectNation={select}
              drawerMinimized={panelFolded}
              onToggleDrawer={() => setPanelFolded((folded) => !folded)}
              onCloseDrawer={() => setTag(null)}
              authUser={authUser}
              onNationsChange={nationsChanged}
              onReservationsChange={setReservations}
              onGameLockChange={setGameLock}
              focusRequest={flyTo}
              hostLockedTags={lockedTags}
            />
            <ReservationDrawer
              browse
              open={listOpen}
              onToggle={() => setListOpen((open) => !(open ?? window.matchMedia("(min-width: 640px)").matches))}
              nations={here ?? []}
              reservations={reservations}
              selected={selected}
              selectedThread={thread}
              scenarioId={scenarioId}
              authUser={authUser}
              hostId={game?.host_id ?? null}
              gameLock={gameLock}
              onSelectNation={select}
              onFocusNation={(wanted) => setFlyTo((last) => ({ tag: wanted, nonce: (last?.nonce ?? 0) + 1 }))}
              onHostLockedChange={setLockedTags}
            />
          </>
        ) : (
          <div className="flex h-full items-center justify-center text-zinc-400">Loading map…</div>
        )}
      </div>
      <ExploreBar
        loginHref={`/api/auth/login?next=${encodeURIComponent(asked.guild ? `/explore?guild=${asked.guild}` : "/explore")}`}
        view={view}
        game={game}
        announced={announced}
        views={viewsOf(games)}
        picking={picking}
        onPicking={setPicking}
        onShow={show}
      />
    </div>
  );
}
