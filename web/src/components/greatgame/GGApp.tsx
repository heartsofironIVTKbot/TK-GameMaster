"use client";

import dynamic from "next/dynamic";
import { BookOpen, Eye, Flag as FlagIcon, PanelLeftClose, PanelLeftOpen, Puzzle, ScrollText, SlidersHorizontal, Users, Volume2, VolumeX } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { turnDeadline } from "@/lib/greatGame/engine";
import GGControlPanel from "./GGControlPanel";
import GGLog from "./GGLog";
import GGMusic from "./GGMusic";
import { GGMods, GGRules } from "./GGInfoPanel";
import GGNationPanel from "./GGNationPanel";
import GGRandomizers, { ANIM_MS } from "./GGRandomizers";
import GGTeamStack, { finalText } from "./GGTeamStack";
import { scratchHeld } from "./ggScratch";
import GGBanSlam from "./GGBanSlam";
import GGFinale from "./GGFinale";
import GGLineupBoard from "./GGLineupBoard";
import type { MapFocus } from "./GGMap";
import GGPlayerCard from "./GGPlayerCard";
import GGPoolPanel from "./GGPoolPanel";
import GGTopBar from "./GGTopBar";
import { AvatarsContext, type ClickedAt } from "./ggUi";
import { useSoundSwitch } from "./ggSound";
import { useGreatGame, useTick } from "./useGreatGame";
import { useWatching } from "./useWatching";

const GGMap = dynamic(() => import("./GGMap"), { ssr: false });

/**
 * The Great Game draft room (/greatgame/<event>): the map in the middle, the
 * top bar with the pennant, the team stack on the left, the nation drawer on
 * the right, the randomizers over the map in steps 1 to 4, and for
 * organizers the controls. Everything shared comes live from the server.
 * Once the teams are locked it's the event's live map, open to everyone:
 * guests see the map, the teams and every nation, without the log.
 */
export default function GGApp({ slug }: { slug: string }) {
  const game = useGreatGame(slug);
  return <GGRoom slug={slug} game={game} />;
}

