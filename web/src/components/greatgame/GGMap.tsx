"use client";

import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { memo, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { GeoJSON, MapContainer, Marker, useMap } from "react-leaflet";
import {
  computePixelWorld,
  createWorldCrs,
  FocusController,
  HighlightsBridge,
  INERTIA_MAX_SPEED,
  limitZoom,
  MAX_ZOOM,
  useMapRemountKey,
  useWorldFill,
  withWorldCopies,
  type PixelWorld,
  type ViewIntent,
} from "@/components/MapViewer";
import { attachSmoothKeyboardPan } from "@/components/smoothKeyboardPan";
import { attachSmoothWheelZoom } from "@/components/smoothWheelZoom";
import type { GGState } from "@/lib/greatGame/model";
import { PUPPETS, puppetTeam } from "@/lib/greatGame/puppets";
import type { NationFeature, NationFeatureCollection } from "@/lib/types";
import type { HighlightState, HoverTarget } from "@/components/nationHighlights";
import { AvatarsContext, clickedAt, type ClickedAt } from "./ggUi";
import type { Considering } from "./useGreatGame";
import mapCapitals from "@/data/mapCapitals.json";

/**
 * The Great Game map: the live map's Road to 56 world (the same places, with
 * smoothed borders; the same wrap-around and zoom), painted by the event:
 *
 *  - a claimed nation (a team's major or pick) keeps its colour under
 *    diagonal stripes in the team's colour;
 *  - the nation a captain is looking at glows yellow for everyone;
 *  - a banned nation turns AI grey with a BANNED stamp;
 *  - from the assignment window on, every unclaimed nation is grey, a nation a
 *    team banned is grey with red stripes, and each team's nations are solid in
 *    its colour, with its players' pictures on their capitals (click one for
 *    their Discord card); a major's puppets are grey with stripes in its
 *    team's colour and a label, and the nation it starts at war with has a
 *    net of that colour instead.
 *
 * During the bans and the draft the map is painted for reading at a glance:
 * the minors still free keep their bright colours, banned ones go dark red
 * with a red cross-hatch and a BANNED stamp, the majors sit calm in their
 * team's colour, a drafted minor goes solid in its team's colour, and
 * everything outside the pool is grey.
 */

/** The Road to 56 world with its borders smoothed (scripts/smooth_great_game_map.mjs; a changed file gets a new number). */
const WORLD_URL = "/maps/greatgame/world-1.geojson";
/** Where each nation's capital is on this map ([x, y]). */
const CAPITALS = (mapCapitals as Record<string, Record<string, number[]>>).road_to_56 ?? {};

const AI = "#3b3650";
const OUT = "#262138";
const BANNED_FILL = "#3d0c19";

/** `color` mixed into the night: majors stay recognisable without shouting. */
function calm(color: string, amount = 0.42): string {
  const hex = color.replace("#", "");
  const full = hex.length === 3 ? hex.split("").map((c) => c + c).join("") : hex;
  const n = parseInt(full, 16);
  const mix = (v: number, base: number) => Math.round(base + (v - base) * amount);
  const r = mix((n >> 16) & 255, 22);
  const g = mix((n >> 8) & 255, 12);
  const b = mix(n & 255, 44);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}
const SEA = "#0d0820";
const BORDER = "#0b0716";
/** Opens fully zoomed out on the whole world, like the live reservation maps. */
const WORLD: ViewIntent = { cxFrac: 0.5, cyFrac: 0.5, zoomOffset: 0 };
/** A phone held upright shows about a third of it: Europe. */
const WORLD_PHONE: ViewIntent = { cxFrac: 0.555, cyFrac: 0.5, zoomOffset: 0 };

export interface MapPaint {
  fill: string;
  hatch: string | null;
  stamp: boolean;
}

export function paintFor(state: GGState): (tag: string, base: string) => MapPaint {
  const owner = new Map<string, string>();
  const banned = new Set<string>();
  for (const team of state.teams) {
    if (team.major) owner.set(team.major, team.id);
    for (const pick of team.picks) if (pick) owner.set(pick, team.id);
    if (team.ban) banned.add(team.ban);
  }
  const color = new Map(state.teams.map((team) => [team.id, team.color]));
  if (state.phase === "assign" || state.phase === "locked") {
    // Each team's four nations solid in its colour, the seven banned ones striped; the rest of the world grey.
    const grey = state.phase === "locked" ? AI : OUT;
    return (tag, base) => {
      const team = owner.get(tag);
      if (team) return { fill: color.get(team) ?? base, hatch: null, stamp: false };
      const master = puppetTeam(state, tag);
      if (master) return { fill: AI, hatch: PUPPETS[tag].war ? `war-${master.id}` : master.id, stamp: false };
      return { fill: grey, hatch: banned.has(tag) ? "out" : null, stamp: false };
    };
  }
  if (state.phase === "bans" || state.phase === "draft") {
    const pool = new Set(state.config.pool);
    const majors = new Set(state.teams.map((team) => team.major).filter(Boolean));
    return (tag, base) => {
      const team = owner.get(tag);
      // Majors calm in their team's colour; a drafted minor solid in it, so each team's bloc shows.
      if (team) return { fill: majors.has(tag) ? calm(color.get(team) ?? base) : (color.get(team) ?? base), hatch: null, stamp: false };
      if (banned.has(tag)) return { fill: BANNED_FILL, hatch: "banned", stamp: true };
      return { fill: pool.has(tag) ? base : OUT, hatch: null, stamp: false };
    };
  }
  return (tag, base) => {
    const team = owner.get(tag);
    if (team) return { fill: base, hatch: team, stamp: false };
    if (banned.has(tag)) return { fill: AI, hatch: null, stamp: true };
    return { fill: base, hatch: null, stamp: false };
  };
}

/** Stamp icons, made once per nation (a new icon would remount the marker and replay its slam). */
const STAMPS = new Map<string, L.DivIcon>();
function stampIcon(tag: string, fresh: boolean): L.DivIcon {
  const key = `${tag}:${fresh ? "new" : "old"}`;
  let icon = STAMPS.get(key) ?? STAMPS.get(`${tag}:new`);
  if (!icon) {
    icon = L.divIcon({ className: "", html: `<div class="gg-stamp${fresh ? " is-new" : ""}">BANNED</div>`, iconSize: [96, 28], iconAnchor: [48, 14] });
    STAMPS.set(key, icon);
  }
  return icon;
}

/** A placed player's pin: their Discord picture (or initial) ringed in the team's colour. Made once per player and nation. */
const PINS = new Map<string, L.DivIcon>();
function pinIcon(id: string, name: string, tag: string, src: string | undefined, color: string, fresh: boolean): L.DivIcon {
  const base = `${id}:${tag}:${src ?? ""}:${color}`;
  let icon = PINS.get(`${base}:${fresh ? "new" : "old"}`) ?? PINS.get(`${base}:new`);
  if (!icon) {
    const safe = name.replace(/[<>&"]/g, "");
    const face = src ? `<img src="${src.replace(/"/g, "")}" alt="" />` : `<span>${safe.slice(0, 1).toUpperCase()}</span>`;
    icon = L.divIcon({
      className: "",
      html: `<div class="gg-pin${fresh ? " is-new" : ""}" style="--team:${color}" data-person="${id.replace(/"/g, "")}" data-tag="${tag}" title="${safe}'s Discord profile">${face}<b>${safe}</b></div>`,
      iconSize: [0, 0],
      iconAnchor: [0, 0],
    });
    PINS.set(`${base}:${fresh ? "new" : "old"}`, icon);
  }
  return icon;
}

/** On a puppet's capital: whose it is; on the capital of a nation a major starts at war with: that. */
const SWORDS = `<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 17.5 3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2M14.5 6.5 18 3h3v3l-3.5 3.5M5 14l4 4M7 17l-3 3M3 19l2 2"/></svg>`;
const PUPPET_LABELS = new Map<string, L.DivIcon>();
function puppetIcon(master: string, color: string, war: boolean): L.DivIcon {
  const key = `${master}:${color}:${war}`;
  let icon = PUPPET_LABELS.get(key);
  if (!icon) {
    icon = L.divIcon({ className: "", html: `<div class="gg-puppet${war ? " is-war" : ""}" style="--team:${color}"><img src="/assets_rt56/flags/${master}.png" alt="" />${war ? `${SWORDS}At war` : "Puppet"}</div>`, iconSize: [0, 0], iconAnchor: [0, 0] });
    PUPPET_LABELS.set(key, icon);
  }
  return icon;
}

/** Largest ring's centre per tag (for the stamps). */
function anchors(collection: NationFeatureCollection): Map<string, [number, number]> {
  const out = new Map<string, [number, number]>();
  const best = new Map<string, number>();
  for (const feature of collection.features) {
    const tag = feature.properties.tag;
    const polygons = feature.geometry.type === "Polygon" ? [feature.geometry.coordinates] : feature.geometry.coordinates;
    for (const polygon of polygons) {
      const ring = polygon[0];
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const [x, y] of ring) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
      const area = (maxX - minX) * (maxY - minY);
      if (area > (best.get(tag) ?? -1)) {
        best.set(tag, area);
        out.set(tag, [(minY + maxY) / 2, (minX + maxX) / 2]);
      }
    }
  }
  return out;
}

/** The team stripe patterns live in the map's own SVG (paths fill with url(#gg-h-<team>)). */
function Patterns({ teams }: { teams: { id: string; color: string }[] }) {
  const map = useMap();
  const key = teams.map((team) => `${team.id}:${team.color}`).join(",");
  useEffect(() => {
    const install = () => {
      const svg = map.getPanes().overlayPane.querySelector("svg");
      if (!svg) return false;
      let defs = svg.querySelector("defs#gg-defs");
      if (!defs) {
        defs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
        defs.setAttribute("id", "gg-defs");
        svg.insertBefore(defs, svg.firstChild);
      }
      defs.innerHTML =
        teams
          .map(
            (team) =>
              `<pattern id="gg-h-${team.id}" patternUnits="userSpaceOnUse" width="9" height="9" patternTransform="rotate(45)"><rect width="4" height="9" fill="${team.color}"/></pattern>` +
              // A nation it starts at war with: a net instead of stripes.
              `<pattern id="gg-h-war-${team.id}" patternUnits="userSpaceOnUse" width="11" height="11" patternTransform="rotate(45)"><rect width="4" height="11" fill="${team.color}"/><rect width="11" height="4" fill="${team.color}"/></pattern>`,
          )
          .join("") +
        // A banned nation: a red cross-hatch.
        `<pattern id="gg-h-banned" patternUnits="userSpaceOnUse" width="10" height="10" patternTransform="rotate(45)"><rect width="10" height="10" fill="#3d0c19"/><rect width="3" height="10" fill="#ff3b3b" opacity=".55"/><rect width="10" height="3" fill="#ff3b3b" opacity=".35"/></pattern>` +
        // The same nation once the draft is over: grey like the rest, with red stripes.
        `<pattern id="gg-h-out" patternUnits="userSpaceOnUse" width="9" height="9" patternTransform="rotate(45)"><rect width="9" height="9" fill="#33233f"/><rect width="4" height="9" fill="#ff3b52" opacity=".78"/></pattern>`;
      return true;
    };
    if (install()) return undefined;
    const id = setInterval(() => {
      if (install()) clearInterval(id);
    }, 200);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, key]);
  return null;
}

/**
 * Leaflet redraws only when a move ends, so a long drag or a hard flick ran
 * past the drawn area and the map vanished. Like the live map
 * (nationHighlights.ts), redraw for the view now whenever it gets close to the
 * drawn edge mid-drag.
 */
function RedrawAhead({ renderer }: { renderer: L.SVG }) {
  const map = useMap();
  useEffect(() => {
    let queued = false;
    const check = () => {
      const base = renderer as L.SVG & { _bounds?: L.Bounds; _update?: () => void; _zoom?: number };
      const leaflet = map as L.Map & { _animatingZoom?: boolean };
      const drawn = base._bounds;
      if (!base._update || !drawn?.min || !drawn.max || leaflet._animatingZoom) return;
      if (base._zoom !== undefined && base._zoom !== map.getZoom()) return;
      const size = map.getSize();
      const margin = Math.min(size.x, size.y) * 0.35;
      const topLeft = map.containerPointToLayerPoint([0, 0]);
      const bottomRight = map.containerPointToLayerPoint([size.x, size.y]);
      if (
        topLeft.x - drawn.min.x < margin ||
        topLeft.y - drawn.min.y < margin ||
        drawn.max.x - bottomRight.x < margin ||
        drawn.max.y - bottomRight.y < margin
      ) {
        base._update();
      }
    };
    let gone = false;
    const onMove = () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        if (!gone) check();
      });
    };
    map.on("move", onMove);
    return () => {
      gone = true;
      map.off("move", onMove);
    };
  }, [map, renderer]);
  return null;
}

