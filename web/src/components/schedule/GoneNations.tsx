"use client";

import { TriangleAlert } from "lucide-react";
import { scenarioOf, type ScenarioId } from "@/data/scenarioData";
import type { ScenarioNations } from "@/data/scenarioNations";

/** Of these map nations, the names of those that aren't there when a game
 * starts with the newest version of the map's mods. They stay on the map, so a preset or a game can still
 * offer them. */
export function goneSlots(scenarioId: ScenarioId | null, data: ScenarioNations | null, slots: Iterable<readonly [tag: string, slot: string]>): string[] {
  if (!scenarioId || !data?.gone?.length) return [];
  const gone = new Set(data.gone);
  const aliases = scenarioOf(scenarioId).tagAliases;
  return [...new Set([...slots].filter(([tag]) => gone.has(aliases?.[tag] ?? tag)).map(([, slot]) => slot))];
}

/** Says which nations players could reserve and then not find in the game. */
export default function GoneNations({ names, action, onFix }: { names: string[]; action: string; onFix: () => void }) {
  if (names.length === 0) return null;
  const one = names.length === 1;
  return (
    <div role="status" className="gm-cut flex gap-2.5 bg-yellow-950/60 px-3 py-2.5 text-[12.5px] text-yellow-100 [--cut:10px]">
      <TriangleAlert aria-hidden className="mt-px h-4 w-4 shrink-0 text-yellow-300" strokeWidth={1.75} />
      <div className="min-w-0 space-y-2">
        <p>
          <span className="font-semibold">{new Intl.ListFormat("en").format(names)}</span> {one ? "is" : "are"} not there when a game starts with the newest version of the mod. Players could reserve {one ? "it" : "them"} here, but won&apos;t find {one ? "it" : "them"} in the game.
        </p>
        <button type="button" onClick={onFix} className="gm-btn gm-btn-secondary h-8 px-3 text-xs [--cut:7px]">
          {action}
        </button>
      </div>
    </div>
  );
}
