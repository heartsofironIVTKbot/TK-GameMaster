"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { Lock, MousePointerClick } from "lucide-react";
import NationLockPanel from "@/components/live/NationLockPanel";
import L from "leaflet";
import { GeoJSON, MapContainer, useMap } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import { orientGeometryForClockwiseTravel, simplifyGeometryLossless } from "./nationGeometry";
import { attachSmoothWheelZoom } from "./smoothWheelZoom";
import { attachSmoothKeyboardPan } from "./smoothKeyboardPan";
import {
  DRAW_PADDING,
  NationHighlightController,
  type HighlightState,
  type HoverTarget,
} from "./nationHighlights";
import CountryDetailsDrawer from "./CountryDetailsDrawer";
import HotJoinBar from "./HotJoinBar";
import { prettySlot, reservationName } from "./live/hostTypes";
import EmergencyUnreserveDialog from "./casino/EmergencyUnreserve";
import CapitalAvatars, { type CapitalAvatarEntry } from "./CapitalAvatars";
import PlayerProfilePopover, { reservationBadges } from "./PlayerProfilePopover";
import {
  isPlayerDrag,
  readDragPlayer,
  type DropPoint,
  type HostPlayer,
} from "./live/hostTypes";
import mapCapitalsData from "@/data/mapCapitals.json";
import { boardDisplayName, canonicalName, classifyRegions, majorTagsFor, nationMatchKeys } from "@/data/nationCategories";
import { NORMAL_WATER, landFill, paintNations } from "@/lib/nationColors";
import { matchNations } from "@/lib/nationMatch";
import { isDone, notYetSaved, slotsOf, withChange, type PendingChange } from "@/lib/pendingChange";
import { reservationLookup } from "@/lib/reservationMatch";
import { versionedMapUrl } from "@/lib/mapVersion";
import { fetchLobby, parseLobby } from "./live/lobby";
import { useLiveLobby, useShareSelection } from "./live/useLiveLobby";
import { useCoopRequests } from "./live/useCoopRequests";
import LiveSelectionLabels, { type LiveSelectionLabel } from "./live/LiveSelectionLabels";
import { useTutorialActions } from "./tutorial/TutorialProvider";
import { DEFAULT_SCENARIO, scenarioOf, type ScenarioId } from "@/data/scenarioData";
import { useScenarioNations } from "@/data/scenarioNations";
import type {
  AuthUser,
  GameLobby,
  LobbyGameLock,
  LobbyReservation,
  NationFeatureCollection,
  NationFeatureProps,
  RosterNation,
  SelectionKind,
} from "@/lib/types";

interface MapViewerProps {
  /** Active scenario id; selects the GeoJSON + the drawer's data lookup. */
  scenarioId?: ScenarioId;
  className?: string;
  /** Active lobbies + the selected one — hoisted to the page so the top bar
      and the reservation picker share the same live game info. */
  games: GameLobby[];
  selectedThread: string;
  /** Currently inspected nation — hoisted so the top bar can render the
      selection chip + drawer minimize/close controls above the drawer. */
  selected: NationFeatureProps | null;
  onSelectNation: (nation: NationFeatureProps | null) => void;
  /** Whether the country drawer is collapsed (top bar arrow toggles it). */
  drawerMinimized: boolean;
  /** Toggle the drawer collapse state (owned by the page). */
  onToggleDrawer: () => void;
  /** Close the nation panel (clears the selection). */
  onCloseDrawer: () => void;
  /** Authenticated user, hoisted to the page (drives the nickname modal + the
      reservation roster). Falls back to null (anonymous) when not logged in. */
  authUser?: AuthUser | null;
  /** Reports the deduped nation list (one per tag) upward for the roster, and the map file it is of. */
  onNationsChange?: (nations: RosterNation[], mapUrl: string) => void;
  /** Reports live lobby reservations upward for the roster drawer. */
  /** `saved`: without the viewer's own click that is still being saved. */
  onReservationsChange?: (reservations: LobbyReservation[], saved: LobbyReservation[]) => void;
  /** Reports the active lobby's host lock state (Locked Nations section). */
  onGameLockChange?: (lock: LobbyGameLock | null) => void;
  /** This game's reservations and locks have arrived (the page's loading screen waits for them). */
  onLobbyLoaded?: (threadId: string) => void;
  /** The map's drawing couldn't be loaded, also after trying again. */
  onMapFailed?: () => void;
  /** Imperative camera request: pan/zoom to this nation tag (roster click). */
  focusRequest?: { tag: string; nonce: number } | null;
  /** Live map host tools: drop players onto nations (null when off). */
  hostTools?: MapHostTools | null;
  /** Bump to reload the lobby's reservations right away (after host edits). */
  reservationsNonce?: number;
  /** The viewer is a host: avatar profile cards offer "View portfolio". */
  viewerIsHost?: boolean;
  /** Casino game, viewed by its host / a co-host / staff: avatar cards offer "View receipt" (the game's key). */
  receiptGame?: string | null;
  /** Draft games: open the "join the draft" pop-up (nations aren't reserved directly). */
  onJoinDraft?: () => void;
  /** Nations the host locked (the roster's "Locked Nations"): greyed out like taken ones. */
  hostLockedTags?: string[];
  /** The viewer is a VIP on this game's server: nations locked "except VIPs" stay reservable. */
  viewerVip?: boolean;
  /** Only looking around (/explore): picking a nation holds nothing and starts no countdown. */
  browse?: boolean;
}

/** Capital marker positions per map (scripts/build_capitals.py). */
const MAP_CAPITALS: Record<string, Record<string, number[]>> = mapCapitalsData;