/**
 * An SVG renderer that doesn't redraw every nation on a plain pan.
 *
 * Leaflet's SVG renderer, whenever it moves its drawing area (at the end of
 * every drag, and mid-drag via RedrawAhead), rebuilds the outline of every
 * path: thousands of polygons in three world copies, so a drag stuttered
 * about once a second. Every path here is drawn whole (noClip), so a pan
 * within the same zoom leaves every outline exactly as it was: only the SVG's
 * box has to move. The outlines are rebuilt only when the zoom changed since
 * they were last drawn, or the point they are measured from did (a zoom in and
 * straight back out ends on the same zoom). Paths drawn for the first time, or
 * after a reset, draw themselves.
 */
type RendererInternals = L.SVG & {
  _map: L.Map & { _animatingZoom?: boolean };
  _bounds: L.Bounds;
  _container: SVGSVGElement;
  _svgSize?: L.Point;
  _pathsZoom?: number;
  _pathsOrigin?: L.Point;
};

/**
 * Draw an outline whole, always. Leaflet skips (draws empty) any path that lies outside
 * its drawing area at the moment it last rebuilt the paths, even with noClip. PanOnlySVG
 * only rebuilds after a zoom, so after a long pan, or when worldCopyJump wraps the view
 * onto another of the three world copies (which happens as soon as a drag starts over
 * Europe), the land there had never been drawn and the map went blank until the next
 * zoom. Every path on this map goes through here, so nothing is ever left undrawn.
 */
