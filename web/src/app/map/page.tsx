"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import TopBar from "@/components/TopBar";
import ResourceLinksDialog, { type ResourceKind } from "@/components/ResourceLinksDialog";
import { Puzzle, ScrollText } from "lucide-react";
import ReservationDrawer from "@/components/ReservationDrawer";
import NicknameModal from "@/components/NicknameModal";
import { useTutorialFacts } from "@/components/tutorial/TutorialProvider";
import DraftJoinModal from "@/components/draft/DraftJoinModal";
import DraftPanel from "@/components/draft/DraftPanel";
import MostWantedPanel, { useWantedBoard, useWantedRatings } from "@/components/wanted/MostWantedPanel";
import DraftPickDialog from "@/components/draft/DraftPickDialog";
import { useDraftRequest, useDraftViewer } from "@/components/draft/useDraft";
import {
  draftDrop,
  type DraftChoice,
  type DraftDropTarget,
  type DraftPlacer,
  type DraftPoolEntry,
  type DraftSlot,
} from "@/lib/draft";
import GamePicker, { GameOpening, OpeningFailed } from "@/components/GamePicker";
import HostToolsPanel from "@/components/live/HostToolsPanel";
import HostPrompt, {
  type HostPromptChoice,
  type HostPromptRequest,
} from "@/components/live/HostPrompt";
import {
  playerFromReservation,
  prettySlot,
  type DropPoint,
  type HostPlayer,
} from "@/components/live/hostTypes";
import { useHostTools } from "@/components/live/useHostTools";
import { boardDisplayName, canonicalName, majorTagsFor, nationMatchKeys } from "@/data/nationCategories";
import { gameToOpen, inOrder, justPosted, type GameChoice } from "@/lib/openGame";
import { formatSessionTime } from "@/lib/sessionTime";
import type { RosterAssignPayload } from "@/lib/scheduleTypes";
import type { ResourceEntry } from "@/lib/presetTypes";
import {
  DEFAULT_SCENARIO,
  scenarioOf,
  scenarioIdOf,
  type ScenarioId,
} from "@/data/scenarioData";
import type {
  AuthUser,
  GameLobby,
  LobbyGameLock,
  LobbyReservation,
  MeProfile,
  NationFeatureProps,
  RosterNation,
} from "@/lib/types";

// A Wanted game's Great Game header look: loaded only for Wanted games.
const WantedTopBar = dynamic(() => import("@/components/wanted/WantedTopBar"), { ssr: false });
const WantedMusic = dynamic(() => import("@/components/wanted/WantedTopBar").then((module) => module.WantedMusic), { ssr: false });

const MapViewer = dynamic(() => import("@/components/MapViewer"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full w-full items-center justify-center bg-[#0f1d21] text-zinc-400">
      Loading map…
    </div>
  ),
});

/** The games list didn't come: how long to wait before each further try. */
const LIST_RETRY_MS = [1000, 3000];
/** A game announced this very moment isn't saved yet: ask again after this long, plus up to a second so that not everyone asks at once. */
const JUST_POSTED_RETRY_MS = 2500;
/** A request that hangs this long counts as lost. */
const LIST_TIMEOUT_MS = 12_000;