/** Phones (and narrow windows): the room switches to one sheet at a time and a tab bar at the bottom. */
const PHONE_QUERY = "(max-width: 900px), (max-height: 500px)";
function subscribePhone(onChange: () => void) {
  const query = window.matchMedia(PHONE_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}
function usePhone(): boolean {
  return useSyncExternalStore(subscribePhone, () => window.matchMedia(PHONE_QUERY).matches, () => false);
}

type Sheet = "teams" | "pool" | null;
type Panel = "log" | "rules" | "mods" | "controls";

/** Everything the room reads: the live draft (useGreatGame), or a replay rebuilding it move by move. */
export type GGSource = ReturnType<typeof useGreatGame>;

/**
 * The room itself. `replay` turns it into the replay's screen: the bottom
 * leaves room for the transport bar, the monitor says REPLAY, and the top
 * bar's right corner holds `replay.corner` (the way back).
 */
export function GGRoom({ slug, game, replay }: { slug: string; game: GGSource; replay?: { corner: ReactNode; bottom: number } }) {
  const { state, viewer, error, considering, act, consider, reveal, serverNow, demo, avatars, profiles } = game;
  const [selected, setSelected] = useState<string | null>(null);
  // A team picked by its name: all of its nations glow (its major is the selected one).
  const [lit, setLit] = useState<string | null>(null);
  const [panel, setPanel] = useState<Panel | null>(null);
  // The team drawer: shown by default, except during the drum and the reel,
  // whose stage has its own team box (it can still be opened).
  const [drawerChoice, setDrawerChoice] = useState<{ map: boolean | null; stage: boolean | null }>({ map: null, stage: null });
  const onStage = state?.phase === "drum" || state?.phase === "wheel" || state?.phase === "vice" || state?.phase === "recruits";
  const drawerOpen = (onStage ? drawerChoice.stage : drawerChoice.map) ?? !onStage;
  const setDrawerOpen = (open: boolean) => setDrawerChoice((choice) => ({ ...choice, [onStage ? "stage" : "map"]: open }));
  // On a phone: one sheet at a time over the map (the teams, or the pool during the bans and the
  // draft), picked in the tab bar. Each step starts on its own default: the pool while banning or
  // picking, otherwise the map (with the line-up board or the finale on it).
  const phone = usePhone() && !replay;
  const [sheetChoice, setSheetChoice] = useState<{ phase: string | null; sheet: Sheet }>({ phase: null, sheet: null });
  const sheetDefault: Sheet = state?.phase === "bans" || state?.phase === "draft" ? "pool" : null;
  const sheet = sheetChoice.phase === state?.phase ? sheetChoice.sheet : sheetDefault;
  const setSheet = (next: Sheet) => setSheetChoice({ phase: state?.phase ?? null, sheet: next });
  const now = serverNow();
  // Re-render 5 times a second only while something counts: a turn clock or a draw animation.
  const counting = Boolean(
    state && (turnDeadline(state) !== null || (state.last_draw && now - state.last_draw.at < (ANIM_MS[state.last_draw.kind] ?? 0) + 1000)),
  );
  useTick(counting ? 200 : 0);

  const canAct = Boolean(
    state && viewer && state.turn.team && (viewer.organizer || viewer.captainOf === state.turn.team) && (state.phase === "bans" || state.phase === "draft"),
  );

  const select = useCallback(
    (tag: string | null) => {
      setSelected(tag);
      setLit(null);
      if (tag) setPanel(null);
      // The glow follows the captain's look; a nation they can't take (a major, outside the pool) clears it.
      if (canAct) consider(tag && state?.config.pool.includes(tag) ? tag : "");
    },
    [canAct, consider, state?.config.pool],
  );

  const watching = useWatching(slug, Boolean(state) && !replay);
  // The Discord card that's open: whose, and beside what (null: beside the team drawer).
  const [card, setCard] = useState<{ id: string; at: ClickedAt | null } | null>(null);
  const closeCard = useCallback(() => setCard(null), []);
  const openCard = useCallback((id: string | null, at: ClickedAt | null = null) => setCard(id && /^\d{15,25}$/.test(id) ? { id, at } : null), []);
  // A player's picture on the map: their nation's drawer and their card (the map stays where it is).
  const pinRef = useRef<(tag: string, personId: string, at: ClickedAt) => void>(() => {});
  useEffect(() => {
    pinRef.current = (tag, personId, at) => {
      select(tag);
      openCard(personId, at);
    };
  }, [select, openCard]);
  const onPin = useCallback((tag: string, personId: string, at: ClickedAt) => pinRef.current(tag, personId, at), []);
  // A row in a list: the same, and the camera goes there. (On a phone the card would cover both the map
  // and the nation's sheet, so it waits there under "Played by".)
  const [focus, setFocus] = useState<MapFocus | null>(null);
  const goTo = (tag: string, card: boolean, tags?: string[]) => {
    const covered = phone
      ? { left: 0, right: 0, top: 70, bottom: 420 }
      : // The team drawer, on a wide screen the Discord card beside it, and the nation drawer.
        { left: (drawerOpen ? 340 : 0) + (card && window.innerWidth >= 1280 ? 332 : 0), right: 380, top: 50, bottom: 110 };
    setFocus((current) => ({ tag, tags, nonce: (current?.nonce ?? 0) + 1, covered }));
  };
  const showNation = (tag: string, personId: string | null, at: ClickedAt | null = null) => {
    select(tag);
    openCard(phone ? null : personId, at);
    goTo(tag, Boolean(personId));
  };
  // A team's name: its major's drawer, and all of its nations glowing in view.
  const showTeam = (teamId: string) => {
    const team = state?.teams.find((entry) => entry.id === teamId);
    if (!team?.major) return;
    select(team.major);
    setLit(teamId);
    openCard(null);
    goTo(team.major, false, [team.major, ...team.picks.filter((tag): tag is string => Boolean(tag))]);
  };

  if (error) {
    return (
      <main className="gg flex items-center justify-center p-6">
        <div className="gg-panel max-w-md rounded-2xl p-8 text-center">
          <div className="gg-brush text-5xl">The Great Game</div>
          <p className="mt-4" style={{ color: "var(--gg-fg-2)" }}>
            {error.message}
          </p>
          {error.status === 401 && (
            <a className="gg-btn gg-btn-primary gg-btn-big mt-6 px-8" href={`/api/auth/login?next=${encodeURIComponent(`/greatgame/${slug}`)}`}>
              Log in with Discord
            </a>
          )}
        </div>
      </main>
    );
  }
  if (!state || !viewer) {
    return (
      <main className="gg flex items-center justify-center">
        <div className="gg-brush text-5xl">The Great Game</div>
      </main>
    );
  }

  const guest = viewer.role === "guest";
  const loginHref = guest && !viewer.signedIn ? `/api/auth/login?next=${encodeURIComponent(`/greatgame/${slug}`)}` : null;
  const stack = <GGTeamStack state={state} viewer={viewer} act={act} selected={selected} lit={lit} onShow={showNation} onTeam={showTeam} onPlayer={openCard} loginHref={loginHref} />;
  const animating = state.last_draw ? now - state.last_draw.at < (ANIM_MS[state.last_draw.kind] ?? 0) : false;
  // A ban or pick stamp just landed: the music dips under it.
  const lastStamp = [...state.log].reverse().find((entry) => entry.kind === "ban.set" || entry.kind === "pick.set");
  const recentStamp = Boolean(lastStamp && now - lastStamp.at < 2600);

  return (
    <AvatarsContext.Provider value={avatars}>
    <main className="gg" data-animating={animating || undefined} data-replay={replay ? "" : undefined} data-phone={phone ? "" : undefined} style={replay ? { bottom: replay.bottom } : undefined}>
      {/* Under the top bar (4 px of overlap), not behind it: the world's top edge sits right below the bar. */}
      <div className="absolute inset-x-0 bottom-0 top-[80px]">
        <GGMap state={state} considering={considering} selected={selected} lit={lit} onSelect={select} focus={focus} onPin={onPin} phone={phone} />
      </div>

      <GGRandomizers state={state} viewer={viewer} act={act} now={now} clock={serverNow} avatars={avatars} scratch={game.scratch} sendScratch={game.sendScratch} hover={game.hover} sendHover={game.sendHover} />

      <GGTopBar
        state={state}
        now={now}
        scratchTeam={scratchHeld(state, game.scratch, now)?.team ?? null}
        onOpenLog={guest ? null : () => setPanel(panel === "log" ? null : "log")}
        onOpenRules={() => setPanel(panel === "rules" ? null : "rules")}
        onOpenMods={() => setPanel(panel === "mods" ? null : "mods")}
        onOpenControls={viewer.organizer ? () => setPanel(panel === "controls" ? null : "controls") : null}
        mode={replay ? "replay" : "live"}
        buttons={!phone}
        music={replay || phone ? undefined : <GGMusic clock={serverNow} duck={animating || recentStamp} />}
        right={
          replay ? (
            replay.corner
          ) : demo ? (
            <select
              aria-label="Act as (preview only)"
              className="gg-input h-9 w-[150px] text-xs"
              value={viewer.id}
              onChange={async (event) => {
                await fetch(`/api/greatgame/${slug}/act-as`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: event.target.value }) });
                await game.reload();
              }}
            >
              {guest && <option value={viewer.id}>Someone outside the event</option>}
              {state.config.people.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name} ({entry.role})
                </option>
              ))}
            </select>
          ) : loginHref ? (
            <a className="gg-btn hidden sm:inline-flex" href={loginHref} title="For the event's players, casters and organizers">
              Log in
            </a>
          ) : guest ? null : (
            <span className="hidden max-w-[140px] truncate text-xs sm:inline" style={{ color: "var(--gg-fg-2)" }} title={`${viewer.name} · ${viewer.role}`}>
              {viewer.name}
            </span>
          )
        }
      />

      {/* Left drawer: the team stack (on a phone, a sheet picked in the tab bar). */}
      {phone ? null : drawerOpen ? (
        <aside
          className="gg-scroll gg-drawer absolute bottom-0 left-0 top-[86px] z-[1060] w-[min(340px,100%)] pb-6"
          aria-label="Teams"
        >
          <button type="button" className="gg-btn absolute right-2 top-3 h-8 min-h-0 px-2" onClick={() => setDrawerOpen(false)} aria-label="Hide the teams">
            <PanelLeftClose size={16} />
          </button>
          {stack}
        </aside>
      ) : (
        <button type="button" className="gg-btn absolute left-3 top-[100px] z-[1060]" onClick={() => setDrawerOpen(true)}>
          <PanelLeftOpen size={16} aria-hidden /> Teams
        </button>
      )}
      {phone && sheet === "teams" && !selected && !panel && (
        <aside className="gg-scroll gg-drawer gg-sheet pb-6" aria-label="Teams">
          {stack}
        </aside>
      )}

      {/* During the bans and the draft: the minors still free, on the right (a selected nation shows its drawer instead). */}
      {(state.phase === "bans" || state.phase === "draft") && !selected && !panel && (!phone || sheet === "pool") && <GGPoolPanel state={state} onSelect={select} />}
      <GGBanSlam state={state} now={now} />
      {state.phase === "assign" && !selected && !panel && <GGLineupBoard state={state} viewer={viewer} act={act} />}
      {state.phase === "locked" && !panel && !(phone && (selected || sheet === "teams")) && <GGFinale state={state} viewer={viewer} now={now} reveal={reveal} copyText={finalText(state)} replayLink={!replay && !guest} startOnPoster={Boolean(replay)} nationOpen={Boolean(selected)} onShow={showNation} />}
      {selected && !panel && <GGNationPanel key={selected} state={state} viewer={viewer} tag={selected} act={act} onPlayer={openCard} onNation={(tag) => showNation(tag, null)} onClose={() => select(null)} />}
      {card && <GGPlayerCard key={card.id} state={state} id={card.id} at={card.at} phone={phone} profiles={profiles} avatars={avatars} onClose={closeCard} />}
      {panel === "log" && !guest && <GGLog state={state} organizer={viewer.organizer} act={act} onClose={() => setPanel(null)} replayLink={!replay} />}
      {panel === "rules" && <GGRules state={state} onClose={() => setPanel(null)} />}
      {panel === "mods" && <GGMods onClose={() => setPanel(null)} />}
      {panel === "controls" && viewer.organizer && <GGControlPanel state={state} act={act} reveal={reveal} onClose={() => setPanel(null)} now={now} viewers={watching ?? game.viewers} live={game.live} />}

      {watching !== null && !(phone && (selected || sheet || panel)) && (
        <p className={`gg-watching ${selected ? "is-beside" : state.phase === "bans" || state.phase === "draft" ? "is-beside-pool" : ""}`} title="People who have this map open right now">
          <Eye size={16} aria-hidden /> <b>{watching}</b> watching
        </p>
      )}

      {phone && (
        <GGPhoneBar
          active={panel ?? (selected ? null : sheet)}
          pool={state.phase === "bans" || state.phase === "draft"}
          poolLabel={state.phase === "draft" ? "Pick" : "Ban"}
          organizer={viewer.organizer}
          log={!guest}
          music={<GGMusic clock={serverNow} duck={animating || recentStamp} />}
          onSheet={(next) => {
            const open = !panel && !selected && sheet === next;
            setPanel(null);
            if (selected) select(null);
            setSheet(open ? null : next);
          }}
          onPanel={(next) => {
            if (selected) select(null);
            setPanel(panel === next ? null : next);
          }}
        />
      )}

      {!game.live && !replay && (
        <div className="gg-panel absolute bottom-4 left-1/2 z-[1300] -translate-x-1/2 rounded-full px-4 py-2 text-xs" role="status">
          Reconnecting to the live draft…
        </div>
      )}
    </main>
    </AvatarsContext.Provider>
  );
}