type PathInternals = L.Polygon & {
  _map: L.Map;
  _parts: L.Point[][];
  _rings: L.Point[][];
  _clipPoints: () => void;
  _projectLatlngs: (latlngs: unknown[], result: L.Point[][], bounds: L.Bounds) => void;
};

function drawWhole(layer: L.Layer) {
  const path = layer as PathInternals;
  path.options.noClip = true;
  path._clipPoints = function (this: PathInternals) {
    this._parts = this._rings;
  };
  // Finer than the live maps, whose points land on whole pixels: against these colours
  // every rounded point showed as a jagged step in the border.
  path.options.smoothFactor = 0.3;
  path._projectLatlngs = function (this: PathInternals, latlngs, result, bounds) {
    if (!(latlngs[0] instanceof L.LatLng)) {
      for (const inner of latlngs) this._projectLatlngs(inner as unknown[], result, bounds);
      return;
    }
    const origin = this._map.getPixelOrigin();
    const zoom = this._map.getZoom();
    result.push(
      (latlngs as L.LatLng[]).map((latlng) => {
        const at = this._map.project(latlng, zoom);
        const point = L.point(Math.round((at.x - origin.x) * 10) / 10, Math.round((at.y - origin.y) * 10) / 10);
        bounds.extend(point);
        return point;
      }),
    );
  };
}