export default function Home() {
  // Hoisted lobby state: shared by the top bar (server/mod/session display)
  // and the map viewer (reservation picker). Falls back gracefully when the
  // database is unreachable or no active lobbies exist.
  const [games, setGames] = useState<GameLobby[]>([]);
  // Without the list, or without a game to open for certain, the bare map would look like one where everything is locked,
  // so a loading screen stays over the page until all of the game is here.
  const [gamesList, setGamesList] = useState<"loading" | "ready" | "failed">("loading");
  const [listAsked, setListAsked] = useState(0);
  /** The link's game was announced a moment ago and isn't saved yet: waiting for it. */
  const [awaitingPost, setAwaitingPost] = useState(false);
  /** The game whose reservations and locks have arrived. */
  const [lobbyLoaded, setLobbyLoaded] = useState<string | null>(null);
  const [mapFailed, setMapFailed] = useState(false);
  const [pickGame, setPickGame] = useState<{ choose: GameChoice; games: GameLobby[] } | null>(null);
  /** The server in the link (the Player Panel's). */
  const [linkedGuild, setLinkedGuild] = useState<string | null>(null);
  /** The games list refused this viewer: not signed in, or not in the game's server (lib/mapAccess.ts). */
  const [accessDenied, setAccessDenied] = useState<{ reason: "login" | "not_member"; message: string } | null>(null);
  // House of Secrets: the closed map's own Rules / Mods buttons (its screen covers the top bar's).
  const [closedDialog, setClosedDialog] = useState<ResourceKind | null>(null);
  const [selectedThread, setSelectedThread] = useState("");
  // The game named by ?game=<thread> (announcement / reminder links).
  const [linkedGame, setLinkedGame] = useState<string | null>(null);
  // The nation named by ?nation=<tag> (/explore's Reserve button): picked once its map is here.
  const [linkedNation, setLinkedNation] = useState<string | null>(null);

  // Active scenario (Vanilla / Road to 56). Auto-syncs once from the
  // lobby's mode field when it names a known scenario; otherwise the user
  // picks it in the top bar dropdown.
  const [scenarioId, setScenarioId] = useState<ScenarioId>(DEFAULT_SCENARIO);

  // Hoisted nation selection: the map owns the geometry click, but the top
  // bar renders the "Pending claim" chip + drawer minimize/close controls on
  // the same row as the Rules/Mods buttons, above the drawer.
  const [selected, setSelected] = useState<NationFeatureProps | null>(null);
  const [drawerMinimized, setDrawerMinimized] = useState(false);

  // Authenticated user + database profile (hoisted: the map, the roster and
  // the nickname onboarding modal all share it).
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [profile, setProfile] = useState<MeProfile | null | undefined>(
    undefined,
  );

  // Roster data reported up by the map (nations + live reservations).
  const [nations, setNations] = useState<RosterNation[]>([]);
  /** The map file those nations are on. */
  const [nationsMap, setNationsMap] = useState<string | null>(null);
  const [reservations, setReservations] = useState<LobbyReservation[]>([]);
  const [gameLock, setGameLock] = useState<LobbyGameLock | null>(null);
  // null: open on wide screens, collapsed on phones, until the viewer toggles it.
  const [rosterOpen, setRosterOpen] = useState<boolean | null>(null);

  // Imperative camera focus for roster row clicks (nonce forces re-focus).
  const [focusRequest, setFocusRequest] = useState<{
    tag: string;
    nonce: number;
  } | null>(null);
  // Host-locked nations (from the roster) — greyed out on the map like taken ones.
  const [hostLockedTags, setHostLockedTags] = useState<string[]>([]);

  // Live map host tools (replace /add, /add_coop, /add_filler, /remove):
  // hosts drag players onto nations; the bot applies each change.
  const [reservationsNonce, setReservationsNonce] = useState(0);
  const refreshReservations = useCallback(
    () => setReservationsNonce((nonce) => nonce + 1),
    [],
  );
  const host = useHostTools(refreshReservations);
  const [heldPlayer, setHeldPlayer] = useState<HostPlayer | null>(null);
  const [hostPrompt, setHostPrompt] = useState<HostPromptRequest | null>(null);

  // Nickname onboarding: shown when authenticated but no in-game name is set.
  const [nicknameDismissed, setNicknameDismissed] = useState(false);
  const [nicknameBusy, setNicknameBusy] = useState(false);
  const [nicknameError, setNicknameError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/auth/me", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) return null;
        return (await response.json()) as {
          authenticated: boolean;
          user?: AuthUser;
          profile?: MeProfile | null;
        };
      })
      .then((me) => {
        if (cancelled || !me?.authenticated || !me.user) return;
        setAuthUser(me.user);
        setProfile(me.profile ?? null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;
    // ?game=<thread id> (the bot's announcement / reminder links) opens that
    // game — and lists the games of its server (multi-server).
    const query = new URLSearchParams(window.location.search);
    const wanted = query.get("game");
    // ?guild=<server id> (the Player Panel's "Scheduled games"): that server's games.
    const guild = wanted ? null : query.get("guild");
    const which = wanted ? `?game=${encodeURIComponent(wanted)}` : guild ? `?guild=${encodeURIComponent(guild)}` : "";
    const load = async (attempt: number) => {
      const waitForPost = (missing: boolean | undefined) => {
        if (!missing || !wanted || !justPosted(wanted, Date.now())) return false;
        setAwaitingPost(true);
        timer = window.setTimeout(() => void load(0), JUST_POSTED_RETRY_MS + Math.random() * 1000);
        return true;
      };
      try {
        const response = await fetch(`/api/games${which}`, { cache: "no-store", signal: AbortSignal.timeout(LIST_TIMEOUT_MS) });
        if (!response.ok) {
          const body = (await response.json().catch(() => null)) as { access?: string; error?: string; missing?: boolean } | null;
          if (body?.access !== "login" && body?.access !== "not_member") throw new Error(`HTTP ${response.status}`);
          if (cancelled) return;
          // Which server it's on isn't known yet either; logging in can't wait.
          if (body.access === "not_member" && waitForPost(body.missing)) return;
          setAccessDenied({ reason: body.access, message: body.error ?? "" });
          setGamesList("ready");
          return;
        }
        const { games: open, missing } = (await response.json()) as { games: GameLobby[]; missing?: boolean };
        if (cancelled || waitForPost(missing)) return;
        setGames(open);
        setLinkedGuild(guild);
        setGamesList("ready");
        const found = gameToOpen(open, wanted);
        if ("choose" in found) {
          setPickGame({ choose: found.choose, games: inOrder(open, Math.floor(Date.now() / 1000)) });
          return;
        }
        const { game } = found;
        if (wanted) {
          setLinkedGame(wanted);
          setLinkedNation(query.get("nation"));
        }
        setSelectedThread((current) => current || game.thread_id);
        // A lobby running Road to 56 auto-selects that scenario once.
        const detected = scenarioIdOf(game);
        if (detected) setScenarioId(detected);
      } catch {
        if (cancelled) return;
        if (attempt < LIST_RETRY_MS.length) timer = window.setTimeout(() => void load(attempt + 1), LIST_RETRY_MS[attempt]);
        else {
          setLinkedGuild(guild);
          setGamesList("failed");
        }
      }
    };
    void load(0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [listAsked]);
  // The map's code comes with the list, not after it.
  useEffect(() => void import("@/components/MapViewer").catch(() => {}), []);

  // Is the viewer a VIP on the selected game's server (nations locked "except VIPs").
  const [vipOf, setVipOf] = useState<{ thread: string; vip: boolean } | null>(null);
  const viewerId = authUser?.discord_id ?? null;
  useEffect(() => {
    if (!selectedThread || !viewerId) return undefined;
    let cancelled = false;
    fetch(`/api/games/vip?game=${encodeURIComponent(selectedThread)}`, { cache: "no-store" })
      .then((response) => (response.ok ? (response.json() as Promise<{ vip?: boolean }>) : { vip: false }))
      .then((body) => {
        if (!cancelled) setVipOf({ thread: selectedThread, vip: Boolean(body.vip) });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [selectedThread, viewerId]);
  const viewerVip = Boolean(viewerId && vipOf && vipOf.thread === selectedThread && vipOf.vip);

  // The selected game's own rules and mods (the top bar's Rules / Mods pop-ups).
  const [resourcesOf, setResourcesOf] = useState<{ thread: string; data: { mods: ResourceEntry[]; rules: ResourceEntry[] } } | null>(null);
  useEffect(() => {
    if (!selectedThread) return undefined;
    let cancelled = false;
    fetch(`/api/games/resources?game=${encodeURIComponent(selectedThread)}`, { cache: "no-store" })
      .then((response) => (response.ok ? (response.json() as Promise<{ mods: ResourceEntry[]; rules: ResourceEntry[] }>) : { mods: [], rules: [] }))
      .then((data) => {
        if (!cancelled) setResourcesOf({ thread: selectedThread, data });
      })
      .catch(() => {
        if (!cancelled) setResourcesOf({ thread: selectedThread, data: { mods: [], rules: [] } });
      });
    return () => {
      cancelled = true;
    };
  }, [selectedThread]);
  const resources = resourcesOf && resourcesOf.thread === selectedThread ? resourcesOf.data : null;

  const handleSelectNation = useCallback((nation: NationFeatureProps | null) => {
    setSelected(nation);
    // A fresh selection always opens the drawer expanded.
    if (nation) setDrawerMinimized(false);
  }, []);

  const handleToggleDrawer = useCallback(
    () => setDrawerMinimized((current) => !current),
    [],
  );

  const handleCloseDrawer = useCallback(() => setSelected(null), []);

  // The map follows the selected game's mode (there's no mode picker): switching
  // to a game on another map swaps it (render-time adjust, once per game).
  const [scenarioThread, setScenarioThread] = useState<string | null>(null);
  const selectedGame = games.find((game) => game.thread_id === selectedThread);
  if (selectedGame && scenarioThread !== selectedThread) {
    setScenarioThread(selectedThread);
    const next = scenarioIdOf(selectedGame);
    if (next && next !== scenarioId) {
      setScenarioId(next);
      // Nations/slot keys differ between scenarios — drop any stale selection
      // so the drawer never inspects a nation from the previous map.
      setSelected(null);
      setDrawerMinimized(false);
      setFocusRequest(null);
    }
  }

  const handleNationsChange = useCallback((next: RosterNation[], mapUrl: string) => {
    setNations(next);
    setNationsMap(mapUrl);
  }, []);
  if (linkedNation && selectedThread === linkedGame && nationsMap === scenarioOf(scenarioId).mapUrl) {
    setLinkedNation(null);
    const nation = nations.find((entry) => entry.tag === linkedNation);
    if (nation) {
      setSelected(nation);
      setFocusRequest({ tag: nation.tag, nonce: 0 });
    }
  }

  const handleReservationsChange = useCallback(
    (next: LobbyReservation[]) => {
      setReservations(next);
    },
    [],
  );

  const handleGameLockChange = useCallback((lock: LobbyGameLock | null) => {
    setGameLock(lock);
  }, []);

  const handleFocusNation = useCallback((tag: string) => {
    setFocusRequest({ tag, nonce: Date.now() });
  }, []);

  const handleSaveNickname = useCallback(
    async (nickname: string) => {
      setNicknameBusy(true);
      setNicknameError(null);
      try {
        const response = await fetch("/api/auth/nickname", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ nickname }),
        });
        const result = (await response.json().catch(() => null)) as {
          ok?: boolean;
          error?: string;
        } | null;
        if (response.ok && result?.ok) {
          setAuthUser((current) =>
            current ? { ...current, ingame_nickname: nickname } : current,
          );
          setProfile((current) =>
            current ? { ...current, ingame_nickname: nickname } : current,
          );
          setNicknameDismissed(true);
        } else {
          setNicknameError(
            result?.error ?? `Save failed (HTTP ${response.status})`,
          );
        }
      } catch {
        setNicknameError("Network error — try again.");
      } finally {
        setNicknameBusy(false);
      }
    },
    [],
  );

  // --- Draft games: join pop-up, the pool in the drawer, picks --------------
  const draft = gameLock?.draft ?? null;
  const [draftNonce, setDraftNonce] = useState(0);
  const handleDraftChanged = useCallback(() => {
    refreshReservations();
    setDraftNonce((nonce) => nonce + 1);
  }, [refreshReservations]);
  const draftRequest = useDraftRequest(handleDraftChanged);
  const { viewer: draftViewer, loaded: draftViewerLoaded } = useDraftViewer(
    draft ? selectedThread : null,
    draftNonce,
  );
  const myDraftId = draftViewer?.user_id ?? authUser?.discord_id ?? null;
  const myDraftEntry = draft && myDraftId ? (draft.pool.find((entry) => entry.user_id === myDraftId) ?? null) : null;
  const myReservation = myDraftId
    ? (reservations.find((reservation) => String(reservation.user_id) === myDraftId) ?? null)
    : null;
  const [joinOpen, setJoinOpen] = useState(false);
  const [pickTarget, setPickTarget] = useState<DraftPoolEntry | null>(null);
  const [draftThread, setDraftThread] = useState(selectedThread);
  if (draftThread !== selectedThread) {
    setDraftThread(selectedThread);
    setJoinOpen(false);
    setPickTarget(null);
  }
  // Opening a draft game's link shows the join pop-up once (render-time adjust).
  const [autoJoinShown, setAutoJoinShown] = useState<string | null>(null);
  if (draft && draftViewerLoaded && linkedGame === selectedThread && autoJoinShown !== selectedThread) {
    setAutoJoinShown(selectedThread);
    if (draft.phase === "ENLISTING" && !myDraftEntry && !myReservation) setJoinOpen(true);
  }
  const reservedSlots = useMemo(() => new Set(reservations.map((reservation) => reservation.slot_key)), [reservations]);
  const lockedNations = useMemo(() => new Set(gameLock?.locked_regions ?? []), [gameLock]);
  const { submit: submitDraft, fail: failDraft, reset: resetDraft } = draftRequest;
  const sendDraft = useCallback(
    (body: Record<string, unknown>) => {
      // Host placements / removals follow the Host Tool's Notify players switch.
      const notify = body.action === "assign" || body.action === "remove" ? { notify: host.notify } : {};
      void submitDraft({ thread_id: selectedThread, ...body, ...notify });
    },
    [submitDraft, selectedThread, host.notify],
  );
  const openJoin = useCallback(() => {
    resetDraft();
    setJoinOpen(true);
  }, [resetDraft]);
  // Who may place pool players: the captain on the clock and / or the host.
  const pickTeam =
    draft?.phase === "DRAFTING" && draftViewer?.captain_of && draft.current_turn === draftViewer.captain_of
      ? draftViewer.captain_of
      : null;
  const draftCanManage = Boolean(draft && draftViewer?.can_manage);
  const draftPlacer = useMemo<DraftPlacer>(() => ({ pickTeam, canManage: draftCanManage }), [pickTeam, draftCanManage]);
  const gameStarted = Boolean(games.find((game) => game.thread_id === selectedThread)?.game_started);
  // Drag pool players onto nations (map or list) or the filler zone.
  const draftCanDrag = Boolean(draft && draft.pool.length > 0 && !gameStarted && (pickTeam || draftCanManage));
  const isPoolPlayer = useCallback(
    (player: HostPlayer) => Boolean(draft && !player.from_slot && draft.pool.some((entry) => entry.user_id === player.user_id)),
    [draft],
  );
  /** The bot's name for a map nation ("German Reich" on the map is "Germany"), or null if it isn't in this game. */
  const draftBotName = useCallback(
    (nation: NationFeatureProps): string | null => {
      if (!draft) return null;
      const keys = nationMatchKeys(nation.tag, nation.slot_key ?? "", nation.name);
      const names = [
        ...draft.playable.majors,
        ...draft.playable.minors,
        ...draft.teams.flatMap((team) => [...team.majors, ...team.minors]),
      ];
      return names.find((name) => keys.has(canonicalName(name))) ?? null;
    },
    [draft],
  );
  const handleDraftDrop = useCallback(
    (player: HostPlayer, target: DraftDropTarget) => {
      if (!draft) return;
      const drop = draftDrop(draft, reservedSlots, lockedNations, draftPlacer, target);
      if (!drop.ok) {
        failDraft(`${player.name}: ${drop.error}`);
        return;
      }
      sendDraft({ action: drop.action, user_id: player.user_id, slot: drop.slot });
    },
    [draft, reservedSlots, lockedNations, draftPlacer, failDraft, sendDraft],
  );

  // --- Host tools -----------------------------------------------------------
  const toolsActive = host.enabled && Boolean(selectedThread);

  useEffect(() => {
    if (!heldPlayer) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setHeldPlayer(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [heldPlayer]);

  /** Board name for a reservation slot ("German Reich_coop" → "Germany (Co-op)"). */
  const slotLabel = useCallback(
    (slot: string) => {
      if (slot.startsWith("_FILL_")) return prettySlot(slot);
      const coop = slot.match(/^(.*)_coop(?:_(\d+))?$/);
      const base = coop ? coop[1] : slot;
      const nation = nations.find((entry) => entry.slot_key === base);
      const name = nation ? boardDisplayName(scenarioId, nation.tag, nation.name) : base;
      return coop ? `${name} (Co-op${coop[2] ? ` ${coop[2]}` : ""})` : name;
    },
    [nations, scenarioId],
  );

  const sendAssign = useCallback(
    (
      player: HostPlayer,
      fields: Pick<RosterAssignPayload, "kind" | "nation" | "filler_name" | "occupied" | "tag" | "receipt">,
      label: string,
    ) => {
      void host.send(
        {
          action: "roster_assign",
          payload: { thread_id: selectedThread, user_id: player.user_id, force: false, ...fields },
        },
        label,
        fields.nation,
      );
    },
    [host, selectedThread],
  );

  /** A player dropped (or placed) on a nation: assign it, or ask what to do. */
  const handleDropOnNation = useCallback(
    (nation: NationFeatureProps, player: HostPlayer, point: DropPoint) => {
      setHeldPlayer(null);
      const slot = nation.slot_key;
      if (!slot || !selectedThread) return;
      const nationName = boardDisplayName(scenarioId, nation.tag, nation.name);
      // Draft pool players go through the draft (captain's pick / host placement).
      if (isPoolPlayer(player)) {
        const botName = draftBotName(nation);
        if (!botName) failDraft(`${player.name}: ${nationName} isn't playable in this game.`);
        else handleDraftDrop(player, { kind: "nation", slot: botName, name: nationName });
        return;
      }
      if (!toolsActive) return;
      // Reservations use the bot's names ("Germany"), the map the scenario's ("German Reich").
      const keys = nationMatchKeys(nation.tag, slot, nation.name);
      const occupant = reservations.find((reservation) => keys.has(canonicalName(String(reservation.slot_key))));
      if (occupant && String(occupant.user_id) === player.user_id) return;
      // Casino games: a filler dropped on a taken nation swaps out its player
      // (the host picks: keep the old player's receipt, or roll their own).
      if (occupant && gameLock?.casino && player.from_slot?.startsWith("_FILL_")) {
        setHostPrompt({
          type: "casino_swap",
          point,
          player,
          occupant: playerFromReservation(occupant),
          slot,
          tag: nation.tag,
          nationName,
        });
        return;
      }
      // Anyone else onto a taken major: its co-op.
      if (occupant && gameLock?.casino && majorTagsFor(scenarioId).has(nation.tag)) {
        sendAssign(
          player,
          { kind: "coop", nation: slot, filler_name: null, occupied: null, tag: nation.tag },
          `${player.name} → ${nationName} co-op`,
        );
        return;
      }
      if (!occupant || gameLock?.casino) {
        sendAssign(
          player,
          { kind: "nation", nation: slot, filler_name: null, occupied: null, tag: nation.tag },
          `${player.name} → ${nationName}`,
        );
        return;
      }
      setHostPrompt({
        type: "occupied",
        point,
        player,
        occupant: playerFromReservation(occupant),
        slot,
        tag: nation.tag,
        nationName,
        allowCoop: majorTagsFor(scenarioId).has(nation.tag),
      });
    },
    [reservations, scenarioId, selectedThread, sendAssign, isPoolPlayer, handleDraftDrop, toolsActive, draftBotName, failDraft, gameLock?.casino],
  );

  // Casino games: a roll, or extra rolls, for a player (the bot DMs them the Casino link).
  const sendCasinoGrant = useCallback(
    (player: HostPlayer, action: "casino_roll" | "casino_extra", rooms: string[], count: number) => {
      if (!selectedThread) return;
      void host.send(
        { action, payload: { thread_id: selectedThread, user_id: player.user_id, rooms, count, force: false } },
        action === "casino_roll" ? `${player.name}: a Casino roll` : `${player.name}: ${count} extra roll${count === 1 ? "" : "s"}`,
        player.from_slot ?? null,
      );
    },
    [host, selectedThread],
  );

  const handlePlaceHeld = useCallback(
    (nation: NationFeatureProps, point: DropPoint) => {
      if (heldPlayer) handleDropOnNation(nation, heldPlayer, point);
    },
    [heldPlayer, handleDropOnNation],
  );

  const handleRemoveRequest = useCallback((player: HostPlayer, point: DropPoint) => {
    setHeldPlayer(null);
    if (player.from_slot) setHostPrompt({ type: "remove", point, player });
  }, []);

  const handleFillerRequest = useCallback(
    (player: HostPlayer, point: DropPoint) => {
      setHeldPlayer(null);
      if (isPoolPlayer(player)) {
        handleDraftDrop(player, { kind: "filler" });
        return;
      }
      setHostPrompt({ type: "filler", point, player });
    },
    [isPoolPlayer, handleDraftDrop],
  );

  const handlePromptChoice = (choice: HostPromptChoice) => {
    const prompt = hostPrompt;
    setHostPrompt(null);
    if (!prompt) return;
    if (prompt.type === "remove") {
      void host.send(
        { action: "roster_remove", payload: { thread_id: selectedThread, user_id: prompt.player.user_id } },
        `Remove ${prompt.player.name}`,
        prompt.player.from_slot,
      );
      return;
    }
    if (prompt.type === "filler" && choice.kind === "filler") {
      sendAssign(
        prompt.player,
        { kind: "filler", nation: null, filler_name: choice.name, occupied: null },
        `${prompt.player.name} → filler “${choice.name}”`,
      );
      return;
    }
    if (prompt.type === "casino_swap" && choice.kind === "casino_swap") {
      const { player, occupant, slot, nationName, tag } = prompt;
      sendAssign(
        player,
        { kind: "nation", nation: slot, filler_name: null, occupied: choice.occupied, tag, receipt: choice.receipt },
        `${player.name} ${choice.occupied === "swap" ? "⇄" : "replaces"} ${occupant.name} on ${nationName} (${
          choice.receipt === "keep" ? `keeps ${occupant.name}'s receipt` : "rolls their own"
        })`,
      );
      return;
    }
    if (prompt.type !== "occupied") return;
    const { player, occupant, slot, nationName, tag } = prompt;
    if (choice.kind === "coop") {
      sendAssign(player, { kind: "coop", nation: slot, filler_name: null, occupied: null, tag }, `${player.name} → ${nationName} co-op`);
    } else if (choice.kind === "swap") {
      sendAssign(player, { kind: "nation", nation: slot, filler_name: null, occupied: "swap", tag }, `${player.name} ⇄ ${occupant.name}`);
    } else if (choice.kind === "replace") {
      sendAssign(
        player,
        { kind: "nation", nation: slot, filler_name: null, occupied: "replace", tag },
        `${player.name} replaces ${occupant.name} on ${nationName}`,
      );
    }
  };

  // Nations with a lock / unlock still with the bot (the Host Tool's Lock button waits on it).
  const lockBusySlots = useMemo(
    () =>
      host.actions
        .filter((action) => action.state === "pending" && action.payload.action === "game_access" && action.targetSlot)
        .map((action) => action.targetSlot as string),
    [host.actions],
  );
  const pendingSlots = useMemo(
    () =>
      new Set(
        host.actions
          .filter((action) => action.state === "pending" && action.targetSlot)
          .map((action) => action.targetSlot as string),
      ),
    [host.actions],
  );

  // Full host tools (Host Tool on), or — in a draft game — only the drop
  // targets for pool players (the captain on the clock or the host).
  /** Host Tool: lock / unlock the selected nation (the Games page's nation locks; VIPs may be let through). */
  const handleNationLock = useCallback(
    (nation: NationFeatureProps, lock: boolean, vipExempt: boolean) => {
      const slot = nation.slot_key;
      if (!slot || !selectedThread) return;
      const name = boardDisplayName(scenarioId, nation.tag, nation.name);
      void host.send(
        {
          action: "game_access",
          payload: lock
            ? { thread_id: selectedThread, op: "nation_lock", nation: slot, vip_exempt: vipExempt }
            : { thread_id: selectedThread, op: "nation_unlock", nation: slot },
        },
        lock ? `Lock ${name}${vipExempt ? " (VIPs can reserve)" : ""}` : `Unlock ${name}`,
        slot,
      );
    },
    [host, selectedThread, scenarioId],
  );
  const mapHostTools = useMemo(
    () =>
      toolsActive
        ? {
            heldPlayer,
            onDropPlayer: handleDropOnNation,
            onPlaceHeld: handlePlaceHeld,
            dragAvatars: true,
            onNationLock: handleNationLock,
            lockBusySlots,
          }
        : draftCanDrag
          ? { heldPlayer: null, onDropPlayer: handleDropOnNation, onPlaceHeld: () => {}, dragAvatars: false }
          : null,
    [toolsActive, draftCanDrag, heldPlayer, handleDropOnNation, handlePlaceHeld, handleNationLock, lockBusySlots],
  );
  const drawerHostTools = useMemo(
    () =>
      toolsActive
        ? {
            heldPlayer,
            pendingSlots,
            onDropPlayer: handleDropOnNation,
            onPlaceHeld: handlePlaceHeld,
            onPickUp: setHeldPlayer,
            onRemove: handleRemoveRequest,
            manage: true,
          }
        : draftCanDrag
          ? {
              heldPlayer: null,
              pendingSlots: new Set<string>(),
              onDropPlayer: handleDropOnNation,
              onPlaceHeld: () => {},
              onPickUp: () => {},
              onRemove: () => {},
              manage: false,
            }
          : null,
    [toolsActive, draftCanDrag, heldPlayer, pendingSlots, handleDropOnNation, handlePlaceHeld, handleRemoveRequest],
  );

  const activeGame =
    games.find((game) => game.thread_id === selectedThread) ?? null;
  // House of Secrets: this game's map is closed to the viewer until the host
  // starts it (lib/sealedMap.ts; the server refuses its reservations too).
  const mapClosed = Boolean(activeGame?.sealed_map);
  const mapThread = mapClosed ? "" : selectedThread;
  // All of the game is here: its map's nations, who has which, and its locks.
  const opened = lobbyLoaded === mapThread && nationsMap === scenarioOf(scenarioId).mapUrl;
  const opening = gamesList === "loading" || (gamesList === "ready" && !pickGame && !accessDenied && !mapClosed && !opened);
  // Casino games: the host, its co-hosts and Host Management can open players' receipts.
  const receiptGame =
    gameLock?.casino &&
    selectedThread &&
    authUser &&
    (String(activeGame?.host_id ?? "") === authUser.discord_id || gameLock.co_hosts?.includes(authUser.discord_id) || host.isStaff)
      ? selectedThread
      : null;
  // Wanted games (docs/wanted-system.md): the bounties panel and each row's ★.
  const wantedRosterKey = useMemo(
    () => reservations.map((reservation) => `${reservation.slot_key}:${reservation.user_id}`).sort().join("|"),
    [reservations],
  );
  const wantedGame = Boolean(activeGame?.wanted && mapThread);
  const wantedBoard = useWantedBoard(wantedGame ? mapThread : null, wantedRosterKey);
  const wantedRatings = useWantedRatings(wantedBoard);
  // Most Wanted (panel or header): select the nation and show it on the map.
  const focusWantedNation = useCallback(
    (name: string) => {
      const key = canonicalName(name);
      const nation = nations.find((entry) => nationMatchKeys(entry.tag, entry.slot_key ?? "", entry.name).has(key));
      if (!nation) return;
      handleSelectNation(nation);
      handleFocusNation(nation.tag);
    },
    [nations, handleSelectNation, handleFocusNation],
  );
  const lobbyName = activeGame?.thread_name?.trim() || "GameMaster · HOI4";
  const sessionTime = formatSessionTime(activeGame?.start_timestamp) || "Start time to be announced";

  // What the guided tours need to know (docs/tutorial.md).
  useTutorialFacts({
    loggedIn: authUser !== null,
    isHost: host.isHost,
    isStaff: Boolean(host.isStaff),
    hasGame: Boolean(selectedThread),
    nationSelected: selected !== null,
    hasReservation: myReservation !== null,
    ironLegionRequired: Boolean(gameLock?.ironlegion),
    draftOpen: Boolean(draft),
    gameRunning: gameStarted,
    hostToolOn: toolsActive,
    helpLeft: true,
    helpTop: true,
    helpBesideLeftPanel: rosterOpen !== false,
  });

  // Nickname modal: only when authenticated AND the profile is known (a null
  // profile means the database is unreachable — don't nag in that case).
  const showNicknameModal =
    authUser !== null &&
    profile !== undefined &&
    profile !== null &&
    !profile.ingame_nickname &&
    !nicknameDismissed;

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#0f1d21]">
      {/* Map fills the full viewport edge-to-edge. Only once it's known which map: it used to load Vanilla's first. */}
      {gamesList === "ready" && (
        <MapViewer
          scenarioId={scenarioId}
          games={games}
          selectedThread={mapThread}
          selected={selected}
          onSelectNation={handleSelectNation}
          drawerMinimized={drawerMinimized}
          onToggleDrawer={handleToggleDrawer}
          onCloseDrawer={handleCloseDrawer}
          authUser={authUser}
          onNationsChange={handleNationsChange}
          onReservationsChange={handleReservationsChange}
          onGameLockChange={handleGameLockChange}
          onLobbyLoaded={setLobbyLoaded}
          onMapFailed={() => setMapFailed(true)}
          focusRequest={focusRequest}
          hostTools={mapHostTools}
          reservationsNonce={reservationsNonce}
          viewerIsHost={host.isHost}
          receiptGame={receiptGame}
          onJoinDraft={openJoin}
          hostLockedTags={hostLockedTags}
          viewerVip={viewerVip}
        />
      )}

      {/* Left slide-out reservation board (below the top bar). */}
      <ReservationDrawer
        open={rosterOpen}
        onToggle={() => setRosterOpen((current) => !(current ?? window.matchMedia("(min-width: 640px)").matches))}
        nations={nations}
        reservations={reservations}
        selected={selected}
        selectedThread={mapThread}
        scenarioId={scenarioId}
        authUser={authUser}
        hostId={activeGame?.host_id ?? null}
        gameLock={gameLock}
        onSelectNation={handleSelectNation}
        onFocusNation={handleFocusNation}
        hostTools={drawerHostTools}
        viewerIsHost={host.isHost}
        receiptGame={receiptGame}
        onHostLockedChange={setHostLockedTags}
        wantedRatings={wantedRatings}
        wantedPanel={
          wantedBoard ? (
            <MostWantedPanel board={wantedBoard} onFocus={focusWantedNation} />
          ) : null
        }
        draftPanel={
          draft ? (
            <DraftPanel
              draft={draft}
              viewer={draftViewer}
              myUserId={myDraftId}
              reservations={reservations}
              request={draftRequest}
              canDrag={draftCanDrag}
              onJoin={openJoin}
              onPlace={(entry) => {
                resetDraft();
                setPickTarget(entry);
              }}
              onDropFiller={(player) => handleFillerRequest(player, { x: 0, y: 0 })}
              onRemove={(entry) => sendDraft({ action: "remove", user_id: entry.user_id })}
              onStart={() => sendDraft({ action: "start" })}
              onFinish={() => sendDraft({ action: "finish" })}
            />
          ) : null
        }
      />

      {draft && joinOpen && (
        <DraftJoinModal
          key={selectedThread}
          draft={draft}
          lobbyName={lobbyName}
          loggedIn={Boolean(myDraftId)}
          loginHref={`/api/auth/login?next=${encodeURIComponent(`/map?game=${selectedThread}`)}`}
          myEntry={myDraftEntry}
          myNote={draftViewer?.my_note ?? null}
          mySlot={myReservation ? slotLabel(myReservation.slot_key) : null}
          request={draftRequest}
          onSubmit={(choice: DraftChoice, note: string) => sendDraft({ action: "join", preference: choice, note })}
          onLeave={() => sendDraft({ action: "leave" })}
          onClose={() => setJoinOpen(false)}
        />
      )}
      {draft && pickTarget && (
        <DraftPickDialog
          draft={draft}
          entry={pickTarget}
          note={draftViewer?.notes?.[pickTarget.user_id] ?? null}
          placer={draftPlacer}
          reserved={reservedSlots}
          locked={lockedNations}
          busy={draftRequest.busy}
          onConfirm={(slot: DraftSlot, action) => {
            const target = pickTarget;
            setPickTarget(null);
            sendDraft({ action, user_id: target.user_id, slot: slot.key });
          }}
          onClose={() => setPickTarget(null)}
        />
      )}

      {/* On even without a game, so the button never seems to do nothing (the panel says why). */}
      {host.enabled && (
        <HostToolsPanel
          lobbyName={activeGame?.game_started ? `🔴 In progress · ${lobbyName}` : lobbyName}
          games={games}
          selectedThread={selectedThread}
          onSelectThread={(threadId) => {
            setSelectedThread(threadId);
            setHeldPlayer(null);
          }}
          reservations={reservations}
          heldPlayer={heldPlayer}
          actions={host.actions}
          demo={host.demo}
          notify={host.notify}
          onNotifyChange={host.setNotify}
          keep={host.keep}
          onKeepChange={host.setKeep}
          onPickUp={setHeldPlayer}
          onFiller={handleFillerRequest}
          onRemove={handleRemoveRequest}
          onConfirm={host.confirm}
          onDismiss={host.dismiss}
          slotLabel={slotLabel}
          casino={gameLock === null ? undefined : gameLock.casino ? { rooms: gameLock.casino_rooms ?? [], nationRoll: gameLock.casino_nation_roll !== false } : null}
          onCasinoGrant={sendCasinoGrant}
          onClose={() => {
            host.setEnabled(false);
            setHeldPlayer(null);
          }}
        />
      )}

      {hostPrompt && (
        <HostPrompt
          request={hostPrompt}
          slotLabel={slotLabel}
          notify={host.notify}
          onChoose={handlePromptChoice}
          onCancel={() => setHostPrompt(null)}
        />
      )}

      {/* Nickname onboarding (after Discord login, before first claim). */}
      <NicknameModal
        open={showNicknameModal}
        busy={nicknameBusy}
        error={nicknameError}
        onSave={(nickname) => {
          void handleSaveNickname(nickname);
        }}
        onDismiss={() => setNicknameDismissed(true)}
      />

      {/* The top bar sits over the top of the map (56px; 96px on phones with the game strip). */}
      <TopBar
        lobbyName={lobbyName}
        scenarioName={scenarioOf(scenarioId).label}
        sessionTime={sessionTime}
        inProgress={Boolean(activeGame?.game_started)}
        resources={resources}
        noGame={!selectedThread}
        skin={wantedGame ? <WantedTopBar board={wantedBoard} onFocus={focusWantedNation} /> : null}
        extraRight={wantedGame ? <WantedMusic /> : null}
        hostTools={
          host.isHost
            ? {
                enabled: host.enabled,
                isStaff: host.isStaff,
                onToggle: () => {
                  host.setEnabled(!host.enabled);
                  setHeldPlayer(null);
                },
              }
            : null
        }
      />

      {/* House of Secrets: the map opens when the host starts the game. */}
      {mapClosed && !accessDenied && (
        <div className="absolute inset-0 z-[4000] flex items-center justify-center bg-ink-950/90 p-4 backdrop-blur-sm">
          <div role="alert" className="gm-plate w-full max-w-md bg-ink-950 p-6 text-center [--cut:14px]">
            <p className="text-4xl" aria-hidden>
              🗝️
            </p>
            <h1 className="gm-title mt-2 text-[28px]">House of Secrets</h1>
            <p className="mt-3 text-sm text-ink-300">
              This game&apos;s map stays closed until the host starts the game: nobody knows their nation yet, you included.
            </p>
            <p className="mt-2 text-xs text-ink-400">
              Your sealed receipt, and Emergency Unreserve if you can&apos;t play, are on the game&apos;s Casino page.
            </p>
            <div className="mt-5 flex flex-col items-center gap-2">
              <Link href={`/casino/${encodeURIComponent(selectedThread)}`} className="gm-btn gm-btn-primary inline-flex h-11 px-6">
                Open the Casino page
              </Link>
              {/* The rules and mods are public: players need them before the start. */}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setClosedDialog("rules")}
                  aria-haspopup="dialog"
                  className="gm-btn gm-btn-secondary inline-flex h-10 px-4 text-sm"
                >
                  <ScrollText aria-hidden /> Rules
                </button>
                <button
                  type="button"
                  onClick={() => setClosedDialog("mods")}
                  aria-haspopup="dialog"
                  className="gm-btn gm-btn-secondary inline-flex h-10 px-4 text-sm"
                >
                  <Puzzle aria-hidden /> Mods
                </button>
              </div>
              {games
                .filter((game) => game.thread_id !== selectedThread && !game.sealed_map)
                .slice(0, 3)
                .map((game) => (
                  <button
                    key={game.thread_id}
                    type="button"
                    onClick={() => setSelectedThread(game.thread_id)}
                    className="gm-btn gm-btn-secondary inline-flex h-10 max-w-full px-5 text-sm"
                  >
                    <span className="truncate">See {game.thread_name?.trim() || "another game"}</span>
                  </button>
                ))}
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="mt-1 text-xs text-ink-400 underline-offset-2 hover:text-ink-200 hover:underline"
              >
                Has the host started it? Check again
              </button>
            </div>
          </div>
          {closedDialog && (
            <ResourceLinksDialog
              key={`${closedDialog}-${resources ? resources[closedDialog].length : "loading"}`}
              kind={closedDialog}
              entries={resources?.[closedDialog] ?? []}
              loading={!resources}
              noGame={false}
              onClose={() => setClosedDialog(null)}
            />
          )}
        </div>
      )}

      {opening && !mapFailed && <GameOpening key={listAsked} name={selectedGame?.thread_name?.trim() || null} justPosted={awaitingPost && !selectedGame} />}
      {gamesList === "failed" && (
        <OpeningFailed
          what="games"
          guild={linkedGuild}
          onRetry={() => {
            setGamesList("loading");
            setListAsked((count) => count + 1);
          }}
        />
      )}
      {opening && mapFailed && <OpeningFailed what="map" guild={linkedGuild} onRetry={() => window.location.reload()} />}
      {pickGame && <GamePicker choose={pickGame.choose} games={pickGame.games} guild={linkedGuild} />}

      {/* A shared link for someone who can't see this game: say why, and nothing else. */}
      {accessDenied && (
        <div className="absolute inset-0 z-[4000] flex items-center justify-center bg-ink-950/90 p-4 backdrop-blur-sm">
          <div role="alert" className="gm-plate w-full max-w-md bg-ink-950 p-6 text-center [--cut:14px]">
            <h1 className="gm-title text-[28px]">
              {accessDenied.reason === "login" ? "Log in to see this game" : "Members only"}
            </h1>
            <p className="mt-3 text-sm text-ink-300">{accessDenied.message}</p>
            {accessDenied.reason === "login" ? (
              <a
                href={`/api/auth/login?next=${encodeURIComponent(
                  typeof window === "undefined" ? "/map" : window.location.pathname + window.location.search,
                )}`}
                className="gm-btn gm-btn-primary mt-5 inline-flex h-11 px-6"
              >
                Log in with Discord
              </a>
            ) : (
              <Link href="/" className="gm-btn gm-btn-secondary mt-5 inline-flex h-11 px-6">
                Back to GameMaster
              </Link>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