/** "/maps/road_to_56.geojson" → "road_to_56". */
function mapNameOf(url: string): string {
  return url.replace(/[?#].*$/, "").replace(/^.*\//, "").replace(/\.geojson$/, "");
}

const NO_CAPITALS: Record<string, number[]> = {};

/** Capital positions ([x, y] in map pixels) of one map's nations. */
export function useCapitals(scenarioId: ScenarioId): Record<string, number[]> {
  const own = useScenarioNations(scenarioId)?.capitals;
  return own ?? MAP_CAPITALS[mapNameOf(scenarioOf(scenarioId).mapUrl)] ?? NO_CAPITALS;
}

/** What the map needs from the page's host tools. */
export interface MapHostTools {
  /** Click-to-place: a nation click places this player instead of selecting. */
  heldPlayer: HostPlayer | null;
  onDropPlayer: (nation: NationFeatureProps, player: HostPlayer, point: DropPoint) => void;
  onPlaceHeld: (nation: NationFeatureProps, point: DropPoint) => void;
  /** Reserved players' avatars can be dragged (full Host Tool; off when only
   *  draft pool players are being dropped). */
  dragAvatars: boolean;
  /** Full Host Tool: lock / unlock the selected nation (VIPs may be let through). */
  onNationLock?: (nation: NationFeatureProps, lock: boolean, vipExempt: boolean) => void;
  /** Nations (slot keys) whose lock / unlock is still with the bot. */
  lockBusySlots?: string[];
}

// The base layer is static: nation color + a thin dark border. All dynamic
// states (hover/pending/self/locked/coop) live in nationHighlights.ts overlays.
/** No colours but the map file's own. */
const AS_IS: ReadonlyMap<string, string> = new Map();
const DEFAULT_FILL = "#374151";
const DEFAULT_STROKE = "#101827";
// Default zoom ceiling (about one level above the height-filling zoom on
// typical screens): enough magnification for dense European states
// (Luxembourg, Danzig, Liechtenstein) without reaching the high-zoom vector
// clipping breakage. MapSetup raises it dynamically when a tall viewport
// needs a higher fill zoom, so the world always touches the viewport edges.
export const MAX_ZOOM = 2;
// Fastest a flick may glide (px/s). Leaflet's default is no limit, so a quick
// flick when zoomed in could throw the view thousands of px — past the area
// the SVG renderer has drawn around it — and the map blinked out until the
// glide ended. ~1500 px/s glides about 330 px at the default deceleration.
export const INERTIA_MAX_SPEED = 1500;
// Authentic HOI4 tactical map ocean blue (also the map background).
/** The sea behind the nations: teal-black. */
export const OCEAN = NORMAL_WATER;
// Hover debounce: the highlight only applies once the cursor has rested on a
// nation this long, so fast sweeps across dense regions don't flash.
const HOVER_DEBOUNCE_MS = 100;
// Keep lobby reservations live (the bot syncs web reservations every ~10s).
// While the live connection (/api/live) is up, changes are pushed and the
// poll is only a slow safety net.
const RESERVATION_POLL_MS = 8000;
/** The first lobby didn't come: ask again after this long, plus up to as much again so that not everyone asks at once. */
const FIRST_LOBBY_RETRY_MS = 2000;
/** The live connection waits this long at most for the first lobby (then it brings one itself). */
const FIRST_LOBBY_HEAD_START_MS = 3000;
/** A reservation that hangs this long counts as lost: longer than the server ever takes, also when the
 * player waits in line for a busy game up to three times, so its own answer comes first. */
const SAVE_TIMEOUT_MS = 120_000;
/** A double click ends within this: until then the next button doesn't take over from the one just clicked. */
const DOUBLE_CLICK_MS = 500;
/** After a refusal the map looks at the lobby again, but the player doesn't wait longer than this for it. */
const LOST_ANSWER_MS = 3000;
/** After a save the live connection brings the new lobby within this. If it doesn't, the map asks for it. */
const PUSH_MS = 400;
/** The map's drawing didn't come: how long to wait before each further try. */
const MAP_RETRY_MS = [1500, 4000];
/** With live updates on (they also reconnect by themselves when they go quiet). */
const RESERVATION_SAFETY_POLL_MS = 300_000;
// SVG renderer drawn one screen past each edge (DRAW_PADDING, shared with the
// highlight layers). The highlight controller redraws it ahead during a long
// drag, so the view never runs off the drawn area. Created per component
// instance (never shared across mounts): a renderer belongs to one map.
export function createPaddedRenderer(): L.SVG {
  return L.svg({ padding: DRAW_PADDING }) as L.SVG;
}

/** Human-readable owner label for the locked/unreserve CTA. */
function ownerLabelText(ownerLabel: string | null): string {
  if (!ownerLabel) return "another player";
  return ownerLabel.startsWith("Discord user ") ? ownerLabel : `@${ownerLabel}`;
}

// Pixel-space extent of the map world, computed from the loaded GeoJSON.
// The map plumbing below is exported for the host lock map
// (components/schedule/HostLockMap.tsx), which renders the same worlds.
export interface PixelWorld {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  /** Where to open it, when that isn't the middle. */
  openAt?: [number, number];
}

/**
 * Saved viewport, expressed in world-relative fractions so it survives
 * scenario switches between differently-scaled map worlds (vanilla's mapchart
 * extent vs Road to 56's full game raster). Fractions map the same geographic
 * spot across both worlds, so switching scenarios no longer jumps the camera
 * to the Pacific.
 */
export interface ViewIntent {
  /** Horizontal center as a fraction of the world width (wrapped 0..1). */
  cxFrac: number;
  /** Vertical center as a fraction of the world height (clamped 0..1). */
  cyFrac: number;
  /** Zoom levels above the height/width-filling zoom. */
  zoomOffset: number;
  /** The world it was in. A place on Earth means nothing on another one. */
  world?: string;
}

export function computePixelWorld(collection: NationFeatureCollection): PixelWorld {
  // Game-derived maps (build_state_map_svg.py) declare the full world
  // rectangle explicitly so the ocean fills the viewport; mapchart-based
  // maps fall back to the land extent.
  if (collection.world_bounds) {
    const [minX, minY, maxX, maxY] = collection.world_bounds;
    return { minX, minY, maxX, maxY, openAt: collection.open_at };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const feature of collection.features) {
    const geometry = feature.geometry;
    const polygons =
      geometry.type === "Polygon"
        ? [geometry.coordinates]
        : geometry.coordinates;
    for (const polygon of polygons) {
      for (const ring of polygon) {
        for (const [x, y] of ring) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
  }
  return { minX, minY, maxX, maxY };
}

/**
 * CRS for the pixel-space world with horizontal wrapping enabled.
 *
 * The GeoJSON uses L.CRS.Simple pixel coordinates (y-up, x in
 * [minX, maxX]). Extending CRS.Simple with a ``wrapLng`` range equal to the
 * world's pixel width makes ``worldCopyJump`` wrap at exactly the map's own
 * left/right edges — true infinite 360° horizontal scrolling without any
 * lat/lng reprojection or aspect distortion.
 */
export function createWorldCrs(world: PixelWorld): L.CRS {
  const base = L.CRS.Simple as L.CRS & { projection: L.Projection };
  return L.extend({}, base, {
    // CRS.Simple is `infinite`, which makes getProjectedBounds() return null
    // — and worldCopyJump's load hook calls getPixelWorldBounds().getSize(),
    // crashing on null. A finite projection bounds fixes it and makes the
    // wrap width equal to the world's pixel width.
    infinite: false,
    wrapLng: [world.minX, world.maxX],
    projection: L.extend({}, base.projection, {
      bounds: L.bounds(
        L.point(world.minX, world.minY),
        L.point(world.maxX, world.maxY),
      ),
    }),
  }) as L.CRS;
}

function shiftGeometryX(
  geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon,
  offset: number,
): GeoJSON.Polygon | GeoJSON.MultiPolygon {
  const shiftRing = (ring: number[][]) =>
    ring.map(([x, y]) => [x + offset, y] as number[]);
  if (geometry.type === "Polygon") {
    return {
      type: "Polygon",
      coordinates: geometry.coordinates.map(shiftRing),
    };
  }
  return {
    type: "MultiPolygon",
    coordinates: geometry.coordinates.map((polygon) => polygon.map(shiftRing)),
  };
}

/**
 * Duplicate the world into three horizontal copies (left at -width, center
 * as-is, right at +width) so panning across the seam always has geometry
 * under the viewport; ``worldCopyJump`` then re-anchors seamlessly.
 *
 * Ring winding is normalized once here (exterior counter-clockwise, holes
 * clockwise) so the highlight overlays, which mirror the rendered paths, make
 * the pending-selection dash travel clockwise. Fill is unaffected: the map
 * renders with fill-rule evenodd.
 */
export function withWorldCopies(
  collection: NationFeatureCollection,
  world: PixelWorld,
): NationFeatureCollection {
  const width = world.maxX - world.minX;
  const oriented = collection.features.map((feature) => ({
    ...feature,
    // Lossless: drops points in the middle of straight border runs (cheaper redraws).
    geometry: orientGeometryForClockwiseTravel(simplifyGeometryLossless(feature.geometry)),
  }));
  return {
    type: "FeatureCollection",
    ...(collection.water && { water: collection.water }),
    features: [-width, 0, width].flatMap((offset) =>
      oriented.map((feature) => ({
        ...feature,
        geometry: shiftGeometryX(feature.geometry, offset),
      })),
    ),
  };
}

/**
 * Key for a <MapContainer> that survives Next.js keeping pages alive.
 *
 * With cacheComponents, a page you navigate away from stays mounted but
 * hidden (React <Activity>). Hiding runs effect cleanups — react-leaflet's
 * MapContainer then removes its Leaflet map — but showing the page again
 * doesn't build a new one, so every map call crashed ("Cannot read
 * properties of undefined (reading '_leaflet_pos')"), e.g. on Calendar →
 * Edit game → back → Edit again. Bumping the key when the page is hidden
 * makes the map rebuild fresh (at the same viewport) when it's shown again.
 */
export function useMapRemountKey(): number {
  const [generation, setGeneration] = useState(0);
  useLayoutEffect(() => () => setGeneration((value) => value + 1), []);
  return generation;
}

/** The water: what shows where there is no land. A map container keeps the
 * style it was made with, so this sets it. */
export function Water({ color }: { color: string | null | undefined }) {
  const map = useMap();
  useEffect(() => {
    map.getContainer().style.setProperty("background", color ?? OCEAN);
  }, [map, color]);
  return null;
}

/**
 * The zoom at which the world just covers a map of this size (a few pixels more,
 * so rounding never lets an edge show). Leaflet's own getBoundsZoom caps at
 * maxZoom, which left void bars on tall screens.
 */
export function fillZoomOf(size: { x: number; y: number }, world: PixelWorld): number {
  return Math.max(0, Math.log2(Math.max((size.x + 4) / (world.maxX - world.minX), (size.y + 4) / (world.maxY - world.minY))));
}

/**
 * Zoom limits for a map of this size: from the whole world to about a level
 * above it, or MAX_ZOOM. Set directly, because setMinZoom and setMaxZoom start
 * an animated zoom of their own. Returns the floor.
 */
export function limitZoom(map: L.Map, world: PixelWorld): number {
  const fill = fillZoomOf(map.getSize(), world);
  map.options.minZoom = fill;
  map.options.maxZoom = Math.max(MAX_ZOOM, fill + 1);
  return fill;
}

/**
 * Keeps the world covering the map whatever happens to its size after it
 * opened: a window maximized, the browser's own zoom, a phone turned round. The
 * zoom floor follows the new size; a map that was fully zoomed out stays fully
 * zoomed out, any other keeps its place and zoom unless that would show void.
 */
export function useWorldFill(map: L.Map, world: PixelWorld) {
  useEffect(() => {
    const refit = () => {
      const size = map.getSize();
      if (!size.x || !size.y) return;
      const now = map.getZoom();
      const wasOut = now <= map.getMinZoom() + 0.02;
      const center = map.getCenter();
      const fill = limitZoom(map, world);
      const zoom = wasOut ? fill : Math.min(map.getMaxZoom(), Math.max(fill, now));
      if (Math.abs(zoom - now) > 0.0005) map.setView(center, zoom, { animate: false });
      else if (map.options.maxBounds) map.panInsideBounds(map.options.maxBounds as L.LatLngBounds, { animate: false });
    };
    map.on("resize", refit);
    // Leaflet only hears about the window; panels and bars resize the map too.
    const watch = new ResizeObserver(() => map.invalidateSize());
    watch.observe(map.getContainer());
    return () => {
      watch.disconnect();
      map.off("resize", refit);
    };
  }, [map, world]);
}

export function MapSetup({
  world,
  initialViewRef,
  onViewportChange,
}: {
  world: PixelWorld;
  /** Last recorded viewport (kept by MapViewer); applied when a world loads. */
  initialViewRef: RefObject<ViewIntent | null>;
  /** Reports the live viewport so MapViewer can restore it after a switch. */
  onViewportChange?: (view: ViewIntent) => void;
}) {
  const map = useMap();

  useEffect(() => {
    map.whenReady(() => {
      const width = world.maxX - world.minX;
      const height = world.maxY - world.minY;
      // A map built while its page was hidden measured 0×0 — measure again.
      map.invalidateSize({ pan: false });
      const size = map.getSize();
      // The world's top edge lands on the viewport's top edge (and the bottom
      // edge on the bottom) at every load.
      const fillZoom = fillZoomOf(size, world);
      // Raise the zoom ceiling when a tall viewport needs more than the
      // default cap, keeping ~1 level of headroom above the fill.
      map.setMaxZoom(Math.max(MAX_ZOOM, fillZoom + 1));
      // Lock the zoom floor to the fill so zooming out can never reveal
      // void bars above/below the world.
      map.setMinZoom(fillZoom);
      // Vertical panning is hard-clamped to the world extent (no polar
      // void); horizontal panning is unbounded — the world copies plus
      // worldCopyJump make it a seamless infinite 360° scroll.
      map.setMaxBounds([
        [world.minY, -Infinity],
        [world.maxY, Infinity],
      ]);

      // Restore the previous scenario's viewport (world-relative fractions)
      // when one was recorded; otherwise deterministic world-centered load
      // (explicit center+zoom — fitBounds on a full-width wrapped world is
      // ambiguous and could center the view on a wrapped copy, i.e. the
      // Pacific Ocean).
      const intent = initialViewRef?.current ?? null;
      if (intent && intent.world === world.openAt?.join()) {
        const center = L.latLng(
          world.minY + intent.cyFrac * height,
          world.minX + intent.cxFrac * width,
        );
        const zoom = Math.min(
          map.getMaxZoom(),
          Math.max(fillZoom, fillZoom + intent.zoomOffset),
        );
        map.setView(center, zoom, { animate: false });
      } else {
        const [x, y] = world.openAt ?? [world.minX + width / 2, world.minY + height / 2];
        map.setView(L.latLng(y, x), fillZoom, { animate: false });
      }
    });
  }, [map, world, initialViewRef]);

  // Record the live viewport (as world fractions + zoom offset) so a
  // scenario switch can restore it instead of jumping to the world center.
  useEffect(() => {
    if (!onViewportChange) return undefined;
    const report = () => {
      const center = map.getCenter();
      const size = map.getSize();
      const width = world.maxX - world.minX;
      const height = world.maxY - world.minY;
      if (width <= 0 || height <= 0) return;
      const fillZoom = fillZoomOf(size, world);
      let cxFrac = (center.lng - world.minX) / width;
      cxFrac = ((cxFrac % 1) + 1) % 1;
      const cyFrac = Math.min(
        1,
        Math.max(0, (center.lat - world.minY) / height),
      );
      onViewportChange({
        cxFrac,
        cyFrac,
        zoomOffset: map.getZoom() - fillZoom,
        world: world.openAt?.join(),
      });
    };
    map.on("moveend", report);
    map.on("zoomend", report);
    return () => {
      map.off("moveend", report);
      map.off("zoomend", report);
    };
  }, [map, world, onViewportChange]);

  useWorldFill(map, world);
  // Smooth, stepless wheel zoom in place of Leaflet's step-per-notch zoom.
  // It ignores the wheel during a pan (a zoom mid-drag made the pan leap).
  useEffect(() => attachSmoothWheelZoom(map), [map]);
  // Smooth arrow-key panning in place of Leaflet's 80 px steps.
  useEffect(() => attachSmoothKeyboardPan(map), [map]);
  return null;
}

/**
 * Bridges React state to the imperative overlay controller. It owns no DOM: it
 * creates the controller once the base GeoJSON layer exists and feeds it the
 * latest nation states (the controller diffs, so unchanged nations cost nothing).
 */
export function HighlightsBridge({
  geoJsonRef,
  layerKey,
  state,
  onMotionChange,
}: {
  geoJsonRef: RefObject<L.GeoJSON | null>;
  /** Changes when the base layer is rebuilt, so the controller re-indexes it. */
  layerKey: number;
  state: HighlightState;
  onMotionChange: (moving: boolean) => void;
}) {
  const map = useMap();
  const controllerRef = useRef<NationHighlightController | null>(null);
  const stateRef = useRef(state);

  useEffect(() => {
    const layer = geoJsonRef.current;
    if (!layer) return undefined;
    const controller = new NationHighlightController(
      map,
      layer,
      onMotionChange,
    );
    controllerRef.current = controller;
    controller.apply(stateRef.current);
    // Development only: lets a measuring script drive the map and its highlights.
    if (process.env.NODE_ENV === "development") {
      (window as unknown as { __gmMapDebug?: unknown }).__gmMapDebug = { map, controller, state: () => stateRef.current };
    }
    return () => {
      controller.destroy();
      controllerRef.current = null;
    };
  }, [map, geoJsonRef, layerKey, onMotionChange]);

  useEffect(() => {
    stateRef.current = state;
    controllerRef.current?.apply(state);
  }, [state]);

  return null;
}

/**
 * Bounds of a feature's LARGEST polygon (by ring area). Colonial/multi-island
 * nations (New Zealand + Chatham Islands, German East Asia's scattered
 * holdings) span nearly the whole map; fitting to their full bounds would
 * zoom all the way out. The largest ring is the homeland.
 */
function largestPartBounds(
  geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon,
): [[number, number], [number, number]] | null {
  const polygons =
    geometry.type === "Polygon"
      ? [geometry.coordinates]
      : geometry.coordinates;
  let best: [[number, number], [number, number]] | null = null;
  let bestArea = -1;
  for (const polygon of polygons) {
    const ring = polygon[0] ?? [];
    if (ring.length < 3) continue;
    // Shoelace area.
    let area = 0;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let index = 0; index < ring.length; index += 1) {
      const [x1, y1] = ring[index];
      const [x2, y2] = ring[(index + 1) % ring.length];
      area += x1 * y2 - x2 * y1;
      minX = Math.min(minX, x1);
      minY = Math.min(minY, y1);
      maxX = Math.max(maxX, x1);
      maxY = Math.max(maxY, y1);
    }
    if (Math.abs(area) > bestArea) {
      bestArea = Math.abs(area);
      best = [
        [minY, minX],
        [maxY, maxX],
      ];
    }
  }
  return best;
}

/** Bounds of the part of a nation that holds this point (the capital's homeland), or null. */
function partBoundsContaining(
  geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon,
  x: number,
  y: number,
): [[number, number], [number, number]] | null {
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  for (const polygon of polygons) {
    const ring = polygon[0] ?? [];
    if (ring.length < 3) continue;
    // Ray casting on the outer ring.
    let inside = false;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let index = 0, prev = ring.length - 1; index < ring.length; prev = index, index += 1) {
      const [xi, yi] = ring[index];
      const [xj, yj] = ring[prev];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
      minX = Math.min(minX, xi);
      minY = Math.min(minY, yi);
      maxX = Math.max(maxX, xi);
      maxY = Math.max(maxY, yi);
    }
    if (inside) {
      return [
        [minY, minX],
        [maxY, maxX],
      ];
    }
  }
  return null;
}

/**
 * Pans/zooms the camera to a requested nation (roster row click). The page
 * bumps ``nonce`` on every request, so clicking the same nation twice still
 * re-focuses.
 */
export function FocusController({
  request,
  geoJsonRef,
  capitals,
}: {
  /** `covered`: how many pixels of the map lie under panels, so the nation ends up in the middle of what's left. */
  request: { tag: string; nonce: number; covered?: { left: number; right: number; top: number; bottom: number } } | null;
  geoJsonRef: RefObject<L.GeoJSON | null>;
  /** The map's capital positions (useCapitals): the camera centres on the capital. */
  capitals?: Record<string, number[]>;
}) {
  const map = useMap();

  useEffect(() => {
    if (!request) return;
    const layer = geoJsonRef.current;
    if (!layer) return;
    // Three world copies exist per nation (left/center/right); the CENTER
    // copy's geometry sits inside the world rectangle, so fit to it.
    const matches: L.Polygon[] = [];
    for (const child of layer.getLayers()) {
      const polygon = child as L.Polygon;
      const feature = polygon.feature as
        | GeoJSON.Feature<GeoJSON.Geometry, NationFeatureProps>
        | undefined;
      if (feature?.properties?.tag === request.tag) matches.push(polygon);
    }
    const polygon = matches.length > 0
      ? matches[Math.floor(matches.length / 2)]
      : null;
    if (!polygon) return;
    const feature = polygon.feature as
      | GeoJSON.Feature<GeoJSON.Geometry, NationFeatureProps>
      | undefined;
    const geometry = feature?.geometry;
    // Colonial/multi-island nations (New Zealand + Chatham Islands, German
    // East Asia) span nearly the whole map — fitting to their FULL bounds
    // would zoom the camera back out to the world view. Fit to the largest
    // part (the homeland) instead. The original smooth fitBounds behaviour
    // and MAX_ZOOM cap are otherwise unchanged.
    const polygonal = geometry && (geometry.type === "Polygon" || geometry.type === "MultiPolygon") ? geometry : null;
    // Centre on the capital, zoomed to the land it's on (mainland France, not
    // French West Africa, which is bigger and pulled the old centre to Africa).
    const capital = capitals?.[request.tag];
    if (capital && capital.length >= 2) {
      const [x, y] = capital;
      const home = (polygonal && (partBoundsContaining(polygonal, x, y) ?? largestPartBounds(polygonal))) || null;
      const bounds = home ? L.latLngBounds(home) : polygon.getBounds();
      const { left, right, top, bottom } = request.covered ?? { left: 0, right: 0, top: 0, bottom: 0 };
      const zoom = Math.min(map.getBoundsZoom(bounds, false, L.point(96 + left + right, 96 + top + bottom)), MAX_ZOOM);
      const middle = map.project(L.latLng(y, x), zoom).add([(right - left) / 2, (bottom - top) / 2]);
      map.setView(map.unproject(middle, zoom), zoom, { animate: true });
      return;
    }
    const partBounds = polygonal ? largestPartBounds(polygonal) : null;
    map.fitBounds(
      partBounds ? L.latLngBounds(partBounds) : polygon.getBounds(),
      {
        padding: [48, 48],
        maxZoom: MAX_ZOOM,
      },
    );
  }, [request, map, geoJsonRef, capitals]);

  return null;
}

/**
 * One roster entry per nation of a loaded (world-copied) map, with its
 * geographic region. The CENTER world copy is used for each nation's
 * centroid: the left/right copies are shifted by ±world-width, which would
 * skew the longitude classification. The Middle East region only exists on
 * the modern-day maps. A custom map says each nation's region itself.
 */
export function buildRosterNations(
  data: NationFeatureCollection,
  world: PixelWorld,
  scenarioId: ScenarioId,
): RosterNation[] {
  const includeMiddleEast = scenarioId.startsWith("modern_");
  const centerX = (world.minX + world.maxX) / 2;
  const candidates = new Map<
    string,
    { props: NationFeatureProps; centroid: { x: number; y: number } }
  >();
  for (const feature of data.features) {
    const props = feature.properties;
    if (!props.slot_key) continue; // void tiles are not nations
    const geometry = feature.geometry;
    if (geometry.type !== "Polygon" && geometry.type !== "MultiPolygon") {
      continue;
    }
    const polygons =
      geometry.type === "Polygon"
        ? [geometry.coordinates]
        : geometry.coordinates;
    let sumX = 0;
    let sumY = 0;
    let count = 0;
    for (const polygon of polygons) {
      for (const [x, y] of polygon[0] ?? []) {
        sumX += x;
        sumY += y;
        count += 1;
      }
    }
    if (count === 0) continue;
    const centroid = { x: sumX / count, y: sumY / count };
    const best = candidates.get(props.tag);
    if (
      !best ||
      Math.abs(centroid.x - centerX) < Math.abs(best.centroid.x - centerX)
    ) {
      candidates.set(props.tag, { props, centroid });
    }
  }
  // Nearest-anchor region classification (projection-independent): the
  // game map crops the poles and colonial tags skew centroids, so raw
  // lon/lat math misclassifies; nearby anchor nations do not.
  const entries = [...candidates.values()].map(
    ({ props, centroid }) => ({
      tag: props.tag,
      slotKey: props.slot_key ?? "",
      name: props.name,
      x: centroid.x,
      y: centroid.y,
      worldWidth: world.maxX - world.minX,
    }),
  );
  const regions = classifyRegions(entries, includeMiddleEast);
  const ownRegions = data.features.some((feature) => feature.properties.region);
  return entries.map((entry) => {
    const candidate = candidates.get(entry.tag);
    return {
      ...(candidate?.props ?? {
        tag: entry.tag,
        name: entry.name,
        slot_key: entry.slotKey,
      }),
      region: ownRegions ? (candidate?.props.region ?? "Other") : (regions.get(entry.tag) ?? "Other"),
    };
  });
}

function sameReservations(
  a: readonly LobbyReservation[],
  b: readonly LobbyReservation[],
): boolean {
  if (a.length !== b.length) return false;
  return a.every(
    (item, index) =>
      item.slot_key === b[index].slot_key &&
      String(item.user_id) === String(b[index].user_id) &&
      (item.username ?? null) === (b[index].username ?? null) &&
      (item.ingame_nickname ?? null) === (b[index].ingame_nickname ?? null) &&
      (item.hoi4_verified ?? null) === (b[index].hoi4_verified ?? null) &&
      (item.host_tier ?? null) === (b[index].host_tier ?? null),
  );
}

/**
 * Interactive map of HOI4 nations rendered from a nation-level GeoJSON
 * FeatureCollection.
 *
 * Coordinates live in the SVG's pixel space with a flipped (y-up) axis, so
 * the map uses a ``CRS.Simple``-derived CRS extended with a ``wrapLng`` range
 * equal to the world's pixel width. The GeoJSON is duplicated into three
 * horizontal world copies (left/center/right) and ``worldCopyJump`` is
 * enabled, giving seamless infinite 360° horizontal scrolling.
 *
 * Each feature is one nation (``{tag, name, slot_key, color}``). The base
 * layer never changes after load; hover, selection and the live lobby
 * reservations are drawn as overlay highlights (see nationHighlights.ts):
 *
 *  1. hover    soft nation-colored glow + raised pop, breathing
 *  2. pending  still yellow glow (selected, still free)
 *  3. self     green neon, pulsing (reserved by you)
 *  4. taken    grey wash (reserved by another player)
 *  5. locked   red neon (clicked a taken minor: no Co-Op possible)
 *  6. co-op    electric blue (clicked a taken major: Co-Op inspection)
 *  7. others   dashed, breathing yellow + name tag: nations other players on
 *              this game's map have selected right now (/api/live)
 */
export default function MapViewer({
  scenarioId = DEFAULT_SCENARIO,
  className,
  games,
  selectedThread,
  selected,
  onSelectNation,
  drawerMinimized,
  onToggleDrawer,
  onCloseDrawer,
  authUser = null,
  onNationsChange,
  onReservationsChange,
  onGameLockChange,
  onLobbyLoaded,
  onMapFailed,
  focusRequest = null,
  hostTools = null,
  reservationsNonce = 0,
  viewerIsHost = false,
  receiptGame = null,
  onJoinDraft,
  hostLockedTags,
  viewerVip = false,
  browse = false,
}: MapViewerProps) {
  const geoJsonUrl = scenarioOf(scenarioId).mapUrl;
  const capitals = useCapitals(scenarioId);
  const [data, setData] = useState<NationFeatureCollection | null>(null);
  // The URL the loaded data belongs to. react-leaflet's GeoJSON never updates
  // its data after creation, so the map only mounts once the CURRENT url's
  // data has arrived (otherwise a TFB->OAK switch would silently keep
  // rendering TFB's shapes — both have 52 nations, so a feature-count key
  // can't tell them apart).
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);
  const [world, setWorld] = useState<PixelWorld | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The nation (and world copy) under the cursor, once the debounce elapsed.
  const [hover, setHover] = useState<HoverTarget | null>(null);

  // Reservation state (the selected nation itself is hoisted to the page;
  // the authenticated user is too, so /api/auth/me is fetched once in the
  // page and shared with the roster drawer).
  /** The viewer's own click, shown right away while the server saves it. */
  const [pending, setPending] = useState<PendingChange | null>(null);
  /** "Do you want to switch from A to B?" for a player who already has a nation. */
  const [switchAsk, setSwitchAsk] = useState<{ from: string; to: string } | null>(null);
  /** Casino games: the Emergency Unreserve pop-up (kept open after the board changes). */
  const [emergency, setEmergency] = useState<{ threadId: string; nation: string } | null>(null);
  const [reserveMessage, setReserveMessage] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);
  /** At the top of the map for a few seconds: how a co-op request went, or a reservation the viewer no longer looks at. */
  const [notice, setNotice] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [lobbyState, setLobbyState] = useState<{
    threadId: string;
    reservations: LobbyReservation[];
    lock: LobbyGameLock | null;
  } | null>(null);

  // One padded SVG renderer per component instance — a renderer instance can
  // only belong to one map, so it must never be shared across remounts.
  const paddedRenderer = useMemo(() => createPaddedRenderer(), []);

  // The base nation layer, read by the highlight controller.
  const geoJsonRef = useRef<L.GeoJSON | null>(null);
  // Pending hover-debounce timer (canceled on mouseout before it fires).
  const hoverTimerRef = useRef<number | null>(null);
  // Last recorded viewport (world fractions + zoom offset): restored on
  // scenario switches so the camera stays put instead of jumping to the
  // world center / Pacific.
  const viewIntentRef = useRef<ViewIntent | null>(null);
  const mapKey = useMapRemountKey();
  // True while the map pans/zooms: NEW hover is blocked (existing hover keeps
  // breathing) so dragging across dense regions never thrashes highlights.
  const movingRef = useRef(false);
  // Host tools: read by the GeoJSON click handler (bound once per layer).
  const hostToolsRef = useRef<MapHostTools | null>(hostTools);
  useEffect(() => {
    hostToolsRef.current = hostTools;
  }, [hostTools]);
  // Nation under a dragged player (highlighted as the drop target).
  const [dropTag, setDropTag] = useState<string | null>(null);
  // Rendered path element → nation, built once per drag (drop hit-testing).
  const pathNationsRef = useRef<WeakMap<Element, NationFeatureProps> | null>(null);

  const clearHoverTimer = useCallback(() => {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
  }, []);

  // Clear any pending hover timer on unmount.
  useEffect(() => clearHoverTimer, [clearHoverTimer]);

  const handleMotionChange = useCallback((moving: boolean) => {
    // Keep the existing hover breathing during pan/zoom; only block NEW hover
    // (via movingRef) so fast sweeps across dense regions don't flash.
    movingRef.current = moving;
  }, []);

  const handleViewportChange = useCallback((view: ViewIntent) => {
    viewIntentRef.current = view;
  }, []);

  // Wrapped pixel-space CRS built from the loaded world extent — enables
  // worldCopyJump at the map's exact left/right edges.
  const crs = useMemo(
    () => (world ? createWorldCrs(world) : L.CRS.Simple),
    [world],
  );

  const mapFailedRef = useRef(onMapFailed);
  useEffect(() => {
    mapFailedRef.current = onMapFailed;
  }, [onMapFailed]);
  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;
    const load = (attempt: number) =>
      fetch(versionedMapUrl(geoJsonUrl))
        .then((response) => {
          if (!response.ok) {
            throw new Error(`Failed to load map: HTTP ${response.status}`);
          }
          return response.json() as Promise<NationFeatureCollection>;
        })
        .then((collection) => {
          if (cancelled) return;
          const pixelWorld = computePixelWorld(collection);
          setWorld(pixelWorld);
          setData(withWorldCopies(collection, pixelWorld));
          setLoadedUrl(geoJsonUrl);
          setError(null);
        })
        .catch((reason: unknown) => {
          if (cancelled) return;
          if (attempt < MAP_RETRY_MS.length) {
            timer = window.setTimeout(() => void load(attempt + 1), MAP_RETRY_MS[attempt]);
            return;
          }
          setError(reason instanceof Error ? reason.message : String(reason));
          mapFailedRef.current?.();
        });
    void load(0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [geoJsonUrl]);

  // Store a lobby's reservations, keeping the previous state object when
  // nothing changed so identical polls don't re-render or re-diff highlights.
  const applyReservations = useCallback(
    (
      threadId: string,
      reservations: LobbyReservation[],
      lock: LobbyGameLock | null,
    ) => {
      lastLobbyRef.current = { threadId, reservations };
      const click = clickRef.current;
      if (click?.change.threadId === threadId && !notYetSaved(reservations, click.change)) click.shown();
      setLobbyState((current) =>
        current?.threadId === threadId &&
        sameReservations(current.reservations, reservations) &&
        current.lock?.lockdown === lock?.lockdown &&
        current.lock?.locked_regions.join("\u0000") ===
          (lock?.locked_regions ?? []).join("\u0000") &&
        (current.lock?.vip_open_regions ?? []).join("\u0000") ===
          (lock?.vip_open_regions ?? []).join("\u0000") &&
        JSON.stringify(current.lock?.nation_layout ?? null) ===
          JSON.stringify(lock?.nation_layout ?? null) &&
        JSON.stringify(current.lock?.nation_colors ?? null) ===
          JSON.stringify(lock?.nation_colors ?? null) &&
        (current.lock?.water ?? null) === (lock?.water ?? null) &&
        (current.lock?.note ?? null) === (lock?.note ?? null) &&
        JSON.stringify(current.lock?.draft ?? null) ===
          JSON.stringify(lock?.draft ?? null)
          ? current
          : { threadId, reservations, lock },
      );
    },
    [],
  );

  // The viewer's click: `shown` once the server's lobby has it.
  const clickRef = useRef<{ change: PendingChange; shown: () => void } | null>(null);
  /** The lobby as it last came. */
  const lastLobbyRef = useRef<{ threadId: string; reservations: LobbyReservation[] } | null>(null);
  // The lobby version this viewer already shows (sent with every poll, so an
  // unchanged lobby costs the server one cheap shared lookup).
  const lobbyVersionRef = useRef<{ threadId: string; version: string } | null>(null);
  // Late replies for a lobby the viewer already switched away from are dropped.
  const selectedThreadRef = useRef(selectedThread);
  useEffect(() => {
    selectedThreadRef.current = selectedThread;
  }, [selectedThread]);
  /** How many lobbies the live connection has brought. */
  const pushesRef = useRef(0);
  const loadLobby = useCallback(
    async (threadId: string): Promise<boolean> => {
      const known = lobbyVersionRef.current?.threadId === threadId ? lobbyVersionRef.current.version : null;
      const pushes = pushesRef.current;
      const fetched = await fetchLobby(threadId, known);
      if (!fetched || threadId !== selectedThreadRef.current) return false;
      // The live connection brought one in the meantime, and brings any newer one: this can only be older.
      if (pushes !== pushesRef.current) return true;
      if (fetched.unchanged) return true;
      lobbyVersionRef.current = fetched.version ? { threadId, version: fetched.version } : null;
      applyReservations(threadId, fetched.reservations, fetched.lock);
      return true;
    },
    [applyReservations],
  );

  const refreshLobbyReservations = useCallback(async () => {
    if (!selectedThread) return;
    await loadLobby(selectedThread);
  }, [selectedThread, loadLobby]);

  // Pushed lobby changes + other players' selections + the viewer count.
  const handleLivePayload = useCallback(
    (payload: unknown) => {
      const threadId = selectedThreadRef.current;
      const parsed = parseLobby(payload);
      if (!threadId || !parsed) return;
      if (parsed.unchanged) {
        if (lobbyVersionRef.current?.threadId === threadId) lobbyVersionRef.current = { threadId, version: parsed.version };
        return;
      }
      pushesRef.current += 1;
      lobbyVersionRef.current = parsed.version ? { threadId, version: parsed.version } : null;
      applyReservations(threadId, parsed.reservations, parsed.lock);
    },
    [applyReservations],
  );
  const knownLobbyVersion = useCallback(
    () => (lobbyVersionRef.current?.threadId === selectedThreadRef.current ? lobbyVersionRef.current.version : null),
    [],
  );
  // It starts once the first lobby is here, so it doesn't send the same one again.
  const [liveThread, setLiveThread] = useState<string | null>(null);
  const live = useLiveLobby(selectedThread && liveThread === selectedThread ? selectedThread : null, handleLivePayload, knownLobbyVersion);

  /** Nation under a viewport point (the base path the pointer is over). */
  const nationAtPoint = useCallback((x: number, y: number): NationFeatureProps | null => {
    const layer = geoJsonRef.current;
    if (!layer) return null;
    if (!pathNationsRef.current) {
      const index = new WeakMap<Element, NationFeatureProps>();
      layer.eachLayer((child) => {
        const path = child as L.Polygon;
        const element = path.getElement();
        const props = (path.feature as GeoJSON.Feature<GeoJSON.Geometry, NationFeatureProps> | undefined)
          ?.properties;
        if (element && props?.slot_key) index.set(element, props);
      });
      pathNationsRef.current = index;
    }
    const element = document.elementFromPoint(x, y);
    return element ? (pathNationsRef.current.get(element) ?? null) : null;
  }, []);

  // Load the lobby's reservations on selection and keep them live: poll while
  // the tab is visible and refresh immediately when it becomes visible again
  // (or when `reservationsNonce` bumps — host tools edits just landed).
  // With the live connection up, the poll slows to a safety net, and the
  // connection itself catches up after a hidden tab (no reload on connect).
  const liveConnected = live.connected;
  const liveConnectedRef = useRef(liveConnected);
  useEffect(() => {
    liveConnectedRef.current = liveConnected;
  }, [liveConnected]);
  useEffect(() => {
    if (!selectedThread) return undefined;
    let cancelled = false;
    let timer: number | undefined;
    const goLive = () => {
      if (!cancelled) setLiveThread(selectedThread);
    };
    const headStart = window.setTimeout(goLive, FIRST_LOBBY_HEAD_START_MS);
    const load = async () => {
      const loaded = await loadLobby(selectedThread);
      goLive();
      // Never came, over the live connection neither: the page still waits for it.
      if (loaded || cancelled || lobbyVersionRef.current?.threadId === selectedThread) return;
      timer = window.setTimeout(() => void load(), FIRST_LOBBY_RETRY_MS * (1 + Math.random()));
    };
    void load();
    const onVisibility = () => {
      if (!cancelled && !document.hidden && !liveConnectedRef.current) void loadLobby(selectedThread);
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.clearTimeout(headStart);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [selectedThread, loadLobby, reservationsNonce]);
  useEffect(() => {
    if (!selectedThread) return undefined;
    const interval = window.setInterval(() => {
      if (!document.hidden) void loadLobby(selectedThread);
    }, liveConnected ? RESERVATION_SAFETY_POLL_MS : RESERVATION_POLL_MS);
    return () => window.clearInterval(interval);
  }, [selectedThread, loadLobby, liveConnected]);

  const onEachFeature = useCallback(
    (
      feature: GeoJSON.Feature<GeoJSON.Geometry, GeoJSON.GeoJsonProperties>,
      layer: L.Layer,
    ) => {
      const props = feature.properties as NationFeatureProps | undefined;
      const path = layer as L.Polygon;
      // Void (ownerless) tiles are decorative grey land: no hover, no click,
      // no reservation. Mod authors deliberately void states for balance/lag.
      if (props?.tag === "VOID") {
        path.options.interactive = false;
        return;
      }
      // Render the full nation polygon instead of clipping it to the padded
      // viewport, so partially-visible countries never "chop" while panning
      // zoomed-in.
      path.options.noClip = true;
      path.on({
        mouseover: () => {
          if (movingRef.current || !props) return;
          // Debounce: rapid cursor sweeps across dense regions (Europe/China)
          // must not flash; the highlight only applies once the cursor has
          // rested on the nation for HOVER_DEBOUNCE_MS.
          clearHoverTimer();
          hoverTimerRef.current = window.setTimeout(() => {
            hoverTimerRef.current = null;
            if (movingRef.current) return;
            setHover({ tag: props.tag, layer: path });
          }, HOVER_DEBOUNCE_MS);
        },
        mouseout: () => {
          // Leaving before the debounce elapses cancels the pending highlight.
          clearHoverTimer();
          setHover(null);
        },
        click: (event: L.LeafletMouseEvent) => {
          if (!props) return;
          const tools = hostToolsRef.current;
          if (tools?.heldPlayer && props.slot_key) {
            tools.onPlaceHeld(props, {
              x: event.originalEvent.clientX,
              y: event.originalEvent.clientY,
            });
            return;
          }
          onSelectNation(props);
          setReserveMessage(null);
        },
      });
    },
    [clearHoverTimer, onSelectNation],
  );

  /** The lobby as the server last sent it. */
  const savedReservations = useMemo(
    () =>
      lobbyState?.threadId === selectedThread ? lobbyState.reservations : [],
    [lobbyState, selectedThread],
  );
  /** This game's click that is still being saved. */
  const saving = pending?.threadId === selectedThread ? pending : null;
  const lobbyReservations = useMemo(() => (saving ? withChange(savedReservations, saving) : savedReservations), [savedReservations, saving]);
  const lobbyLock = useMemo(
    () => (lobbyState?.threadId === selectedThread ? lobbyState.lock : null),
    [lobbyState, selectedThread],
  );
  // House of Secrets: the server sent the sealed view (no nations, only who holds one).
  const sealedPlayers = lobbyLock?.casino_secrets ? (lobbyLock.sealed_players ?? null) : null;
  const sealedMine = Boolean(authUser && sealedPlayers?.some((entry) => String(entry.user_id) === authUser.discord_id));
  const mySlot = useMemo(
    () =>
      authUser
        ? (lobbyReservations.find(
            (reservation) =>
              String(reservation.user_id) === authUser.discord_id,
          ) ?? null)
        : null,
    [lobbyReservations, authUser],
  );

  const selectedTagRef = useRef<string | null>(null);
  useEffect(() => {
    selectedTagRef.current = selected?.tag ?? null;
  }, [selected]);
  /** Show a click at once, save it, and stay with what the server says. */
  const saveChange = useCallback(
    async (change: PendingChange, request: { method: "POST" | "DELETE"; body: Record<string, unknown> }, words: { done: string; refused: string; about: string }) => {
      const { threadId } = change;
      const clickedAt = Date.now();
      const lookingAt = selectedTagRef.current;
      const shown = new Promise<void>((resolve) => {
        clickRef.current = { change, shown: resolve };
      });
      setPending(change);
      setReserveMessage(null);
      let refused: string | null = null;
      try {
        const response = await fetch("/api/reserve", {
          method: request.method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ thread_id: threadId, ...request.body }),
          signal: AbortSignal.timeout(SAVE_TIMEOUT_MS),
        });
        const result = (await response.json().catch(() => null)) as { error?: string } | null;
        if (!response.ok) refused = result?.error ?? `${words.refused} (HTTP ${response.status})`;
      } catch {
        refused = "Network error — try again.";
      }
      if (refused !== null) {
        // Someone else may just have taken it, or it was saved and only the answer got lost
        // (browsers then ask again by themselves): the lobby tells.
        await Promise.race([loadLobby(threadId), pause(LOST_ANSWER_MS)]);
        const lobby = lastLobbyRef.current;
        if (lobby?.threadId === threadId && isDone(lobby.reservations, change)) refused = null;
      } else {
        const rest = pause(Math.max(0, clickedAt + DOUBLE_CLICK_MS - Date.now()));
        const came = await Promise.race([shown.then(() => true), pause(PUSH_MS).then(() => false)]);
        for (let attempt = 0; !came && attempt < 3 && selectedThreadRef.current === threadId; attempt += 1) {
          if (await loadLobby(threadId)) break;
          await pause(1500);
        }
        await rest;
      }
      setPending((current) => (current === change ? null : current));
      if (refused === null) {
        if (selectedThreadRef.current === threadId) setReserveMessage({ kind: "success", text: words.done });
      } else if (selectedThreadRef.current === threadId && lookingAt !== null && selectedTagRef.current === lookingAt) {
        setReserveMessage({ kind: "error", text: refused });
      } else {
        // They have moved on to another nation meanwhile: tell them where they'll see it.
        setNotice({ kind: "error", text: `${words.about}: ${refused}` });
      }
    },
    [loadLobby],
  );

  // Report the deduped nation list upward once per map load — the page's
  // reservation roster renders one row per nation. The geographic region is
  // computed from each nation's centroid (choosing the CENTER world copy:
  // the left/right copies are shifted by ±world-width, which would skew the
  // longitude classification). The Middle East region only exists on the
  // modern-day maps.
  useEffect(() => {
    if (!onNationsChange || !data || !world || !loadedUrl) return;
    onNationsChange(buildRosterNations(data, world, scenarioId), loadedUrl);
  }, [data, world, loadedUrl, scenarioId, onNationsChange]);

  // Report live reservations upward for the roster drawer.
  useEffect(() => {
    onReservationsChange?.(lobbyReservations, savedReservations);
  }, [lobbyReservations, savedReservations, onReservationsChange]);

  // Report the active lobby's host lock state (Locked Nations section).
  useEffect(() => {
    onGameLockChange?.(lobbyLock);
  }, [lobbyLock, onGameLockChange]);

  const loadedThread = lobbyState?.threadId ?? null;
  useEffect(() => {
    if (loadedThread) onLobbyLoaded?.(loadedThread);
  }, [loadedThread, onLobbyLoaded]);

  // tag -> nation properties, from the first occurrence of each nation
  // (the three world copies share their properties). Void features carry no
  // slot key and are skipped.
  const tagNations = useMemo(() => {
    const nations = new Map<string, NationFeatureProps>();
    for (const feature of data?.features ?? []) {
      if (!feature.properties.slot_key) continue;
      if (!nations.has(feature.properties.tag)) {
        nations.set(feature.properties.tag, feature.properties);
      }
    }
    return nations;
  }, [data]);

  // The colours of the game's preset, by tag. Reservations come in all the
  // time and leave them alone, so the key keeps this from being made again.
  const paintKey = JSON.stringify([lobbyLock?.nation_layout?.some((group) => group.color) ? lobbyLock.nation_layout : null, lobbyLock?.nation_colors ?? null]);
  const paint = useMemo<ReadonlyMap<string, string>>(() => {
    const [layout, own] = JSON.parse(paintKey) as [LobbyGameLock["nation_layout"], LobbyGameLock["nation_colors"]];
    const colors = paintNations(layout, own);
    if (colors.size === 0) return AS_IS;
    // Matched the way the players' list does it, so a name is the same nation on both.
    const listed = layout?.flatMap((group) => group.tiers.flatMap((tier) => tier.nations)) ?? [];
    const found = matchNations([...new Set([...listed, ...colors.keys()])], [...tagNations.values()]);
    return new Map([...colors].flatMap(([name, color]) => (found.has(name) ? [[found.get(name)!.tag, color] as const] : [])));
  }, [paintKey, tagNations]);

  const water = data?.water ?? lobbyLock?.water ?? null;
  const otherWater = water !== null;

  // Static base style: never depends on hover/selection, so react-leaflet
  // never re-styles the 288 base paths when those change. Only a preset's
  // colours do that, once.
  const baseStyle = useCallback(
    (
      feature?: GeoJSON.Feature<GeoJSON.Geometry, GeoJSON.GeoJsonProperties>,
    ): L.PathOptions => {
      const props = feature?.properties as NationFeatureProps | undefined;
      return {
        color: DEFAULT_STROKE,
        weight: 0.8,
        // Rounded joins/caps keep adjacent nation edges clean: shared
        // borders that dissolve in the union never render jagged dark
        // corners (and any hairline remnant reads as a soft seam, not a
        // black slice line).
        lineJoin: "round",
        lineCap: "round",
        ...landFill((props && paint.get(props.tag)) ?? props?.color ?? DEFAULT_FILL, Boolean(props && (props.painted || paint.has(props.tag))), otherWater),
      };
    },
    [paint, otherWater],
  );

  // A nation's reservation — also when the bot names it differently
  // ("Germany" from a draft pick vs the map's "German Reich").
  const reservationsOf = useMemo(() => reservationLookup(lobbyReservations), [lobbyReservations]);

  // Reserved nations split by owner: yours (green) vs everyone else (red).
  const { selfTags, lockedTags } = useMemo(() => {
    const self: string[] = [];
    const locked: string[] = [];
    for (const [tag, nation] of tagNations) {
      const reservation = reservationsOf.main(nation);
      if (!reservation) continue;
      if (authUser && String(reservation.user_id) === authUser.discord_id) {
        self.push(tag);
      } else {
        locked.push(tag);
      }
    }
    // Host-locked nations get the same grey as taken ones (unless they're yours).
    const mine = new Set(self);
    for (const tag of hostLockedTags ?? []) {
      if (!mine.has(tag) && !locked.includes(tag)) locked.push(tag);
    }
    return { selfTags: self, lockedTags: locked };
  }, [tagNations, reservationsOf, authUser, hostLockedTags]);
  // One nation each: a player who has one (main, co-op or filler) only looks at the others.
  const viewerHasNation = Boolean(authUser) && lobbyReservations.some((entry) => String(entry.user_id) === authUser?.discord_id);

  // Name pop-up for the nation under the cursor (just the name).
  const hoverName = useMemo(() => {
    if (!hover) return null;
    const nation = tagNations.get(hover.tag);
    return nation ? boardDisplayName(scenarioId, nation.tag, nation.name) : null;
  }, [hover, tagNations, scenarioId]);

  const selectedReservation = selected?.slot_key
    ? (reservationsOf.main(selected) ?? null)
    : null;

  const selectionKind = useMemo<SelectionKind | null>(() => {
    if (!selected) return null;
    if (!selectedReservation) return "pending";
    if (authUser && String(selectedReservation.user_id) === authUser.discord_id) {
      return "self";
    }
    // Majors stay open to Co-Op; minors are simply taken.
    return majorTagsFor(scenarioId).has(selected.tag) ? "coop" : "locked";
  }, [selected, selectedReservation, authUser, scenarioId]);

  const ownerLabel = selectedReservation
    ? (selectedReservation.username?.trim() ||
      `Discord user ${selectedReservation.user_id}`)
    : null;

  // Co-op requests (lib/coopRequests.ts): ask to co-op a major someone holds,
  // or answer the requests for your own major. Polled only while it matters.
  const viewerHoldsMajor = selfTags.some((tag) => majorTagsFor(scenarioId).has(tag));
  const coop = useCoopRequests(browse ? null : selectedThread || null, {
    loggedIn: Boolean(authUser),
    watch: viewerHoldsMajor,
    onOutcome: ({ status, nation }) =>
      setNotice(
        status === "approved"
          ? { kind: "success", text: `Accepted: you're on the ${nation} co-op.` }
          : {
              kind: "error",
              text:
                status === "declined"
                  ? `Your co-op request for ${nation} was declined.`
                  : status === "expired"
                    ? `Your co-op request for ${nation} expired.`
                    : `Your co-op request for ${nation} couldn't go through.`,
            },
      ),
    onRosterChanged: () => void refreshLobbyReservations(),
  });
  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(null), 8000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const coopIncoming = coop.incoming[0] ?? null;
  // Your own major: its co-op players, whom you can take off yourself.
  const myCoops = selectionKind === "self" && selected ? reservationsOf.coops(selected) : [];
  const [kickAsk, setKickAsk] = useState<{ user_id: string; name: string; action: "remove" | "main" } | null>(null);
  // You're a co-op player on the selected major: you can leave it (never take the main's place).
  const myCoopOfSelected = Boolean(
    mySlot &&
      selectedReservation &&
      String(mySlot.slot_key).includes("_coop") &&
      String(mySlot.slot_key).split("_coop", 1)[0] === String(selectedReservation.slot_key),
  );
  const myCoopHere =
    coop.mine?.status === "pending" && selectedReservation && coop.mine.nation === selectedReservation.slot_key ? coop.mine : null;

  // Other players' live selections: free nations only (a nation that just got
  // taken drops its glow), never the viewer's own.
  const liveSelections = live.selections;
  const othersByTag = useMemo(() => {
    const taken = new Set([...selfTags, ...lockedTags]);
    const byTag = new Map<string, string[]>();
    for (const selection of liveSelections) {
      if (authUser && selection.user_id === authUser.discord_id) continue;
      if (taken.has(selection.tag) || !tagNations.has(selection.tag)) continue;
      byTag.set(selection.tag, [...(byTag.get(selection.tag) ?? []), selection.name]);
    }
    return byTag;
  }, [liveSelections, authUser, selfTags, lockedTags, tagNations]);
  const othersTags = useMemo(() => [...othersByTag.keys()], [othersByTag]);
  const selectionLabels = useMemo<LiveSelectionLabel[]>(() => {
    const labels: LiveSelectionLabel[] = [];
    for (const [tag, names] of othersByTag) {
      const point = capitals[tag];
      if (point) labels.push({ tag, x: point[0], y: point[1], names });
    }
    return labels;
  }, [othersByTag, capitals]);

  // Locked by the host or a preset (the roster's "Locked Nations" and the
  // preset's not-playable ones, greyed on the map), or the whole lobby in
  // lockdown: no one can reserve it (the reserve route refuses too).
  const selectedHostLocked = Boolean(selected) && (hostLockedTags ?? []).includes(selected?.tag ?? "");
  // Which lock lists name the selected nation (the bot's names, e.g. "Germany", vs the map's).
  const selectedKeys = useMemo(
    () => (selected ? nationMatchKeys(selected.tag, selected.slot_key ?? "", selected.name) : null),
    [selected],
  );
  const namesSelected = (list?: string[] | null) =>
    Boolean(selectedKeys && (list ?? []).some((name) => selectedKeys.has(canonicalName(name))));
  // Locked "except VIPs" (Games page / Host Tool); not-playable = a preset leaves it out.
  const selectedVipOpen = selectedHostLocked && namesSelected(lobbyLock?.vip_open_regions);
  const selectedNotPlayable = selectedHostLocked && namesSelected(lobbyLock?.hidden_nations);
  const selectedLocked =
    selectionKind === "pending" &&
    Boolean(selected) &&
    (Boolean(lobbyLock?.lockdown) || (selectedHostLocked && !(selectedVipOpen && viewerVip)));
  // Host Tool on: the bottom shows Lock / Unlock for the selected nation instead of reserving.
  const nationLockTool = hostTools?.onNationLock && selected && !lobbyLock?.draft ? hostTools.onNationLock : null;
  // A free nation the viewer could reserve or switch to.
  const pendingFree = selectionKind === "pending" && !selectedLocked;

  // Share this player's own pick (a free nation, reservable right now).
  const gameStarted = Boolean(selectedThread && games.find((game) => game.thread_id === selectedThread)?.game_started);
  // Someone else picked this free nation first: it's theirs for 30 s (lib/live/hub.ts).
  const otherHold =
    pendingFree && selected
      ? liveSelections.find((entry) => entry.tag === selected.tag && entry.user_id !== authUser?.discord_id) ?? null
      : null;
  const pickedTag =
    !browse && pendingFree && selected && !dropTag && !gameStarted && !lobbyLock?.draft && !otherHold && !viewerHasNation
      ? selected.tag
      : null;
  // While a click is being saved the server keeps holding what it held: letting go now would let someone else in between.
  const sharedTag = saving ? saving.held : pickedTag;
  const ownHold = useShareSelection(selectedThread || null, sharedTag, Boolean(authUser), liveConnected);
  // A clock for the countdowns, ticking only while one is on screen.
  const [clock, setClock] = useState(() => Date.now());
  const timed = !saving && Boolean((ownHold && ownHold.status !== "refused") || otherHold);
  const ownHoldRef = useRef(ownHold);
  const onSelectRef = useRef(onSelectNation);
  useEffect(() => {
    ownHoldRef.current = ownHold;
    onSelectRef.current = onSelectNation;
  }, [ownHold, onSelectNation]);
  // Only `timed` restarts it: the map redraws constantly (hover, live events),
  // and restarting on every redraw meant it never ticked.
  useEffect(() => {
    if (!timed) return undefined;
    const tick = () => {
      const now = Date.now();
      setClock(now);
      // Time's up: the nation goes back for others to pick.
      const hold = ownHoldRef.current;
      if (hold?.status === "holding" && hold.until <= now) {
        ownHoldRef.current = null;
        onSelectRef.current(null);
        setReserveMessage({ kind: "error", text: "Time's up: the nation is free for others to pick now." });
      }
    };
    // The clock stood still until now: right from the first moment, not only after the first tick.
    const first = window.setTimeout(tick, 0);
    const timer = window.setInterval(tick, 250);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [timed]);
  const secondsLeft = (until: number) => Math.max(0, Math.ceil((until - clock) / 1000));
  const blockedBy =
    ownHold?.status === "held"
      ? { name: ownHold.name, until: ownHold.until }
      : otherHold && otherHold.until > clock
        ? { name: otherHold.name, until: otherHold.until }
        : null;

  const handleReserve = (switching = false) => {
    if (!selected?.slot_key || !selectedThread || !authUser || saving) return;
    const slot = selected.slot_key;
    const userId = authUser.discord_id;
    void saveChange(
      {
        threadId: selectedThread,
        kind: switching ? "switch" : "reserve",
        userId,
        from: slotsOf(savedReservations, userId),
        to: {
          nation: selected,
          entry: {
            ...(mySlot ?? {
              username: authUser.username,
              ingame_nickname: authUser.ingame_nickname ?? null,
              avatar_url: authUser.avatar ? `https://cdn.discordapp.com/avatars/${userId}/${authUser.avatar}.png?size=128` : null,
            }),
            slot_key: slot,
            user_id: userId,
          },
        },
        held: sharedTag,
      },
      { method: "POST", body: { slot_key: slot, tag: selected.tag, ...(switching ? { switch: true } : {}) } },
      {
        done: switching ? `Switched to ${slot}!` : `Reserved ${slot}!`,
        refused: "Reservation failed",
        about: `Couldn't reserve ${boardDisplayName(scenarioId, selected.tag, selected.name)}`,
      },
    );
  };
  const handleUnreserve = () => {
    if (!selectedThread || !authUser || saving) return;
    const userId = authUser.discord_id;
    void saveChange(
      { threadId: selectedThread, kind: "leave", userId, from: slotsOf(savedReservations, userId), to: null, held: null },
      { method: "DELETE", body: {} },
      { done: "Reservation removed.", refused: "Unreserve failed", about: "Couldn't leave your nation" },
    );
  };

  const highlightState = useMemo<HighlightState>(
    () => ({
      othersTags,
      // The selected nation has its own state; hover is for the others.
      hover: hover && hover.tag !== selected?.tag ? hover : null,
      // A player being dragged over a nation marks it as the drop target.
      pendingTag: dropTag ?? (selectionKind === "pending" && selected ? selected.tag : null),
      coopTag: selectionKind === "coop" && selected ? selected.tag : null,
      selfTags,
      // Other players' nations are greyed out; a Co-Op-inspected major drops
      // the grey so its blue "open for Co-Op" state reads clearly.
      takenTags:
        selectionKind === "coop" && selected
          ? lockedTags.filter((tag) => tag !== selected.tag)
          : lockedTags,
      // Red only when the player clicks a taken nation that can't be co-oped.
      lockedTags: selectionKind === "locked" && selected ? [selected.tag] : [],
      paint,
    }),
    [hover, selected, selectionKind, selfTags, lockedTags, dropTag, othersTags, paint],
  );

  // Reserved players' avatars on their nations' capitals (co-ops beside them).
  const capitalEntries = useMemo<CapitalAvatarEntry[]>(() => {
    const entries: CapitalAvatarEntry[] = [];
    for (const [tag, nation] of tagNations) {
      const reservation = reservationsOf.main(nation);
      const point = reservation ? capitals[tag] : undefined;
      if (!reservation || !point) continue;
      entries.push({
        key: reservation.slot_key,
        x: point[0],
        y: point[1],
        main: reservation,
        coops: [...reservationsOf.coops(nation)].sort((a, b) => a.slot_key.localeCompare(b.slot_key)),
        isSelf: authUser !== null && String(reservation.user_id) === authUser.discord_id,
      });
    }
    return entries;
  }, [capitals, tagNations, reservationsOf, authUser]);

  // Profile card opened from a map avatar (anchored beside it).
  const [avatarProfile, setAvatarProfile] = useState<{
    reservation: LobbyReservation;
    rect: { left: number; top: number; right: number; bottom: number };
  } | null>(null);
  const handleOpenAvatar = useCallback((reservation: LobbyReservation, rect: DOMRect) => {
    setAvatarProfile({
      reservation,
      rect: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom },
    });
  }, []);
  const activeHostId = games.find((game) => game.thread_id === selectedThread)?.host_id ?? null;
  const gameRunning = gameStarted;
  const tutorial = useTutorialActions();
  // Nothing picked and no nation of your own yet: say how to reserve.
  const showReserveHint =
    !browse && !selected && Boolean(selectedThread) && !gameRunning && !lobbyLock?.draft && !mySlot && !hostTools?.dragAvatars;
  // Looking around a game: the way to its own map, where this nation can be reserved.
  const reservable =
    browse && pendingFree && !viewerHasNation && !gameRunning && !lobbyLock?.draft && !lobbyLock?.casino && !sealedPlayers;

  if (error) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-[#0f1d21] p-4 text-red-400">
        {error}
      </div>
    );
  }
  if (loadedUrl !== geoJsonUrl || data === null || world === null) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-[#0f1d21] text-zinc-400">
        Loading map…
      </div>
    );
  }

  // Deterministic initial center+zoom (MapSetup re-applies the exact view
  // on ready; ``bounds`` is deliberately avoided — fitting a full-width
  // wrapped world is ambiguous and jumped the view to a wrapped copy, i.e.
  // the Pacific/Australia).
  const worldWidth = world.maxX - world.minX;
  const worldHeight = world.maxY - world.minY;
  const initialCenter: L.LatLngExpression = [
    world.minY + worldHeight / 2,
    world.minX + worldWidth / 2,
  ];
  const initialZoom = Math.max(
    0,
    Math.log2(
      Math.max(
        (typeof window !== "undefined" ? window.innerWidth : 1280) / worldWidth,
        (typeof window !== "undefined" ? window.innerHeight : 800) / worldHeight,
      ),
    ),
  );

  return (
    <div data-tour="map.canvas" className={className ?? "h-screen w-screen relative overflow-hidden bg-[#0f1d21]"}>
      <div
        className="relative h-full w-full"
        onDragEnter={() => {
          // Paths can change between drags (scenario switch) — re-index.
          if (hostTools) pathNationsRef.current = null;
        }}
        onDragOver={(event) => {
          if (!hostTools || !isPlayerDrag(event)) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
          const nation = nationAtPoint(event.clientX, event.clientY);
          const tag = nation?.tag ?? null;
          setDropTag((current) => (current === tag ? current : tag));
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropTag(null);
        }}
        onDrop={(event) => {
          setDropTag(null);
          if (!hostTools) return;
          const player = readDragPlayer(event);
          if (!player) return;
          event.preventDefault();
          const nation = nationAtPoint(event.clientX, event.clientY);
          if (nation) hostTools.onDropPlayer(nation, player, { x: event.clientX, y: event.clientY });
        }}
      >
        <MapContainer
          key={`${geoJsonUrl}:${mapKey}`}
          crs={crs}
          center={initialCenter}
          zoom={initialZoom}
          maxZoom={MAX_ZOOM}
          // No +/- buttons: the wheel and pinch zoom (they sat under the top bar).
          zoomControl={false}
          maxBoundsViscosity={1.0}
          worldCopyJump={true}
          zoomSnap={0}
          zoomDelta={0.1}
          zoomAnimation={true}
          inertia={true}
          // Double-click does nothing (it used to zoom).
          doubleClickZoom={false}
          attributionControl={false}
          className="h-full w-full"
          style={{ background: OCEAN }}
        >
          <MapSetup
            world={world}
            initialViewRef={viewIntentRef}
            onViewportChange={handleViewportChange}
          />
          <Water color={water} />
          <FocusController request={focusRequest} geoJsonRef={geoJsonRef} capitals={capitals} />
          <GeoJSON
            ref={geoJsonRef}
            key={geoJsonUrl}
            data={data}
            style={baseStyle}
            onEachFeature={onEachFeature}
            {...{ renderer: paddedRenderer }}
          />
          <HighlightsBridge
            geoJsonRef={geoJsonRef}
            layerKey={data.features.length}
            state={highlightState}
            onMotionChange={handleMotionChange}
          />
          <CapitalAvatars
            entries={capitalEntries}
            worldWidth={worldWidth}
            draggable={hostTools?.dragAvatars ?? false}
            onOpen={handleOpenAvatar}
          />
          <LiveSelectionLabels labels={selectionLabels} worldWidth={worldWidth} />
        </MapContainer>

        {/* A co-op request for the viewer's nation, or how theirs went. */}
        {coopIncoming && !gameRunning ? (
          <div
            role="dialog"
            aria-label="Co-op request"
            className="gm-plate absolute left-1/2 top-[76px] z-[1300] w-[min(92vw,380px)] -translate-x-1/2 bg-ink-950 p-4 [--cut:12px]"
          >
            <p className="text-sm text-ink-100">
              🤝 <b>{coopIncoming.name ?? "A player"}</b> wants to co-op <b>{coopIncoming.nation}</b> with you.
            </p>
            {coop.incoming.length > 1 && (
              <p className="mt-1 text-[11px] text-ink-400">
                {coop.incoming.length - 1} more {coop.incoming.length === 2 ? "request" : "requests"} waiting after this one.
              </p>
            )}
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                disabled={coop.answer.busy}
                onClick={() => void coop.answer.submit("PATCH", { thread_id: selectedThread, user_id: coopIncoming.user_id, approve: false })}
                className="gm-btn gm-btn-secondary h-9 flex-1"
              >
                Decline
              </button>
              <button
                type="button"
                disabled={coop.answer.busy}
                onClick={() => void coop.answer.submit("PATCH", { thread_id: selectedThread, user_id: coopIncoming.user_id, approve: true })}
                className="gm-btn gm-btn-primary h-9 flex-1"
              >
                {coop.answer.busy ? "Saving…" : "Accept"}
              </button>
            </div>
            {coop.answer.state.phase === "error" && <p className="mt-2 text-xs text-rose-300">{coop.answer.state.message}</p>}
          </div>
        ) : (
          notice && (
            <p
              role="status"
              className={`gm-plate absolute left-1/2 top-[76px] z-[1300] w-max max-w-[92vw] -translate-x-1/2 bg-ink-950 px-4 py-2 text-sm font-semibold ${
                notice.kind === "success" ? "text-emerald-300" : "text-rose-300"
              }`}
            >
              {notice.text}
            </p>
          )
        )}

        {/* Live: how many people have this game's map open right now. */}
        {live.connected && live.viewers !== null && live.viewers > 1 && (
          <div
            className="pointer-events-none absolute bottom-4 z-[900] flex items-center gap-1.5 rounded-full border border-white/10 bg-ink-950/75 px-3 py-1 text-xs font-semibold text-ink-200 shadow-lg backdrop-blur-md transition-[right]"
            style={{ right: selected ? (drawerMinimized ? 64 : 396) : 16 }}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden />
            {live.viewers} viewing
          </div>
        )}

        {/* Hovered nation's name — the same pill as the game setup map. */}
        {hoverName && (
          <div className="pointer-events-none absolute left-1/2 top-[124px] z-[950] -translate-x-1/2 rounded-full border border-white/15 bg-ink-950/80 px-4 py-1.5 text-xs font-bold text-ink-100 shadow-xl backdrop-blur-md">
            {hoverName}
          </div>
        )}

        {avatarProfile && (
          <PlayerProfilePopover
            key={`${avatarProfile.reservation.user_id}:${avatarProfile.rect.left}:${avatarProfile.rect.top}`}
            userId={String(avatarProfile.reservation.user_id)}
            username={avatarProfile.reservation.username ?? null}
            ingameNickname={avatarProfile.reservation.ingame_nickname ?? null}
            avatarUrl={avatarProfile.reservation.avatar_url ?? null}
            bannerUrl={null}
            accentColor={null}
            badges={reservationBadges(avatarProfile.reservation, activeHostId)}
            onClose={() => setAvatarProfile(null)}
            canViewPortfolio={viewerIsHost}
            receiptGame={receiptGame}
            game={selectedThread || null}
            anchorRect={avatarProfile.rect}
          />
        )}

        {selected && selectionKind && (
          <CountryDetailsDrawer
            selected={selected}
            selectionKind={selectionKind}
            nationLocked={selectedLocked}
            ownerLabel={ownerLabel}
            minimized={drawerMinimized}
            scenarioId={scenarioId}
            otherMods={games.find((game) => game.thread_id === selectedThread)?.version?.otherMods}
            onToggleMinimized={onToggleDrawer}
            onClose={onCloseDrawer}
            statusTag={browse && pendingFree ? (selectedThread ? OPEN_TAG : null) : undefined}
            below={browse && !selectedThread ? "nothing" : sharedTag && authUser ? "button and timer" : "button"}
          />
        )}
        {browse && selected && selectedThread && (
          <div className="absolute inset-x-4 bottom-5 z-[1010] flex flex-col items-center gap-2 sm:inset-x-auto sm:bottom-7 sm:left-1/2 sm:-translate-x-1/2">
            {reservable ? (
              <>
                <a href={gameMapLink(selectedThread, selected.tag)} className="gm-btn gm-btn-primary h-12 w-full px-8 font-display text-xl font-extrabold uppercase tracking-[0.03em] sm:w-auto">
                  Reserve nation
                </a>
                <p className="gm-plate bg-ink-950 px-3 py-1 text-center text-xs text-ink-300">On the game&apos;s map, where you have 30 seconds.</p>
              </>
            ) : (
              <a href={gameMapLink(selectedThread, selected.tag)} className="gm-btn gm-btn-secondary h-12 w-full bg-ink-950 px-6 sm:w-auto">
                Open the game&apos;s map
              </a>
            )}
          </div>
        )}

        {/* Bottom-centre reserve button: appears whenever a nation is
            selected. Glowing green for a free nation, red outline for
            unreserving your own; locked / co-op show a disabled notice. */}
        {/* A running game: hot-join requests + crash reports instead of reserving. */}
        {gameRunning && !nationLockTool && !browse && (
          <HotJoinBar
            threadId={selectedThread}
            selected={selected}
            selectionKind={selectionKind}
            ownerLabel={ownerLabel ? ownerLabelText(ownerLabel) : null}
            authUser={authUser}
            onChanged={() => void refreshLobbyReservations()}
          />
        )}
        {showReserveHint && (
          <div
            data-tour="map.reserveHint"
            className="gm-plate absolute bottom-[76px] left-1/2 z-[900] flex w-max max-w-[calc(100vw-1.5rem)] -translate-x-1/2 items-center gap-3 bg-ink-950 py-2 pl-4 pr-2 sm:bottom-6"
          >
            <MousePointerClick aria-hidden className="h-[18px] w-[18px] shrink-0 text-brand-400" />
            <span className="text-[13px] text-ink-100 sm:text-sm">
              <span className="sm:hidden">Tap a nation to reserve it</span>
              <span className="hidden sm:inline">Click a nation on the map to reserve it</span>
            </span>
            {tutorial && (
              <button
                type="button"
                onClick={() => tutorial.start("map-player")}
                className="gm-btn gm-btn-secondary h-8 shrink-0 px-3 text-xs"
              >
                Show me how
              </button>
            )}
          </div>
        )}
        {/* Draft games: nations are handed out by the captains, no direct reserving. */}
        {selected && selectionKind && lobbyLock?.draft && !gameRunning && !browse && (
          <div data-tour="map.draftJoin" className="absolute inset-x-4 bottom-5 z-[1010] flex flex-col items-center gap-3 sm:inset-x-auto sm:bottom-7 sm:left-1/2 sm:-translate-x-1/2">
            <p className="gm-plate bg-ink-950 px-4 py-2 text-center text-xs font-semibold text-ink-200">
              Draft game: the team captains place players on nations.
            </p>
            {lobbyLock.draft.phase === "ENLISTING" && onJoinDraft && (
              <ReserveGlow>
                <button type="button" onClick={onJoinDraft} className={RESERVE_BUTTON}>
                  Join the draft
                </button>
              </ReserveGlow>
            )}
          </div>
        )}
        {switchAsk && (
          <div
            className="fixed inset-0 z-[3000] flex items-center justify-center bg-black/70 p-4"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) setSwitchAsk(null);
            }}
          >
            <div role="dialog" aria-modal="true" aria-labelledby="switch-title" className="gm-plate w-full max-w-sm bg-ink-950 p-5 [--cut:14px]">
              <h2 id="switch-title" className="gm-title text-[24px]">
                Switch nation?
              </h2>
              <p className="mt-2 text-sm text-ink-300">
                Do you want to switch from <b className="text-ink-100">{switchAsk.from}</b> to <b className="text-ink-100">{switchAsk.to}</b>?{" "}
                {switchAsk.from} becomes free for others straight away.
              </p>
              {/* Stacked, and the labels wrap: nation names can be long. */}
              <div className="mt-5 flex flex-col-reverse gap-2">
                <button
                  type="button"
                  autoFocus
                  onClick={() => setSwitchAsk(null)}
                  className="gm-btn gm-btn-secondary min-h-10 w-full whitespace-normal px-4 py-2 text-center leading-snug"
                >
                  Keep {switchAsk.from}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSwitchAsk(null);
                    handleReserve(true);
                  }}
                  className="gm-btn gm-btn-primary min-h-10 w-full whitespace-normal px-4 py-2 text-center leading-snug"
                >
                  Switch to {switchAsk.to}
                </button>
              </div>
            </div>
          </div>
        )}
        {emergency && (
          <EmergencyUnreserveDialog
            threadId={emergency.threadId}
            nationName={emergency.nation}
            onChanged={() => void refreshLobbyReservations()}
            onClose={() => setEmergency(null)}
          />
        )}
        {/* Casino games: nations are rolled on the Casino (via GameMaster), never reserved here. */}
        {selected && nationLockTool && (
          <NationLockPanel
            key={selected.tag}
            name={boardDisplayName(scenarioId, selected.tag, selected.name)}
            locked={selectedHostLocked}
            vipOpen={selectedVipOpen}
            notPlayable={selectedNotPlayable}
            busy={Boolean(selected.slot_key && hostTools?.lockBusySlots?.includes(selected.slot_key))}
            onLock={(lock, vipExempt) => nationLockTool(selected, lock, vipExempt)}
          />
        )}
        {/* House of Secrets: nobody but the host and co-hosts sees who holds which nation until the start. */}
        {sealedPlayers && !gameRunning && !nationLockTool && !browse && (
          <div data-tour="map.casino" className="absolute inset-x-4 bottom-5 z-[1010] flex flex-col items-center gap-2 sm:inset-x-auto sm:bottom-7 sm:left-1/2 sm:-translate-x-1/2">
            <div className="gm-plate flex w-full flex-col items-center gap-1 bg-ink-950 px-4 py-3 text-center sm:w-[380px]">
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-rose-200">🗝️ House of Secrets</p>
              <p className="text-xs text-ink-200">
                Every nation is sealed until the host starts the game.{" "}
                {sealedPlayers.length === 1 ? "1 player has" : `${sealedPlayers.length} players have`} drawn one.
              </p>
            </div>
            {sealedMine ? (
              <>
                <a href={`/casino/${encodeURIComponent(selectedThread ?? "")}`} className="gm-btn gm-btn-secondary h-12 w-full bg-ink-950 px-6 sm:w-auto">
                  Open my sealed receipt
                </a>
                {selectedThread && (
                  <button
                    type="button"
                    onClick={() => setEmergency({ threadId: selectedThread, nation: "your sealed nation" })}
                    className="rounded-lg border border-rose-400/50 bg-ink-950/85 px-3 py-1.5 text-xs font-bold text-rose-200 shadow-xl hover:border-rose-300 hover:text-white"
                  >
                    🚨 Can&apos;t play? Emergency Unreserve
                  </button>
                )}
              </>
            ) : (
              <ReserveGlow>
                <a href={`/casino/${encodeURIComponent(selectedThread ?? "")}`} className={RESERVE_BUTTON}>
                  Draw a sealed nation at the Casino
                </a>
              </ReserveGlow>
            )}
          </div>
        )}
        {/* A click being saved: the map shows it already, the next button comes when it's done. */}
        {selected && saving && !gameRunning && !nationLockTool && !browse && (
          <div data-tour="map.reserve" className="absolute inset-x-4 bottom-5 z-[1010] flex flex-col items-center gap-2 sm:inset-x-auto sm:bottom-7 sm:left-1/2 sm:-translate-x-1/2">
            <button
              type="button"
              disabled
              aria-live="polite"
              className="gm-btn gm-btn-secondary h-14 w-full cursor-default bg-ink-950 px-10 font-display text-2xl font-extrabold uppercase tracking-[0.03em] text-ink-300 [--cut:12px] disabled:opacity-100 sm:w-auto"
            >
              {saving.kind === "leave" ? "Leaving…" : saving.kind === "switch" ? "Switching…" : "Saving…"}
            </button>
          </div>
        )}
        {selected && selectionKind && !saving && lobbyLock?.casino && !sealedPlayers && !lobbyLock?.draft && !gameRunning && !nationLockTool && !browse && (
          <div data-tour="map.casino" className="absolute inset-x-4 bottom-5 z-[1010] flex flex-col items-center gap-2 sm:inset-x-auto sm:bottom-7 sm:left-1/2 sm:-translate-x-1/2">
            <p className="gm-plate bg-ink-950 px-4 py-2 text-center text-xs font-semibold text-ink-200">
              Casino game: players roll their nation at the Casino.
            </p>
            {lobbyLock?.casino_secrets && (
              <p className="gm-plate max-w-[380px] bg-amber-950 px-4 py-2 text-center text-xs font-semibold text-amber-100">
                🗝️ House of Secrets: only you and your co-hosts see these nations until you start the game.
              </p>
            )}
            {selectionKind === "self" ? (
              <>
                <a href={`/casino/${encodeURIComponent(selectedThread ?? "")}`} className="gm-btn gm-btn-secondary h-12 w-full bg-ink-950 px-6 sm:w-auto">
                  Open my Casino receipt
                </a>
                {selectedThread && (
                  <button
                    type="button"
                    onClick={() => setEmergency({ threadId: selectedThread, nation: selected.name })}
                    className="rounded-lg border border-rose-400/50 bg-ink-950/85 px-3 py-1.5 text-xs font-bold text-rose-200 shadow-xl hover:border-rose-300 hover:text-white"
                  >
                    🚨 Can&apos;t play? Emergency Unreserve
                  </button>
                )}
                {/* Your co-op players (Casino: no "Make main", the run is yours). */}
                {myCoops.length > 0 && selectedThread && (
                  <div className="gm-plate flex w-full flex-col gap-1.5 bg-ink-950 px-3 py-2 sm:w-[340px]">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-400">Your co-op</p>
                    {myCoops.map((entry) => {
                      const id = String(entry.user_id);
                      const name = reservationName(entry);
                      const asking = kickAsk?.user_id === id;
                      return (
                        <div key={id} className="flex items-center gap-2 text-sm">
                          <span className="min-w-0 flex-1 truncate text-ink-100">{asking ? `Take ${name} off your co-op?` : name}</span>
                          {asking ? (
                            <>
                              <button type="button" onClick={() => setKickAsk(null)} className="gm-btn gm-btn-secondary h-7 px-2.5 text-xs">
                                Keep
                              </button>
                              <button
                                type="button"
                                disabled={coop.kick.busy}
                                onClick={() => {
                                  setKickAsk(null);
                                  void coop.kick.submit("DELETE", { thread_id: selectedThread, user_id: id });
                                }}
                                className="gm-btn gm-btn-danger h-7 px-2.5 text-xs"
                              >
                                Remove
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              disabled={coop.kick.busy}
                              onClick={() => setKickAsk({ user_id: id, name, action: "remove" })}
                              className="gm-btn gm-btn-secondary h-7 px-2.5 text-xs text-rose-200"
                            >
                              {coop.kick.busy ? "Removing…" : "Remove"}
                            </button>
                          )}
                        </div>
                      );
                    })}
                    {coop.kick.state.phase === "error" && <p className="text-xs text-rose-300">{coop.kick.state.message}</p>}
                  </div>
                )}
              </>
            ) : myCoopOfSelected ? (
              <>
                <p className="gm-plate bg-ink-950 px-4 py-2 text-center text-xs font-semibold text-sky-100">
                  You&apos;re on the {boardDisplayName(scenarioId, selected.tag, selected.name)} co-op with {ownerLabelText(ownerLabel)}.
                </p>
                <a href={`/casino/${encodeURIComponent(selectedThread ?? "")}`} className="gm-btn gm-btn-secondary h-12 w-full bg-ink-950 px-6 sm:w-auto">
                  Open {ownerLabelText(ownerLabel)}&apos;s Casino receipt
                </a>
                <button
                  type="button"
                  className="gm-btn gm-btn-danger h-10 w-full bg-ink-950 px-6 text-sm sm:w-auto"
                  onClick={handleUnreserve}
                >
                  Leave co-op
                </button>
              </>
            ) : (
              <>
                {!viewerHasNation && (
                  <ReserveGlow>
                    <a href={`/casino/${encodeURIComponent(selectedThread ?? "")}`} className={RESERVE_BUTTON}>
                      Roll at the Casino
                    </a>
                  </ReserveGlow>
                )}
                {/* A taken major: ask its player for a co-op (they get the main's receipt). */}
                {selectionKind === "coop" && !viewerHasNation && myCoopHere && (
                  <div className="gm-plate flex w-full flex-col items-center gap-2 bg-ink-950 px-4 py-3 text-center sm:w-auto">
                    <p className="text-sm font-semibold text-sky-100">
                      Request sent to {ownerLabelText(ownerLabel)}. Waiting for them to accept.
                    </p>
                    <p className="text-[11px] text-ink-400">They got a Discord DM too. You&apos;ll see the answer here.</p>
                    <button
                      type="button"
                      disabled={coop.ask.busy}
                      onClick={() => void coop.ask.submit("DELETE", { thread_id: selectedThread })}
                      className="gm-btn gm-btn-secondary h-8 px-3 text-xs"
                    >
                      {coop.ask.busy ? "Withdrawing…" : "Withdraw request"}
                    </button>
                  </div>
                )}
                {selectionKind === "coop" && !viewerHasNation && !myCoopHere &&
                  (authUser ? (
                    <button
                      type="button"
                      disabled={!selectedThread || coop.ask.busy}
                      onClick={() =>
                        void coop.ask.submit("POST", {
                          thread_id: selectedThread,
                          nation: selectedReservation?.slot_key ?? selected.name,
                          tag: selected.tag,
                        })
                      }
                      className="gm-btn h-12 w-full bg-ink-950 px-6 text-sky-200 hover:text-white sm:w-auto"
                    >
                      {coop.ask.busy ? "Sending…" : `Request co-op with ${ownerLabelText(ownerLabel)}`}
                    </button>
                  ) : (
                    <a
                      href={`/api/auth/login?next=${encodeURIComponent(selectedThread ? `/map?game=${selectedThread}` : "/map")}`}
                      className="gm-btn h-12 w-full bg-ink-950 px-6 text-sky-200 hover:text-white sm:w-auto"
                    >
                      Log in to request co-op
                    </a>
                  ))}
                {viewerHasNation && (
                  <a href={`/casino/${encodeURIComponent(selectedThread ?? "")}`} className="gm-btn gm-btn-secondary h-11 w-full bg-ink-950 px-6 text-sm sm:w-auto">
                    {mySlot && String(mySlot.slot_key).includes("_coop") ? "Open my main's Casino receipt" : "Open my Casino receipt"}
                  </a>
                )}
              </>
            )}
            {selectionKind === "coop" && coop.ask.state.phase === "error" && (
              <p className="gm-cut max-w-[360px] bg-ink-950 px-3 py-1.5 text-center text-xs text-rose-300 [--cut:6px]">{coop.ask.state.message}</p>
            )}
            {reserveMessage && (
              <p className={`gm-cut bg-ink-950 px-3 py-1.5 text-xs [--cut:6px] ${reserveMessage.kind === "success" ? "text-emerald-300" : "text-rose-300"}`}>
                {reserveMessage.text}
              </p>
            )}
          </div>
        )}
        {selected && selectionKind && !saving && !lobbyLock?.draft && !lobbyLock?.casino && !gameRunning && !nationLockTool && !browse && (
          <div data-tour="map.reserve" className="absolute inset-x-4 bottom-5 z-[1010] flex flex-col items-center gap-2 sm:inset-x-auto sm:bottom-7 sm:left-1/2 sm:-translate-x-1/2">
            {selectedLocked && (
              <button
                type="button"
                disabled
                title={
                  lobbyLock?.lockdown
                    ? "Reservations are closed for this game"
                    : selectedVipOpen
                      ? "Only VIP players can reserve this nation in this game"
                      : "This nation is locked in this game"
                }
                className="gm-btn h-[58px] w-full cursor-not-allowed gap-2 bg-ink-900 disabled:opacity-100 px-0 font-display text-[26px] font-extrabold uppercase tracking-[0.03em] text-ink-500 sm:h-[70px] sm:w-auto sm:px-[52px] sm:text-[32px]"
              >
                <Lock aria-hidden className="h-6 w-6" />
                {selectedVipOpen && !lobbyLock?.lockdown ? "VIP only" : "Locked"}
              </button>
            )}
            {pendingFree && !viewerHasNation && blockedBy && (
              <button
                type="button"
                disabled
                className="gm-btn h-12 w-full cursor-not-allowed bg-ink-950 px-6 text-yellow-200 sm:w-auto"
              >
                🔒 {blockedBy.name} is picking this nation · {secondsLeft(blockedBy.until)}s
              </button>
            )}
            {/* Not a nation this player may reserve (access level, VIP lock, IronLegion …): nothing is held for them. */}
            {pendingFree && !viewerHasNation && !blockedBy && ownHold?.status === "refused" && (
              <>
                <button
                  type="button"
                  disabled
                  title={ownHold.message}
                  className="gm-btn h-[58px] w-full cursor-not-allowed gap-2 bg-ink-900 disabled:opacity-100 px-0 font-display text-[26px] font-extrabold uppercase tracking-[0.03em] text-ink-500 sm:h-[70px] sm:w-auto sm:px-[52px] sm:text-[32px]"
                >
                  <Lock aria-hidden className="h-6 w-6" />
                  Locked
                </button>
                <p role="status" className="gm-plate max-w-[340px] bg-ink-950 px-3 py-1.5 text-center text-xs text-ink-300">
                  {ownHold.message}
                </p>
              </>
            )}
            {pendingFree && !viewerHasNation && !blockedBy && ownHold?.status === "cooldown" && (
              <button type="button" disabled className="gm-btn h-12 w-full cursor-not-allowed bg-ink-950 px-6 text-ink-300 sm:w-auto">
                Others get a turn: you can pick it again in {secondsLeft(ownHold.until)}s
              </button>
            )}
            {pendingFree &&
              !viewerHasNation &&
              !blockedBy &&
              ownHold?.status !== "cooldown" &&
              ownHold?.status !== "refused" &&
              (authUser ? (
                <>
                  <ReserveGlow>
                    <button type="button" className={RESERVE_BUTTON} disabled={!selectedThread} onClick={() => handleReserve()}>
                      Reserve nation
                    </button>
                  </ReserveGlow>
                  {ownHold?.status === "holding" && (
                    <div className="gm-plate max-w-[340px] bg-ink-950 px-3 py-1.5 text-center text-xs text-ink-300">
                      <p role="timer" aria-live="off">
                        You have <b className="tabular-nums text-yellow-200">{secondsLeft(ownHold.until)}</b>{" "}
                        {secondsLeft(ownHold.until) === 1 ? "second" : "seconds"} left. If you don&apos;t reserve in time, someone else will get a chance.
                      </p>
                      <a
                        href={`/explore?game=${encodeURIComponent(selectedThread)}&nation=${encodeURIComponent(selected.tag)}`}
                        className="mt-1 inline-block font-semibold text-brand-400 underline underline-offset-2 hover:text-brand-300"
                      >
                        Just looking? Explore without the timer
                      </a>
                    </div>
                  )}
                </>
              ) : (
                <ReserveGlow>
                  <a href={`/api/auth/login?next=${encodeURIComponent(selectedThread ? `/map?game=${selectedThread}` : "/map")}`} className={RESERVE_BUTTON}>
                    Log in and reserve
                  </a>
                </ReserveGlow>
              ))}
            {selectionKind === "self" && (
              <button
                type="button"
                className="gm-btn gm-btn-danger h-14 w-full bg-ink-950 px-10 font-display text-2xl font-extrabold uppercase tracking-[0.03em] [--cut:12px] sm:w-auto"
                onClick={handleUnreserve}
              >
                Unreserve nation
              </button>
            )}
            {myCoops.length > 0 && selectedThread && (
              <div className="gm-plate flex w-full flex-col gap-1.5 bg-ink-950 px-3 py-2 sm:w-[340px]">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-400">Your co-op</p>
                {myCoops.map((entry) => {
                  const id = String(entry.user_id);
                  const name = reservationName(entry);
                  const asking = kickAsk?.user_id === id ? kickAsk.action : null;
                  const busy = coop.kick.busy || coop.makeMain.busy;
                  return (
                    <div key={id} className="flex items-center gap-2 text-sm">
                      <span className="min-w-0 flex-1 truncate text-ink-100">
                        {asking === "remove" ? `Take ${name} off your co-op?` : asking === "main" ? `Make ${name} the main player?` : name}
                      </span>
                      {asking ? (
                        <>
                          <button type="button" onClick={() => setKickAsk(null)} className="gm-btn gm-btn-secondary h-7 px-2.5 text-xs">
                            {asking === "remove" ? "Keep" : "Cancel"}
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setKickAsk(null);
                              if (asking === "remove") void coop.kick.submit("DELETE", { thread_id: selectedThread, user_id: id });
                              else void coop.makeMain.submit("PUT", { thread_id: selectedThread, user_id: id });
                            }}
                            className={`gm-btn h-7 px-2.5 text-xs ${asking === "remove" ? "gm-btn-danger" : "gm-btn-primary"}`}
                          >
                            {asking === "remove" ? "Remove" : "Make main"}
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            disabled={busy}
                            title="Hand your nation to them: you become their co-op"
                            onClick={() => setKickAsk({ user_id: id, name, action: "main" })}
                            className="gm-btn gm-btn-secondary h-7 px-2.5 text-xs"
                          >
                            {coop.makeMain.busy ? "Saving…" : "Make main"}
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setKickAsk({ user_id: id, name, action: "remove" })}
                            className="gm-btn gm-btn-secondary h-7 px-2.5 text-xs text-rose-200"
                          >
                            {coop.kick.busy ? "Removing…" : "Remove"}
                          </button>
                        </>
                      )}
                    </div>
                  );
                })}
                {coop.makeMain.state.phase === "error" && <p className="text-xs text-rose-300">{coop.makeMain.state.message}</p>}
                {coop.kick.state.phase === "error" && <p className="text-xs text-rose-300">{coop.kick.state.message}</p>}
              </div>
            )}
            {myCoopOfSelected && (
              <>
                <p className="gm-plate bg-ink-950 px-4 py-2 text-center text-xs font-semibold text-sky-100">
                  You&apos;re on the {boardDisplayName(scenarioId, selected.tag, selected.name)} co-op with {ownerLabelText(ownerLabel)}.
                </p>
                <button
                  type="button"
                  className="gm-btn gm-btn-danger h-12 w-full bg-ink-950 px-8 font-display text-xl font-extrabold uppercase tracking-[0.03em] sm:w-auto"
                  onClick={handleUnreserve}
                >
                  Leave co-op
                </button>
              </>
            )}
            {selectionKind === "locked" && (
              <button
                type="button"
                disabled
                className="gm-btn h-12 w-full cursor-not-allowed bg-ink-950 px-6 text-rose-300/80 sm:w-auto"
              >
                Reserved by {ownerLabelText(ownerLabel)}
              </button>
            )}
            {pendingFree && viewerHasNation && mySlot && !blockedBy && (
              <button
                type="button"
                disabled={!selectedThread}
                onClick={() => setSwitchAsk({ from: prettySlot(String(mySlot.slot_key)), to: boardDisplayName(scenarioId, selected.tag, selected.name) })}
                className="gm-btn gm-btn-secondary h-12 w-full bg-ink-950 px-6 text-ink-200 sm:w-auto"
              >
                Switch to {boardDisplayName(scenarioId, selected.tag, selected.name)}
              </button>
            )}
            {pendingFree && viewerHasNation && blockedBy && (
              <button type="button" disabled className="gm-btn h-12 w-full cursor-not-allowed bg-ink-950 px-6 text-yellow-200 sm:w-auto">
                🔒 {blockedBy.name} is picking this nation · {secondsLeft(blockedBy.until)}s
              </button>
            )}
            {selectionKind === "coop" && !viewerHasNation && myCoopHere && (
              <div className="gm-plate flex w-full flex-col items-center gap-2 bg-ink-950 px-4 py-3 text-center sm:w-auto">
                <p className="text-sm font-semibold text-sky-100">
                  Request sent to {ownerLabelText(ownerLabel)}. Waiting for them to accept.
                </p>
                <p className="text-[11px] text-ink-400">They got a Discord DM too. You&apos;ll see the answer here.</p>
                <button
                  type="button"
                  disabled={coop.ask.busy}
                  onClick={() => void coop.ask.submit("DELETE", { thread_id: selectedThread })}
                  className="gm-btn gm-btn-secondary h-8 px-3 text-xs"
                >
                  {coop.ask.busy ? "Withdrawing…" : "Withdraw request"}
                </button>
              </div>
            )}
            {selectionKind === "coop" && !viewerHasNation && !myCoopHere &&
              (authUser ? (
                <button
                  type="button"
                  disabled={!selectedThread || coop.ask.busy}
                  onClick={() =>
                    void coop.ask.submit("POST", {
                      thread_id: selectedThread,
                      nation: selectedReservation?.slot_key ?? selected.name,
                      tag: selected.tag,
                    })
                  }
                  className="gm-btn h-12 w-full bg-ink-950 px-6 text-sky-200 hover:text-white sm:w-auto"
                >
                  {coop.ask.busy ? "Sending…" : `Request co-op with ${ownerLabelText(ownerLabel)}`}
                </button>
              ) : (
                <a
                  href={`/api/auth/login?next=${encodeURIComponent(selectedThread ? `/map?game=${selectedThread}` : "/map")}`}
                  className="gm-btn h-12 w-full bg-ink-950 px-6 text-sky-200 hover:text-white sm:w-auto"
                >
                  Log in to request co-op
                </a>
              ))}
            {selectionKind === "coop" && coop.ask.state.phase === "error" && (
              <p className="gm-cut max-w-[360px] bg-ink-950 px-3 py-1.5 text-center text-xs text-rose-300 [--cut:6px]">{coop.ask.state.message}</p>
            )}
            {reserveMessage && (
              <p
                className={`gm-cut bg-ink-950 px-3 py-1.5 text-xs [--cut:6px] ${
                  reserveMessage.kind === "success"
                    ? "text-emerald-300"
                    : "text-rose-300"
                }`}
              >
                {reserveMessage.text}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

const pause = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

/** A game's own map with this nation picked. These links load the page anew:
 * Next keeps a page left behind as it was, with the game it showed then. */
const gameMapLink = (thread: string, tag: string) => `/map?game=${encodeURIComponent(thread)}&nation=${encodeURIComponent(tag)}`;

/** Looking around: a free nation is just open, nobody is claiming it. */
const OPEN_TAG = { label: "Open", className: "bg-emerald-950/80 text-emerald-300" };

/** The big reserve button's look (inside ReserveGlow). Full width on phones. */
const RESERVE_BUTTON =
  "gm-btn gm-btn-primary h-[58px] w-full px-0 font-display text-[26px] font-extrabold uppercase tracking-[0.03em] disabled:opacity-60 sm:h-[70px] sm:w-auto sm:px-[52px] sm:text-[32px]";

/** Three halos breathing behind the reserve button (globals.css, gm-reserve). */
function ReserveGlow({ children }: { children: ReactNode }) {
  return (
    <div className="gm-reserve w-full sm:w-auto">
      <span aria-hidden className="gm-reserve-halo" />
      <span aria-hidden className="gm-reserve-halo" />
      <span aria-hidden className="gm-reserve-halo hidden sm:block" />
      {children}
    </div>
  );
}
