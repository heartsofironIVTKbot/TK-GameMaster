"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import L from "leaflet";
import { GeoJSON, MapContainer } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import {
  FocusController,
  HighlightsBridge,
  INERTIA_MAX_SPEED,
  MAX_ZOOM,
  MapSetup,
  OCEAN,
  Water,
  createPaddedRenderer,
  createWorldCrs,
  useMapRemountKey,
  type PixelWorld,
  type ViewIntent,
} from "@/components/MapViewer";
import type { HighlightState, HoverTarget } from "@/components/nationHighlights";
import { landFill } from "@/lib/nationColors";
import type { NationFeatureCollection, NationFeatureProps } from "@/lib/types";

/**
 * A map to click nations on, for the host pages: the reservation map's
 * drawing (world copies, wrapped CRS, overlay highlights) without lobbies or
 * reservations. HostLockMap loads the site's maps into it; the Custom maps
 * page gives it the one just made.
 */

const DEFAULT_FILL = "#374151";
const DEFAULT_STROKE = "#101827";
const HOVER_DEBOUNCE_MS = 80;
const NONE: readonly string[] = [];
const AS_IS: ReadonlyMap<string, string> = new Map();

/** Which nations are drawn how (components/nationHighlights.ts). */
export interface NationMapTags {
  /** Red neon: the lock group being edited. */
  activeTags?: readonly string[];
  /** Blue: the other lock groups. */
  otherTags?: readonly string[];
  /** Purple: the group being edited. */
  editingTags?: readonly string[];
  /** Thin blue: the other groups. */
  groupTags?: readonly string[];
  /** Not-playable nations in red… */
  excludedTags?: readonly string[];
  /** …or greyed out, the way players see them. */
  greyTags?: readonly string[];
  /** The yellow glow of a picked nation. */
  selectedTag?: string | null;
  /** Colours in place of the map file's own, by tag. */
  paint?: ReadonlyMap<string, string>;
  /** Another colour for the water. Missing: what the map file says. */
  water?: string | null;
}

export interface NationMapProps extends NationMapTags {
  /** Names the drawing: another one builds the map anew. */
  id: string;
  /** With its world copies (withWorldCopies). */
  data: NationFeatureCollection;
  world: PixelWorld;
  capitals: Record<string, number[]>;
  onNationClick: (nation: NationFeatureProps) => void;
  onHoverChange?: (nation: NationFeatureProps | null) => void;
  focusRequest?: { tag: string; nonce: number } | null;
  /** The view to open on, and who keeps it: for a page that shows several maps in turn. */
  viewRef?: RefObject<ViewIntent | null>;
  onViewChange?: (view: ViewIntent) => void;
  /** More layers and controls, inside the Leaflet map. */
  children?: ReactNode;
}

