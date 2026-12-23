"use client";

import L from "leaflet";
import { FileUp, Map as MapIcon, Maximize, Minus, Plus, TriangleAlert } from "lucide-react";
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CircleMarker, useMap } from "react-leaflet";
import NationMap from "@/components/NationMap";
import { OCEAN } from "@/components/MapViewer";
import HostLockMap from "@/components/schedule/HostLockMap";
import { Segmented } from "@/components/schedule/ui";
import type { ListedMap } from "@/lib/customMaps/savedMap";
import type { NationFeatureProps } from "@/lib/types";
import { PickButton, WorkBar } from "./parts";
import { scenarioOfSaved } from "./SavedMapPanel";
import type { MadeMap, MapMaker } from "./useMapMaker";
import { count, gameDay } from "./words";

/** What a click on the map does. */
export type Tool = "look" | "playable" | "major";

const NO_TAGS: readonly string[] = [];
const nothing = () => {};

/** The world before it belongs to anyone: every nation's land in one colour. */
const BlankWorld = memo(function BlankWorld() {
  const [world, setWorld] = useState<{ width: number; height: number; land: string } | null>(null);
  useEffect(() => {
    let gone = false;
    fetch("/landing/map-vanilla.json")
      .then((answer) => answer.json() as Promise<{ width: number; height: number; nations: { d: string }[] }>)
      .then(({ width, height, nations }) => !gone && setWorld({ width, height, land: nations.map((nation) => nation.d).join("") }))
      .catch(() => {}); // Only the backdrop.
    return () => {
      gone = true;
    };
  }, []);
  if (!world) return null;
  return (
    <svg aria-hidden viewBox={`0 0 ${world.width} ${world.height}`} preserveAspectRatio="xMidYMid slice" className="absolute inset-0 h-full w-full">
      <path d={world.land} fill="#1d2f33" stroke={OCEAN} strokeWidth={0.7} vectorEffect="non-scaling-stroke" />
    </svg>
  );
});

function ZoomButtons() {
  const map = useMap();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (box.current) L.DomEvent.disableClickPropagation(box.current);
  }, []);
  const button = "gm-btn gm-btn-quiet h-9 w-9 bg-ink-950 p-0 [--cut:7px]";
  return (
    <div ref={box} className="absolute right-3 top-3 z-[940] flex cursor-default flex-col gap-1">
      <button type="button" aria-label="Zoom in" title="Zoom in" className={button} onClick={() => map.setZoom(Math.min(map.getMaxZoom(), map.getZoom() + 0.8))}>
        <Plus aria-hidden strokeWidth={1.75} />
      </button>
      <button type="button" aria-label="Zoom out" title="Zoom out" className={button} onClick={() => map.setZoom(Math.max(map.getMinZoom(), map.getZoom() - 0.8))}>
        <Minus aria-hidden strokeWidth={1.75} />
      </button>
      <button type="button" aria-label="Show the whole map" title="Show the whole map" className={button} onClick={() => map.setZoom(map.getMinZoom())}>
        <Maximize aria-hidden strokeWidth={1.75} />
      </button>
    </div>
  );
}

/** The picked nation's capital: players' pictures sit there on the live map. */
function CapitalDot({ made, tag }: { made: MadeMap; tag: string }) {
  const point = made.scenario.capitals[tag];
  if (!point) return null;
  const width = made.world.maxX - made.world.minX;
  return [-width, 0, width].map((shift) => (
    <CircleMarker key={shift} center={[point[1], point[0] + shift]} radius={4} interactive={false} pane="markerPane" pathOptions={{ color: "#101827", weight: 1.5, fillColor: "#fff", fillOpacity: 1 }} />
  ));
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <span className="flex items-center gap-2 whitespace-nowrap">
      <span aria-hidden className="gm-cut h-3 w-3 shrink-0 [--cut:3px]" style={{ background: color }} />
      {label}
    </span>
  );
}

/** Before there is a map: what to do first. The whole page takes drops. */
function Invitation({ maker, canMake, onMake }: { maker: MapMaker; canMake: boolean; onMake: () => void }) {
  const { save, ticked, busy, match } = maker;
  const ready = canMake;
  const mods = ticked.size > 0 ? `with ${count(ticked.size, "mod")}` : "on the plain game";
  return (
    <div className="relative max-w-[560px] p-6 sm:p-9">
      <h1 className="gm-title text-balance text-[clamp(38px,5.4vw,68px)] leading-[0.92]">
        {save ? (gameDay(save.date) ?? "Your save is ready") : ready ? "Ready to draw" : "Drop a save game anywhere"}
      </h1>
      <p className="mt-4 max-w-[46ch] text-[15px] leading-relaxed text-ink-300">
        {save
          ? `${save.name}, played ${mods}. Make the map to see who owns what.`
          : ready
            ? `The opening day, played ${mods}. Drop a save game if you want a later moment instead.`
            : "GameMaster reads its nations, borders, leaders and armies, and turns them into a live map your players can reserve on."}
      </p>
      {match && match.missing.length > 0 && (
        <p className="mt-3 flex items-start gap-2 text-[13px] text-yellow-200">
          <TriangleAlert aria-hidden className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} /> {count(match.missing.length, "mod")} from this save {match.missing.length === 1 ? "is" : "are"} not in the library yet.
        </p>
      )}
      <div className="mt-6 flex flex-wrap items-center gap-2.5">
        {ready ? (
          <button type="button" onClick={onMake} className="gm-btn gm-btn-primary h-11 px-6 text-[15px]">
            <MapIcon aria-hidden strokeWidth={1.75} /> Make the map
          </button>
        ) : (
          <PickButton id="first-save" icon={FileUp} label="Pick a save" disabled={busy} onWait={maker.setWork} onPick={maker.pickSave} className="gm-btn-primary h-11 px-6 text-[15px]" />
        )}
      </div>
      {!ready && <p className="mt-4 text-[13px] text-ink-400">Playing with a mod that isn&apos;t in the library? Drop its folder here too.</p>}
    </div>
  );
}