const PanOnlySVG = L.SVG.extend({
  _update(this: RendererInternals) {
    const map = this._map;
    if (map._animatingZoom && this._bounds) return;
    (L.Renderer.prototype as unknown as { _update: () => void })._update.call(this);
    const bounds = this._bounds;
    const size = bounds.getSize();
    const container = this._container;
    if (!this._svgSize || !this._svgSize.equals(size)) {
      this._svgSize = size;
      container.setAttribute("width", String(size.x));
      container.setAttribute("height", String(size.y));
    }
    L.DomUtil.setPosition(container as unknown as HTMLElement, bounds.min!);
    container.setAttribute("viewBox", [bounds.min!.x, bounds.min!.y, size.x, size.y].join(" "));
    const zoom = map.getZoom();
    const origin = map.getPixelOrigin();
    if (this._pathsZoom !== zoom || !this._pathsOrigin?.equals(origin)) {
      this._pathsZoom = zoom;
      this._pathsOrigin = origin;
      this.fire("update");
    }
  },
}) as unknown as new (options?: L.RendererOptions) => L.SVG;

/**
 * Opens the map on the whole world, fully zoomed out, centred in what's visible
 * beside the team drawer and side panels, and keeps the world covering the map
 * from then on (useWorldFill): no void above or below, at any window size.
 *
 * The live maps' MapSetup sets its limits first, which leaves an animated zoom
 * queued; a view set while that ran left the land and the pictures on it apart
 * until the next zoom. Here the view is set once, before anything is drawn.
 */