export default function NationMap({
  id,
  data,
  world,
  capitals,
  activeTags = NONE,
  otherTags = NONE,
  editingTags = NONE,
  groupTags = NONE,
  excludedTags = NONE,
  greyTags = NONE,
  selectedTag = null,
  paint = AS_IS,
  water = data.water ?? null,
  onNationClick,
  onHoverChange,
  focusRequest = null,
  viewRef,
  onViewChange,
  children,
}: NationMapProps) {
  const [hover, setHover] = useState<HoverTarget | null>(null);
  const paddedRenderer = useMemo(() => createPaddedRenderer(), []);
  const mapKey = useMapRemountKey();
  const geoJsonRef = useRef<L.GeoJSON | null>(null);
  const ownViewRef = useRef<ViewIntent | null>(null);
  const hoverTimerRef = useRef<number | null>(null);
  const movingRef = useRef(false);

  // The GeoJSON layer binds its handlers once, so they read these refs.
  const clickRef = useRef(onNationClick);
  const hoverChangeRef = useRef(onHoverChange);
  useEffect(() => {
    clickRef.current = onNationClick;
    hoverChangeRef.current = onHoverChange;
  }, [onNationClick, onHoverChange]);

  useEffect(
    () => () => {
      if (hoverTimerRef.current !== null) window.clearTimeout(hoverTimerRef.current);
    },
    [],
  );

  const crs = useMemo(() => createWorldCrs(world), [world]);

  const handleMotionChange = useCallback((moving: boolean) => {
    movingRef.current = moving;
  }, []);
  const keepView = useCallback((view: ViewIntent) => {
    ownViewRef.current = view;
  }, []);

  const otherWater = water !== null;
  const baseStyle = useCallback(
    (feature?: GeoJSON.Feature<GeoJSON.Geometry, GeoJSON.GeoJsonProperties>): L.PathOptions => {
      const props = feature?.properties as NationFeatureProps | undefined;
      return {
        color: DEFAULT_STROKE,
        weight: 0.8,
        lineJoin: "round",
        lineCap: "round",
        ...landFill((props && paint.get(props.tag)) ?? props?.color ?? DEFAULT_FILL, Boolean(props && (props.painted || paint.has(props.tag))), otherWater),
      };
    },
    [paint, otherWater],
  );

  const onEachFeature = useCallback(
    (feature: GeoJSON.Feature<GeoJSON.Geometry, GeoJSON.GeoJsonProperties>, layer: L.Layer) => {
      const props = feature.properties as NationFeatureProps | undefined;
      const path = layer as L.Polygon;
      if (!props || props.tag === "VOID" || !props.slot_key) {
        path.options.interactive = false;
        return;
      }
      path.options.noClip = true;
      path.on({
        mouseover: () => {
          if (movingRef.current) return;
          if (hoverTimerRef.current !== null) window.clearTimeout(hoverTimerRef.current);
          hoverTimerRef.current = window.setTimeout(() => {
            hoverTimerRef.current = null;
            if (movingRef.current) return;
            setHover({ tag: props.tag, layer: path });
            hoverChangeRef.current?.(props);
          }, HOVER_DEBOUNCE_MS);
        },
        mouseout: () => {
          if (hoverTimerRef.current !== null) window.clearTimeout(hoverTimerRef.current);
          hoverTimerRef.current = null;
          setHover(null);
          hoverChangeRef.current?.(null);
        },
        click: () => clickRef.current(props),
      });
    },
    [],
  );

  const highlightState = useMemo<HighlightState>(
    () => ({
      hover,
      pendingTag: selectedTag,
      coopTag: null,
      coopTags: otherTags,
      selfTags: [],
      lockedTags: activeTags,
      editingTags,
      groupTags,
      excludedTags,
      takenTags: greyTags,
      paint,
    }),
    [hover, activeTags, otherTags, editingTags, groupTags, excludedTags, greyTags, selectedTag, paint],
  );

  const worldWidth = world.maxX - world.minX;
  const worldHeight = world.maxY - world.minY;
  const initialZoom = Math.max(
    0,
    Math.log2(Math.max(window.innerWidth / worldWidth, window.innerHeight / worldHeight)),
  );

  return (
    <MapContainer
      key={`${id}:${mapKey}`}
      crs={crs}
      center={[world.minY + worldHeight / 2, world.minX + worldWidth / 2]}
      zoom={initialZoom}
      maxZoom={MAX_ZOOM}
      maxBoundsViscosity={1.0}
      worldCopyJump
      // A flick glides at most a few hundred px (Leaflet's default has no
      // cap): further than the drawn area around the view and, zoomed in,
      // half the map blinks out until it's redrawn.
      inertiaMaxSpeed={INERTIA_MAX_SPEED}
      zoomSnap={0}
      zoomDelta={0.1}
      doubleClickZoom={false}
      attributionControl={false}
      zoomControl={false}
      className="h-full w-full"
      style={{ background: OCEAN, cursor: "pointer" }}
    >
      <MapSetup world={world} initialViewRef={viewRef ?? ownViewRef} onViewportChange={onViewChange ?? keepView} />
      <Water color={water} />
      <FocusController request={focusRequest} geoJsonRef={geoJsonRef} capitals={capitals} />
      <GeoJSON
        ref={geoJsonRef}
        key={id}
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
      {children}
    </MapContainer>
  );
}