/** The big map: blank at first, then the one being made, or a saved one. */
export default function Stage({
  maker,
  viewing,
  selected,
  focus,
  tool,
  onTool,
  onSelect,
  canMake,
  onMake,
  children,
}: {
  maker: MapMaker;
  viewing: ListedMap | null;
  selected: string | null;
  focus: { tag: string; nonce: number } | null;
  tool: Tool;
  onTool: (tool: Tool) => void;
  onSelect: (tag: string) => void;
  /** Everything a map needs is there. */
  canMake: boolean;
  onMake: () => void;
  /** What sits along the bottom edge. */
  children?: ReactNode;
}) {
  const { made, nations, choose, work } = maker;
  const [hovered, setHovered] = useState<NationFeatureProps | null>(null);
  const shown = viewing ? viewing.nations : nations;
  const hoverHere = hovered && shown.find((nation) => nation.tag === hovered.tag);

  const click = useCallback(
    ({ tag }: NationFeatureProps) => {
      const nation = nations.find((entry) => entry.tag === tag);
      if (tool === "look" || viewing || !nation) onSelect(tag);
      else choose(new Set([tag]), tool === "playable" ? { playable: !nation.playable } : { major: !nation.major });
    },
    [nations, tool, viewing, choose, onSelect],
  );
  const offTags = useMemo(() => shown.filter((nation) => !nation.playable).map((nation) => nation.tag), [shown]);
  const majorTags = useMemo(() => shown.filter((nation) => nation.major).map((nation) => nation.tag), [shown]);
  const drawing = {
    greyTags: offTags,
    groupTags: tool === "major" && !viewing ? majorTags : NO_TAGS,
    selectedTag: selected,
    onNationClick: click,
    onHoverChange: setHovered,
    focusRequest: focus,
  };

  let hint = "";
  if (hoverHere) {
    if (viewing || tool === "look") hint = hoverHere.major ? "Major" : hoverHere.playable ? "" : "Not playable";
    else if (tool === "playable") hint = hoverHere.playable ? "Click to make it not playable" : "Click to make it playable";
    else hint = hoverHere.major ? "Click: no longer a major" : "Click to make it a major";
  }
  return (
    <section aria-label="Map" data-tour="maps.stage" className="absolute inset-0 overflow-hidden" style={{ background: OCEAN }}>
      <BlankWorld />
      {viewing ? (
        <div key={viewing.id} id="map" className="gm-map-reveal absolute inset-0">
          <HostLockMap {...drawing} scenarioId={scenarioOfSaved(viewing)} onNationsChange={nothing}>
            <ZoomButtons />
          </HostLockMap>
        </div>
      ) : made ? (
        <div key={made.number} id="map" className="gm-map-reveal absolute inset-0">
          <NationMap {...drawing} id={String(made.number)} data={made.data} world={made.world} capitals={made.scenario.capitals}>
            <ZoomButtons />
            {selected && <CapitalDot made={made} tag={selected} />}
          </NationMap>
        </div>
      ) : null}

      {made && !viewing && (
        <div className="pointer-events-none absolute left-3 right-14 top-3 z-[940] flex flex-wrap items-center gap-2 *:pointer-events-auto">
          <div data-tour="maps.tools" className="gm-cut flex items-center gap-2.5 bg-ink-950 py-1 pl-3 pr-1 text-xs text-ink-300 [--cut:9px]">
            <span className="hidden whitespace-nowrap xl:inline">Clicking a nation</span>
            <div className="w-[270px]">
              <Segmented<Tool>
                ariaLabel="What clicking a nation does" size="sm" value={tool} onChange={onTool}
                options={[
                  { value: "look", label: "Opens it" },
                  { value: "playable", label: "Playable" },
                  { value: "major", label: "Major" },
                ]}
              />
            </div>
          </div>
          {(offTags.length > 0 || tool === "major") && (
            <div className="gm-cut flex h-10 items-center gap-4 bg-ink-950 px-3 text-xs text-ink-300 [--cut:9px]">
              {offTags.length > 0 && <Legend color="#6b7280" label="Not playable" />}
              {tool === "major" && <Legend color="#3cc4ff" label="Major" />}
            </div>
          )}
        </div>
      )}

      <div className="roster-scroll pointer-events-none absolute inset-x-0 bottom-0 z-[950] flex max-h-full flex-col">
        {hoverHere && (
          <p className="gm-cut mx-auto mb-3 whitespace-nowrap bg-ink-950 px-3.5 py-1.5 text-xs font-semibold text-ink-100 shadow-[inset_0_0_0_1px_var(--color-ink-700)]">
            {hoverHere.name}
            {hint && <span className="ml-2 font-normal text-ink-400">{hint}</span>}
          </p>
        )}
        {!viewing && !made && !work && (
          <div className="roster-scroll pointer-events-auto min-h-0 overflow-y-auto">
            <Invitation maker={maker} canMake={canMake} onMake={onMake} />
          </div>
        )}
        <div className="shrink-0 *:pointer-events-auto">{children}</div>
      </div>

      {work && (
        <div className={`absolute inset-0 z-[960] grid place-items-center p-6 ${made || viewing ? "bg-ink-950/60" : ""}`}>
          <div className="gm-plate w-full max-w-[420px] p-5">
            <WorkBar work={work} />
          </div>
        </div>
      )}
    </section>
  );
}

