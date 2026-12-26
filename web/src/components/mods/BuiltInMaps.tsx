"use client";

/** The maps that come with GameMaster, and making them again from newer mods. */

import { Map as MapIcon, RefreshCw, Undo2 } from "lucide-react";
import { WorkBar } from "@/components/customMaps/parts";
import { count, day } from "@/components/customMaps/words";
import { SectionCard } from "@/components/schedule/ui";
import { scenarioOf } from "@/data/scenarioData";
import type { MapState } from "@/lib/mapEditions/editionTypes";
import type { LibraryView } from "@/lib/modLibrary/libraryClient";
import type { BuiltInUpdates, MapJob } from "./useBuiltInMaps";
import { isModeMap } from "@/lib/mapEditions/editionTypes";

export const jobOf = ({ map }: Pick<MapState, "map">): MapJob => ({ map, label: scenarioOf(map).label });

const TAGS: Record<MapState["state"], { text: string; look: string; title?: string }> = {
  current: { text: "Up to date", look: "bg-emerald-950 text-emerald-200" },
  old: { text: "Can be updated", look: "bg-yellow-950 text-yellow-200", title: "Its mods are newer than the map." },
  kept: { text: "Taken back", look: "bg-ink-800 text-ink-200", title: "It stays like this until one of its mods has another update." },
  lacking: { text: "", look: "" },
};

function Row({ state, problem, children }: { state: MapState; problem?: string; children: React.ReactNode }) {
  const { made, maker } = state;
  const tag = TAGS[state.state];
  return (
    <li className="border-t border-ink-800 py-2 first:border-t-0">
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13.5px] font-semibold text-ink-100">{scenarioOf(state.map).label}</p>
          <p className="text-[11.5px] text-ink-400">{maker && state.state !== "current" ? `${maker} is updating it` : made ? `Updated on ${day(made.at)} by ${made.by}` : "As it came with GameMaster"}</p>
        </div>
        <span className={`gm-tag ${tag.look}`} title={tag.title}>{tag.text}</span>
        {children}
      </div>
      {made && made.gone.length > 0 && <p className="mt-1 text-xs text-ink-300">Not there when a game starts with its newest mods, so shown as before: {made.gone.join(", ")}.</p>}
      {problem && <p className="mt-1 text-xs text-rose-200">{problem}</p>}
    </li>
  );
}

export default function BuiltInMaps({ view, builtIn, busy, refresh }: { view: LibraryView; builtIn: BuiltInUpdates; busy: boolean; refresh: () => Promise<unknown> }) {
  const { work, problems, update, undo } = builtIn;
  const shown = view.maps.filter(({ state }) => state !== "lacking");
  const lacking = view.maps.filter(({ state }) => state === "lacking");
  const old = shown.filter(({ state }) => state === "old");
  if (shown.length === 0) return null;
  return (
    <SectionCard
      icon={MapIcon} title="Built-in maps"
      subtitle={old.length > 0 ? `${count(old.length, "map")} can show what is new: leaders, national spirits, numbers and focus trees.` : "They show the mods as they are now."}
    >
      <div className="space-y-3">
        {work && !isModeMap(work.map) ? (
          <>
            <WorkBar work={work} />
            <p className="text-xs text-ink-400">About a minute for each map. Keep this page open until the last one is done.</p>
          </>
        ) : old.length === 0 ? null : view.mayMake ? (
          <button type="button" disabled={busy} onClick={() => update(old.map(jobOf), view.mods, refresh)} className="gm-btn gm-btn-primary">
            <RefreshCw aria-hidden strokeWidth={1.75} /> Update {count(old.length, "map")}
          </button>
        ) : (
          <p className="text-xs text-ink-400">A host of another server or GameMaster&apos;s owner updates these.</p>
        )}
        <ul id="built-in-maps">
          {shown.map((state) => (
            <Row key={state.map} state={state} problem={problems[state.map]}>
              {view.owner && state.state === "kept" && (
                <button
                  type="button" disabled={busy} title="Show what is new after all" className="gm-btn gm-btn-quiet h-7 px-2.5 text-xs [--cut:6px]"
                  onClick={() => update([jobOf(state)], view.mods, refresh)}
                >
                  <RefreshCw aria-hidden strokeWidth={1.75} /> Update
                </button>
              )}
              {view.owner && state.made && (
                <button
                  type="button" disabled={busy} title="Back to how this map was before its last update" className="gm-btn gm-btn-quiet h-7 px-2.5 text-xs [--cut:6px]"
                  onClick={() => window.confirm(`Take back the last update of the map ${scenarioOf(state.map).label} for every server?`) && undo(state, refresh)}
                >
                  <Undo2 aria-hidden strokeWidth={1.75} /> Undo
                </button>
              )}
            </Row>
          ))}
        </ul>
        {lacking.length > 0 && (
          <p className="border-t border-ink-800 pt-2.5 text-xs text-ink-400">
            As they came with GameMaster until someone adds their mods: {lacking.map(({ map }) => scenarioOf(map).label).join(", ")}. Borders and names of nations never change by themselves.
          </p>
        )}
      </div>
    </SectionCard>
  );
}