function OpenWorld({ world, intent, left, right }: { world: PixelWorld; intent: ViewIntent; left: number; right: number }) {
  const map = useMap();
  useEffect(() => {
    let opened = false;
    const open = () => {
      const size = map.getSize();
      if (opened || !size.x || !size.y) return;
      opened = true;
      const zoom = limitZoom(map, world) + intent.zoomOffset;
      map.setMaxBounds([
        [world.minY, -Infinity],
        [world.maxY, Infinity],
      ]);
      const middle = L.latLng(world.minY + intent.cyFrac * (world.maxY - world.minY), world.minX + intent.cxFrac * (world.maxX - world.minX));
      map.setView(map.unproject(map.project(middle, zoom).add([(right - left) / 2, 0]), zoom), zoom, { animate: false });
    };
    // Built while its page was hidden it has no size yet: it opens when it gets one.
    map.on("resize", open);
    map.invalidateSize();
    open();
    return () => {
      map.off("resize", open);
    };
    // Only the first view (per map).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map]);
  useWorldFill(map, world);
  useEffect(() => attachSmoothWheelZoom(map), [map]);
  useEffect(() => attachSmoothKeyboardPan(map), [map]);
  return null;
}

/**
 * Tells the page while the map is being dragged or zoomed (no hover name then).
 */
function MotionWatch({ onMoving }: { onMoving: (moving: boolean) => void }) {
  const map = useMap();
  useEffect(() => {
    const start = () => onMoving(true);
    const end = () => onMoving(false);
    map.on("movestart zoomstart", start);
    map.on("moveend zoomend", end);
    return () => {
      map.off("movestart zoomstart", start);
      map.off("moveend zoomend", end);
    };
  }, [map, onMoving]);
  return null;
}

type PinClick = (tag: string, personId: string, at: ClickedAt) => void;

/**
 * Clicks on the players' pictures. The pins are plain markup inside Leaflet's
 * markers, so one listener on the map hears them all. A press that moved the
 * map was a drag, not a click.
 */
function PinClicks({ onPin }: { onPin: PinClick }) {
  const map = useMap();
  useEffect(() => {
    const box = map.getContainer();
    let from: { x: number; y: number } | null = null;
    const press = (event: PointerEvent) => {
      from = { x: event.clientX, y: event.clientY };
    };
    const click = (event: MouseEvent) => {
      const pin = (event.target as Element | null)?.closest<HTMLElement>(".gg-pin[data-person]");
      if (!pin?.dataset.person || !pin.dataset.tag) return;
      if (from && Math.hypot(event.clientX - from.x, event.clientY - from.y) > 6) return;
      onPin(pin.dataset.tag, pin.dataset.person, clickedAt(pin.firstElementChild ?? pin));
    };
    box.addEventListener("pointerdown", press, true);
    box.addEventListener("click", click);
    return () => {
      box.removeEventListener("pointerdown", press, true);
      box.removeEventListener("click", click);
    };
  }, [map, onPin]);
  return null;
}

/** "Show me this nation": the camera glides there (a new object asks again). */
export interface MapFocus {
  tag: string;
  /** All of these instead, as close as they fit: a whole team. */
  tags?: string[];
  nonce: number;
  covered: { left: number; right: number; top: number; bottom: number };
}

/** Shows several nations at once (their capitals), the short way round the world: Team Japan reaches over the Pacific. */
function TeamCamera({ request, world }: { request: MapFocus | null; world: PixelWorld }) {
  const map = useMap();
  useEffect(() => {
    const capitals = (request?.tags ?? []).flatMap((tag) => (CAPITALS[tag] ? [CAPITALS[tag]] : [])).sort((a, b) => a[0] - b[0]);
    if (!request || !capitals.length) return;
    const width = world.maxX - world.minX;
    // Start at each capital in turn, with the ones before it on the next copy of the world: the narrowest wins.
    let [left, right] = [capitals[0][0], capitals[capitals.length - 1][0]];
    for (let i = 1; i < capitals.length; i++) {
      const [from, to] = [capitals[i][0], capitals[i - 1][0] + width];
      if (to - from < right - left) [left, right] = [from, to];
    }
    if ((left + right) / 2 > world.maxX) [left, right] = [left - width, right - width];
    const ys = capitals.map(([, y]) => y);
    const bounds = L.latLngBounds([Math.min(...ys), left], [Math.max(...ys), right]);
    const { covered } = request;
    const size = map.getSize();
    const padding = L.point(Math.min(260 + covered.left + covered.right, size.x - 80), Math.min(200 + covered.top + covered.bottom, size.y - 80));
    const zoom = Math.min(map.getBoundsZoom(bounds, false, padding), MAX_ZOOM);
    const middle = map.project(bounds.getCenter(), zoom).add([(covered.right - covered.left) / 2, (covered.bottom - covered.top) / 2]);
    map.setView(map.unproject(middle, zoom), zoom, { animate: true });
  }, [map, request, world]);
  return null;
}

/**
 * One label on all three copies of the world (withWorldCopies), as the live map
 * does it: on the middle one only, it was gone once the map was moved far enough
 * to show a nation on another copy.
 */
const EverywhereMarker = memo(function EverywhereMarker({ at, icon, worldWidth }: { at: [number, number]; icon: L.DivIcon; worldWidth: number }) {
  return [-worldWidth, 0, worldWidth].map((offset) => <Marker key={offset} position={[at[0], at[1] + offset]} interactive={false} icon={icon} />);
});

/** Hovered nation's name: the same pill as the live map, under the pennant. */
const HOVER_DEBOUNCE_MS = 100;

function GGMap({
  state,
  considering,
  selected,
  lit,
  onSelect,
  focus,
  onPin,
  phone,
}: {
  state: GGState;
  considering: Considering;
  selected: string | null;
  /** The team whose nations all glow (its id). */
  lit: string | null;
  onSelect: (tag: string | null) => void;
  /** Zoom to this nation. */
  focus: MapFocus | null;
  /** A player's picture was clicked (keep it stable). */
  onPin: PinClick;
  /** No drawers beside the map. */
  phone: boolean;
}) {
  const [data, setData] = useState<NationFeatureCollection | null>(null);
  const [raw, setRaw] = useState<NationFeatureCollection | null>(null);
  const [world, setWorld] = useState<PixelWorld | null>(null);
  const [error, setError] = useState<string | null>(null);
  const mapKey = useMapRemountKey();
  const baseRef = useRef<L.GeoJSON | null>(null);
  const renderer = useMemo(() => new PanOnlySVG({ padding: 1 }), []);
  // onEachFeature runs once per nation: it reaches the latest handler through a ref.
  const onSelectRef = useRef(onSelect);
  useEffect(() => {
    onSelectRef.current = onSelect;
  }, [onSelect]);
  const [hover, setHover] = useState<string | null>(null);
  // The hovered nation for the live map's glow (drawn above every neighbour).
  const [hoverTarget, setHoverTarget] = useState<HoverTarget | null>(null);
  const hoverTimer = useRef<number | null>(null);
  const moving = useRef(false);
  const onMoving = useCallback((value: boolean) => {
    moving.current = value;
    if (value) {
      if (hoverTimer.current !== null) window.clearTimeout(hoverTimer.current);
      setHover(null);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch(WORLD_URL)
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json() as Promise<NationFeatureCollection>;
      })
      .then((collection) => {
        if (cancelled) return;
        const pixel = computePixelWorld(collection);
        setWorld(pixel);
        setRaw(collection);
        setData(withWorldCopies(collection, pixel));
      })
      .catch((reason: unknown) => !cancelled && setError(reason instanceof Error ? reason.message : String(reason)));
    return () => {
      cancelled = true;
    };
  }, []);

  const crs = useMemo(() => (world ? createWorldCrs(world) : L.CRS.Simple), [world]);
  const paint = useMemo(() => paintFor(state), [state]);
  const known = state.config.names;
  const anchorMap = useMemo(() => (raw ? anchors(raw) : new Map<string, [number, number]>()), [raw]);

  // Leaflet calls the style function outside React: it reads the latest paint through refs.
  const paintRef = useRef(paint);
  const selectedRef = useRef(selected);

  const baseStyle = useCallback((feature?: NationFeature): L.PathOptions => {
    if (!feature) return {};
    const tag = feature.properties.tag;
    const look = paintRef.current(tag, feature.properties.color ?? "#555");
    return {
      fillColor: look.fill,
      fillOpacity: 1,
      color: BORDER,
      weight: 0.8,
      fillRule: "evenodd",
    };
  }, []);

  const lockedTags = useMemo(() => {
    if (!raw) return [] as string[];
    // (The puppets have a look of their own, which the grey wash would hide.)
    const over = state.phase === "assign" || state.phase === "locked";
    const inDraft = new Set([...state.config.pool, ...state.config.majors, ...(over ? Object.keys(PUPPETS) : [])]);
    const out = new Set<string>();
    for (const feature of raw.features) {
      const tag = feature.properties.tag;
      if (feature.properties.slot_key !== null && tag && !inDraft.has(tag)) out.add(tag);
    }
    return [...out];
  }, [raw, state.config.pool, state.config.majors, state.phase]);
  const litTags = useMemo(() => {
    const team = state.teams.find((entry) => entry.id === lit);
    return team ? [team.major, ...team.picks].filter((tag): tag is string => Boolean(tag)) : null;
  }, [state.teams, lit]);
  const highlights = useMemo<HighlightState>(
    () => ({ hover: hoverTarget, pendingTag: selected, pendingTags: litTags, coopTag: null, selfTags: [], lockedTags: [], takenTags: lockedTags }),
    [hoverTarget, selected, litTags, lockedTags],
  );

  // Repaint in place when the event or the selection changes.
  useEffect(() => {
    paintRef.current = paint;
    selectedRef.current = selected;
    baseRef.current?.setStyle(baseStyle as L.StyleFunction);
  }, [paint, selected, baseStyle]);

  const hatched = useMemo(() => {
    if (!data) return null;
    const features = data.features.filter((feature) => paint(feature.properties.tag, "").hatch);
    return { type: "FeatureCollection" as const, features };
  }, [data, paint]);
  const hatchKey = useMemo(
    () => (hatched ? hatched.features.map((feature) => `${feature.properties.tag}`).join(",") + state.teams.map((t) => t.color).join("") : ""),
    [hatched, state.teams],
  );

  const glowTags = useMemo(() => new Set(Object.values(considering).flatMap((entry) => (entry ? [entry.tag] : []))), [considering]);
  // Who is eyeing what: a label over the nation, in the team's colour.
  const eyes = useMemo(() => {
    const out: { key: string; at: [number, number]; icon: L.DivIcon }[] = [];
    for (const [teamId, entry] of Object.entries(considering)) {
      const team = state.teams.find((t) => t.id === teamId);
      if (!entry || !team || !anchorMap.has(entry.tag)) continue;
      const name = team.name.replace(/[<>&"]/g, "");
      out.push({
        key: `${teamId}:${entry.tag}`,
        at: anchorMap.get(entry.tag)!,
        icon: L.divIcon({ className: "", html: `<div class="gg-eye" style="--team:${team.color}"><b>${name}</b> eyeing…</div>`, iconSize: [0, 0], iconAnchor: [0, 60] }),
      });
    }
    return out;
  }, [considering, state.teams, anchorMap]);
  const glow = useMemo(() => {
    if (!data || !glowTags.size) return null;
    return { type: "FeatureCollection" as const, features: data.features.filter((feature) => glowTags.has(feature.properties.tag)) };
  }, [data, glowTags]);

  // Placed players' avatars on their nations' capitals (from the line-ups on), like the live map.
  const avatars = useContext(AvatarsContext);
  const pins = useMemo(() => {
    if (state.phase !== "assign" && state.phase !== "locked") return [];
    const undone = new Set(state.log.filter((entry) => entry.kind === "undo").map((entry) => Number(entry.payload.seq)));
    const out: { key: string; at: [number, number]; icon: L.DivIcon }[] = [];
    for (const team of state.teams) {
      for (const [personId, tag] of Object.entries(team.assign)) {
        const point = CAPITALS[tag] ?? null;
        const at: [number, number] | null = point ? [point[1], point[0]] : (anchorMap.get(tag) ?? null);
        if (!at) continue;
        const who = state.config.people.find((entry) => entry.id === personId);
        const action = [...state.log].reverse().find((entry) => entry.kind === "assign.set" && entry.payload.person === personId && !undone.has(entry.seq));
        const fresh = action ? state.now - action.at < 4000 : false;
        out.push({ key: `${personId}:${tag}`, at, icon: pinIcon(personId, who?.name ?? "?", tag, avatars[personId], team.color, fresh) });
      }
    }
    return out;
  }, [state.phase, state.teams, state.config.people, state.log, state.now, anchorMap, avatars]);

  const puppets = useMemo(() => {
    if (state.phase !== "assign" && state.phase !== "locked") return [];
    return Object.keys(PUPPETS).flatMap((tag) => {
      const team = puppetTeam(state, tag);
      const point = CAPITALS[tag];
      return team?.major && point ? [{ tag, at: [point[1], point[0]] as [number, number], icon: puppetIcon(team.major, team.color, Boolean(PUPPETS[tag].war)) }] : [];
    });
  }, [state]);

  // A nation drafted just now flashes white in its team's colour outline.
  const flash = useMemo(() => {
    if (!data) return null;
    const undone = new Set(state.log.filter((entry) => entry.kind === "undo").map((entry) => Number(entry.payload.seq)));
    const latest = [...state.log].reverse().find((entry) => entry.kind === "pick.set" && !undone.has(entry.seq) && entry.payload.tag);
    if (!latest || state.now - latest.at > 4000) return null;
    const tag = String(latest.payload.tag);
    const team = state.teams.find((entry) => entry.id === latest.payload.team);
    return { key: `${latest.seq}:${tag}`, color: team?.color ?? "#fff", data: { type: "FeatureCollection" as const, features: data.features.filter((feature) => feature.properties.tag === tag) } };
  }, [data, state.log, state.now, state.teams]);

  // A stamp slams down when its ban is fresh; bans already in when the page opened just sit there.
  const stamps = useMemo(() => {
    const out: { tag: string; at: [number, number]; icon: L.DivIcon }[] = [];
    const undone = new Set(state.log.filter((entry) => entry.kind === "undo").map((entry) => Number(entry.payload.seq)));
    for (const team of state.teams) {
      if (!team.ban || !anchorMap.has(team.ban) || !paint(team.ban, "").stamp) continue;
      const action = [...state.log].reverse().find((entry) => entry.kind === "ban.set" && entry.payload.tag === team.ban && !undone.has(entry.seq));
      const fresh = action ? state.now - action.at < 4000 : false;
      out.push({ tag: team.ban, at: anchorMap.get(team.ban)!, icon: stampIcon(team.ban, fresh) });
    }
    return out;
  }, [state.teams, state.log, state.now, anchorMap, paint]);

  if (error) {
    return (
      <div className="absolute inset-0 flex items-center justify-center text-sm" style={{ color: "var(--gg-fg-2)" }}>
        The map didn&apos;t load ({error}). Reload the page.
      </div>
    );
  }
  if (!data || !world) return <div className="absolute inset-0" style={{ background: SEA }} />;
  const worldWidth = world.maxX - world.minX;

  return (
    <>
    <MapContainer
      key={mapKey}
      crs={crs}
      center={[world.minY + (world.maxY - world.minY) / 2, world.minX + (world.maxX - world.minX) / 2]}
      zoom={0}
      maxZoom={MAX_ZOOM}
      zoomControl={false}
      maxBoundsViscosity={1}
      worldCopyJump
      zoomSnap={0}
      zoomDelta={0.25}
      doubleClickZoom={false}
      inertia
      inertiaMaxSpeed={INERTIA_MAX_SPEED}
      attributionControl={false}
      className="h-full w-full"
      style={{ background: SEA }}
    >
      <OpenWorld world={world} intent={phone ? WORLD_PHONE : WORLD} left={phone ? 0 : 340} right={!phone && (state.phase === "bans" || state.phase === "draft") ? 300 : 0} />
      <RedrawAhead renderer={renderer} />
      <MotionWatch onMoving={onMoving} />
      <PinClicks onPin={onPin} />
      <FocusController request={focus?.tags ? null : focus} geoJsonRef={baseRef} capitals={CAPITALS} />
      <TeamCamera request={focus?.tags ? focus : null} world={world} />
      <Patterns teams={state.teams} />
      <GeoJSON
        ref={baseRef}
        data={data}
        style={baseStyle as L.StyleFunction}
        onEachFeature={(feature: NationFeature, layer) => {
          const tag = feature.properties.tag;
          const path = layer as L.Polygon;
          // Draw whole nations, always (no chopped edges, no blank land after a pan or a wrap).
          drawWhole(path);
          const label = known[tag] ?? PUPPETS[tag]?.name ?? feature.properties.name;
          // Decorative ownerless land: no hover, no click (as on the live map).
          if (feature.properties.slot_key === null) return;
          path.on({
            mouseover: () => {
              if (moving.current) return;
              if (hoverTimer.current !== null) window.clearTimeout(hoverTimer.current);
              hoverTimer.current = window.setTimeout(() => {
                hoverTimer.current = null;
                if (moving.current) return;
                setHover(label);
                setHoverTarget({ tag, layer: path });
              }, HOVER_DEBOUNCE_MS);
            },
            mouseout: () => {
              if (hoverTimer.current !== null) window.clearTimeout(hoverTimer.current);
              hoverTimer.current = null;
              setHover(null);
              setHoverTarget((current) => (current?.layer === path ? null : current));
            },
            click: () => {
              // Locked nations open too: the panel says they're locked.
              onSelectRef.current(tag);
            },
          });
        }}
        {...{ renderer }}
      />
      {/* After the land, always: the outlines copy its shapes, so the land has to be redrawn first. */}
      <HighlightsBridge geoJsonRef={baseRef} layerKey={0} state={highlights} onMotionChange={onMoving} />
      {hatched && (
        <GeoJSON
          key={`h:${hatchKey}`}
          data={hatched}
          interactive={false}
          onEachFeature={(_feature: NationFeature, layer) => {
            drawWhole(layer);
          }}
          style={
            ((feature?: NationFeature) => ({
              fillColor: `url(#gg-h-${feature ? paint(feature.properties.tag, "").hatch : ""})`,
              fillOpacity: 1,
              stroke: false,
            })) as L.StyleFunction
          }
          {...{ renderer }}
        />
      )}
      {glow && (
        <GeoJSON
          key={`g:${[...glowTags].join(",")}`}
          data={glow}
          interactive={false}
          onEachFeature={(_feature: NationFeature, layer) => {
            drawWhole(layer);
          }}
          style={{ fillColor: "#ffd23f", fillOpacity: 0.12, color: "#ffd23f", weight: 4, className: "gg-glow" }}
          {...{ renderer }}
        />
      )}
      {flash && (
        <GeoJSON
          key={`f:${flash.key}`}
          data={flash.data}
          interactive={false}
          onEachFeature={(_feature: NationFeature, layer) => {
            drawWhole(layer);
          }}
          style={{ fillColor: "#ffffff", fillOpacity: 0, color: flash.color, weight: 4, className: "gg-pick-flash" }}
          {...{ renderer }}
        />
      )}
      {stamps.map((stamp) => (
        <EverywhereMarker key={stamp.tag} at={stamp.at} icon={stamp.icon} worldWidth={worldWidth} />
      ))}
      {puppets.map((puppet) => (
        <EverywhereMarker key={puppet.tag} at={puppet.at} icon={puppet.icon} worldWidth={worldWidth} />
      ))}
      {pins.map((pin) => (
        <EverywhereMarker key={pin.key} at={pin.at} icon={pin.icon} worldWidth={worldWidth} />
      ))}
      {eyes.map((eye) => (
        <EverywhereMarker key={eye.key} at={eye.at} icon={eye.icon} worldWidth={worldWidth} />
      ))}
    </MapContainer>
    {hover && (
      <div
        className="pointer-events-none absolute left-1/2 top-[156px] z-[950] -translate-x-1/2 rounded-full px-4 py-1.5 text-xs font-bold shadow-xl backdrop-blur-md"
        style={{ background: "rgba(14,8,30,.82)", border: "1px solid rgba(255,255,255,.15)", color: "var(--gg-fg)" }}
      >
        {hover}
      </div>
    )}
    </>
  );
}

// The page re-renders 5 times a second for its clocks; the map only when its own inputs change.
export default memo(GGMap);