/**
 * The phone's tab bar, along the bottom: the teams, the pool (during the bans
 * and the draft), the log, the rules, the mods, the organizer controls, the
 * room sound and the music. A tab opens its sheet over the map; tapping the
 * open one again closes it, back to the map.
 */
function GGPhoneBar({
  active,
  pool,
  poolLabel,
  organizer,
  log,
  music,
  onSheet,
  onPanel,
}: {
  active: Sheet | Panel;
  pool: boolean;
  poolLabel: string;
  organizer: boolean;
  /** The event's own people see what happened, guests don't. */
  log: boolean;
  music: ReactNode;
  onSheet: (sheet: Exclude<Sheet, null>) => void;
  onPanel: (panel: Panel) => void;
}) {
  const [soundOn, setSoundOn] = useSoundSwitch();
  const tab = (key: Exclude<Sheet, null> | Panel, label: string, icon: ReactNode, onClick: () => void) => (
    <button key={key} type="button" className="gg-tab" aria-pressed={active === key} onClick={onClick}>
      {icon}
      <span>{label}</span>
    </button>
  );
  return (
    <nav className="gg-phonebar" aria-label="Room">
      {tab("teams", "Teams", <Users size={19} aria-hidden />, () => onSheet("teams"))}
      {pool && tab("pool", poolLabel, <FlagIcon size={19} aria-hidden />, () => onSheet("pool"))}
      {log && tab("log", "Log", <ScrollText size={19} aria-hidden />, () => onPanel("log"))}
      {tab("rules", "Rules", <BookOpen size={19} aria-hidden />, () => onPanel("rules"))}
      {tab("mods", "Mods", <Puzzle size={19} aria-hidden />, () => onPanel("mods"))}
      {organizer && tab("controls", "Controls", <SlidersHorizontal size={19} aria-hidden />, () => onPanel("controls"))}
      <div className="gg-phonebar-sound">
        <button
          type="button"
          className="gg-btn px-2.5"
          onClick={() => setSoundOn(!soundOn)}
          aria-pressed={soundOn}
          aria-label={soundOn ? "Sound on" : "Sound off"}
          title={soundOn ? "Sound is on (tap to mute)" : "Sound is off (tap to turn on)"}
        >
          {soundOn ? <Volume2 size={16} aria-hidden /> : <VolumeX size={16} aria-hidden />}
        </button>
        {music}
      </div>
    </nav>
  );
}
