"use client";

/* eslint-disable @next/next/no-img-element -- a small game picture, already WebP */

import { useState, type ComponentType } from "react";
import type { ScenarioId } from "@/data/scenarioData";
import { savedNote, useFocusFile } from "@/lib/focusTrees/source";
import { FOCUS_BUTTON, LOOK, TYPEWRITER } from "./look";

export interface OwnTree {
  file: string;
  /** Which moment and mods it shows. */
  note: string;
}

interface FocusTreeButtonProps {
  scenarioId: ScenarioId;
  tag: string;
  nation: string;
  flagUrl: string;
  /** Mods of the game that this map's trees don't have. */
  otherMods?: string[];
  /** Another tree than the map's, for a game with its own rules (the Great Game). */
  ownTree?: OwnTree | null;
  className?: string;
}

type WindowProps = { file: string; nation: string; note: string; flagUrl: string; onClose: () => void };

/** Which moment and mods the trees of a map show. */
const NOTES: Partial<Record<string, string>> = {
  vanilla_1936: "1 January 1936, the game without mods",
  road_to_56: "1 January 1936, Road to 56 without sub-mods",
  road_to_56_tk: "1 January 1936, with the Roleplay and TommyKay sub-mods",
  kaiserreich: "1 January 1936, Kaiserreich without sub-mods",
  modern_md: "1 January 2000, Millennium Dawn without sub-mods",
  modern_nv: "1 January 2000, Novum Vexillum without sub-mods",
  modern_tfr: "1 January 2020, The Fire Rises without sub-mods",
  tfb: "1 January 1936, with the Cope sub-mod",
  oak: "1 January 1936, Hearts of Oak 2 without sub-mods",
  horst: "1 January 1936, Horstorical without sub-mods",
  bffu: "1 January 1936, BFFU 2 without sub-mods",
  old_world_blues: "1 January 2275, Old World Blues without sub-mods",
  equestria: "1 January 1007, Equestria at War without sub-mods",
  lord_of_the_rings: "1 January 3018, Lord of the Rings without sub-mods",
};

function noteFor(scenarioId: ScenarioId, otherMods: string[]): string {
  const note = savedNote(scenarioId) ?? NOTES[scenarioId] ?? "";
  if (otherMods.length === 0) return note;
  const names = otherMods.length > 2 ? `${otherMods.length} other mods` : otherMods.join(" and ");
  return `${note}. This game also has ${names}, which can change it.`;
}

/** Opens the nation's focus tree, looking like the game's own button for it.
 * Nothing on maps and nations without one. */
export default function FocusTreeButton({ scenarioId, tag, nation, flagUrl, otherMods = [], ownTree = null, className = "" }: FocusTreeButtonProps) {
  const usual = useFocusFile(scenarioId, tag);
  const file = ownTree?.file ?? usual;
  // The window's code comes with the first click: most visitors never need it.
  const [Window, setWindow] = useState<ComponentType<WindowProps> | null>(null);
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!file) return null;

  const show = () => {
    setOpen(true);
    setFailed(false);
    if (Window) return;
    import("./FocusWindow").then(
      (code) => setWindow(() => code.default),
      () => {
        setOpen(false);
        setFailed(true);
      },
    );
  };
  return (
    <>
      <button
        type="button"
        className={`flex h-[83px] w-full cursor-pointer items-center text-left transition-[filter] hover:brightness-125 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ffbd00] active:brightness-90 ${className}`}
        style={FOCUS_BUTTON}
        aria-haspopup="dialog"
        aria-busy={open && !Window}
        onClick={show}
      >
        <span className="flex w-[100px] shrink-0 justify-center">
          <img src={LOOK.unity} alt="" width={84} height={77} className="drop-shadow-[0_2px_3px_#000a]" />
        </span>
        <span className="min-w-0 flex-1 pr-3">
          <span className="block text-[27px] leading-none" style={TYPEWRITER}>
            Focus tree
          </span>
          <span className="mt-1.5 block text-[12.5px] leading-tight text-[#f3e8d6] [text-shadow:0_1px_2px_#000]">
            {failed ? "It didn't open. Try again" : "Every focus, path and reward"}
          </span>
        </span>
      </button>
      {open && Window && <Window key={file} file={file} nation={nation} note={ownTree?.note ?? noteFor(scenarioId, otherMods)} flagUrl={flagUrl} onClose={() => setOpen(false)} />}
    </>
  );
}
