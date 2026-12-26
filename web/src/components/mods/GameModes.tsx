"use client";

/** Main mods are game modes by themselves: which there are, for whom, and
 * making the map each is played on. */

import { Gamepad2, RefreshCw } from "lucide-react";
import { WorkBar } from "@/components/customMaps/parts";
import { andList, count, day } from "@/components/customMaps/words";
import { SectionCard } from "@/components/schedule/ui";
import { isModeMap, modsOf } from "@/lib/mapEditions/editionTypes";
import type { LibraryView } from "@/lib/modLibrary/libraryClient";
import type { ModeCategory } from "@/lib/modModes/modMode";
import type { BuiltInUpdates, MapJob } from "./useBuiltInMaps";

type ModeEntry = LibraryView["modes"][number];

export const modeJob = ({ map, mod }: ModeEntry): MapJob => ({ map, label: mod });
/** Its map has to be made (again). The owner took it off: then it needs none. */
export const needsMap = ({ state, branch }: ModeEntry) => state === "old" && branch !== null;

function tagOf({ state, made, waiting, branch }: ModeEntry): { text: string; look: string; title?: string } {
  if (branch === null) return { text: "Not a game mode", look: "bg-ink-800 text-ink-200" };
  if (state === "lacking") return { text: "Focus trees missing", look: "bg-yellow-950 text-yellow-200", title: "Drop the mod here once more to add them." };
  if (!made) return { text: "Needs its map", look: "bg-yellow-950 text-yellow-200" };
  if (waiting) return { text: "Waiting for approval", look: "bg-sky-950 text-sky-200", title: "It can be picked once GameMaster's owner approves the mod." };
  if (state === "old") return { text: "Map can be updated", look: "bg-yellow-950 text-yellow-200", title: "The mod is newer than its map." };
  return { text: "Ready", look: "bg-emerald-950 text-emerald-200" };
}

export default function GameModes({ view, builtIn, busy, refresh, onMove }: {
  view: LibraryView; builtIn: BuiltInUpdates; busy: boolean; refresh: () => Promise<unknown>; onMove: (key: string, branch: ModeCategory | null) => void;
}) {
  const { work, problems, update } = builtIn;
  const wanting = view.modes.filter(needsMap);
  const isNew = wanting.some(({ made }) => !made);
  if (view.modes.length === 0) return null;
  return (
    <SectionCard
      icon={Gamepad2} title="Game modes from mods"
      subtitle="Every main mod is a game mode by itself. Hosts find it when they schedule a game and in presets, with its own map, nations and focus trees."
    >
      <div className="space-y-3">
        {work && isModeMap(work.map) ? (
          <>
            <WorkBar work={work} />
            <p className="text-xs text-ink-400">About a minute for each map. Keep this page open until the last one is done.</p>
          </>
        ) : wanting.length === 0 ? null : view.mayMake ? (
          <button type="button" disabled={busy} onClick={() => update(wanting.map(modeJob), view.mods, refresh)} className="gm-btn gm-btn-primary">
            <RefreshCw aria-hidden strokeWidth={1.75} /> {isNew ? "Make" : "Update"} {count(wanting.length, "map")}
          </button>
        ) : (
          <p className="text-xs text-ink-400">A host of another server or GameMaster&apos;s owner makes the {wanting.length === 1 ? "map" : "maps"} of {andList(wanting.map(({ mod }) => mod))}.</p>
        )}
        <ul id="mod-modes">
          {view.modes.map((mode) => {
            const { map, mod, made, maker, state, branch } = mode;
            const tag = tagOf(mode);
            const [key] = modsOf(map);
            return (
              <li key={map} className="border-t border-ink-800 py-2 first:border-t-0">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="min-w-44 flex-1">
                    <p className="truncate text-[13.5px] font-semibold text-ink-100">{mod}</p>
                    <p className="text-[11.5px] text-ink-400">
                      {maker && state !== "current" ? `${maker} is making its map` : made ? `Map of ${day(made.at)}, made by ${made.by}` : "Can't be picked before it has a map"}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`gm-tag ${tag.look}`} title={tag.title}>{tag.text}</span>
                    {view.owner && branch !== undefined && (
                      <select
                        aria-label={`Whose hosts ${mod} is for`} value={branch ?? ""} disabled={busy} className="gm-input h-8 py-0 text-[12.5px]"
                        onChange={(event) => onMove(key, (event.target.value || null) as ModeCategory | null)}
                      >
                        <option value="Roleplay">Roleplay</option>
                        <option value="Historical">Historical</option>
                        <option value="">Not a game mode</option>
                      </select>
                    )}
                  </div>
                </div>
                {problems[map] && <p className="mt-1 text-xs text-rose-200">{problems[map]}</p>}
              </li>
            );
          })}
        </ul>
        {view.owner && (
          <p className="border-t border-ink-800 pt-2.5 text-xs text-ink-400">
            Roleplay modes need the RP host rank, Historical ones the HIST rank. To change the majors or names of a mode&apos;s nations, open its map on the Custom maps page.
          </p>
        )}
      </div>
    </SectionCard>
  );
}
