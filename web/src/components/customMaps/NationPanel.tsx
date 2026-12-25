"use client";

import { ArrowLeft, TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useMemo, type ReactNode } from "react";
import ColorPicker from "@/components/ColorPicker";
import NationFacts from "@/components/NationFacts";
import { Toggle } from "@/components/schedule/ui";
import type { ResourceInfo } from "@/data/resources";
import { placeholderFlag, placeholderPortrait, type CountryScenarioData, type IdeologyInfo } from "@/data/scenarioData";
import { Note } from "./parts";
import { andList, usedColors } from "./words";
import { usePictures } from "./pictures";
import type { MadeMap, MapMaker } from "./useMapMaker";

/** Holds a picture's place until it is there. */
const BLANK = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

/** One nation, opened over the panel: its name on top, then what players see. */
export function NationSheet({
  name,
  flagUrl,
  scenario,
  ideologies,
  resources,
  belowSpirits,
  onBack,
  children,
}: {
  name: string;
  flagUrl: string;
  /** Null while it loads. */
  scenario: CountryScenarioData | null;
  ideologies?: Record<string, IdeologyInfo>;
  resources?: Record<string, ResourceInfo>;
  belowSpirits?: ReactNode;
  onBack: () => void;
  children?: ReactNode;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onBack();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onBack]);
  return (
    <section id="nation" aria-label={name} className="roster-scroll h-full space-y-4 overflow-y-auto p-3.5">
      <div>
        <button type="button" onClick={onBack} className="gm-btn gm-btn-quiet -ml-2 h-8 px-2 text-xs">
          <ArrowLeft aria-hidden strokeWidth={1.75} /> Back
        </button>
        <div className="mt-2 flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- small, and often made in this tab */}
          <img src={flagUrl || BLANK} alt="" className="gm-cut h-10 w-16 shrink-0 bg-ink-800 object-cover [--cut:7px]" />
          <h2 className="gm-title min-w-0 break-words text-[28px]">{name}</h2>
        </div>
      </div>
      {children}
      <div className="space-y-[18px]">
        <h3 className="border-t border-ink-800 pt-4 text-sm font-semibold text-ink-100">What players see</h3>
        {scenario ? <NationFacts scenario={scenario} ideologies={ideologies} resources={resources} belowSpirits={belowSpirits} /> : <p className="text-xs text-ink-500">Loading nation details…</p>}
      </div>
    </section>
  );
}

/** A nation of the map being made, with its two switches. */
export default function NationPanel({ maker, made, tag, onBack }: { maker: MapMaker; made: MadeMap; tag: string; onBack: () => void }) {
  const nation = made.map.nations[tag];
  const choice = maker.nations.find((entry) => entry.tag === tag);
  const raw = made.scenario.nations[tag];
  const paths = useMemo(() => [...new Set([nation.flag, nation.portrait, ...nation.spirits.map((spirit) => spirit.icon)])].filter((path) => path !== null), [nation]);
  // Flags are shown larger than the game draws them.
  const widthOf = useCallback((path: string) => (path === nation.flag ? 256 : undefined), [nation]);
  const pictures = usePictures(made.pictures, paths, widthOf);
  const scenario = useMemo((): CountryScenarioData => {
    const picture = (path: string | null | undefined, missing: string) => (!path ? missing : pictures ? (pictures.get(path) ?? missing) : BLANK);
    return {
      ...raw,
      flagUrl: picture(nation.flag, placeholderFlag(tag)),
      leader: { ...raw.leader, portraitUrl: picture(nation.portrait, placeholderPortrait(nation.leaderName, tag)) },
      nationalSpirits: raw.nationalSpirits.map((spirit, index) => ({ ...spirit, iconUrl: picture(nation.spirits[index]?.icon, "") || undefined })),
    };
  }, [raw, nation, tag, pictures]);
  const doubts = made.map.doubts.filter((doubt) => doubt.tag === tag);
  const set = (patch: Parameters<MapMaker["choose"]>[1]) => maker.choose(new Set([tag]), patch);
  const alike = choice?.color ? maker.alikeIn(tag, choice.color) : [];
  return (
    <NationSheet name={choice?.name ?? nation.name} flagUrl={scenario.flagUrl} scenario={scenario} ideologies={made.scenario.ideologies} resources={made.scenario.resources} onBack={onBack}>
      {choice && (
        <div className="gm-cut space-y-3 bg-ink-900 p-3.5 [--cut:10px]">
          <Toggle checked={choice.playable} onChange={(playable) => set({ playable })} label="Playable" description={choice.playable ? "Players can reserve it." : "On the map, but greyed out."} />
          <Toggle checked={choice.major} onChange={(major) => set({ major })} label="Major" description="Listed first, and follows the rules for majors." />
          <div className="border-t border-ink-800 pt-3">
            <p className="mb-2 text-[13px] font-semibold text-ink-100">Colour on the map</p>
            <ColorPicker label={choice.name} value={choice.color ?? null} onChange={(color) => set({ color })} normal="Game's own" used={usedColors(maker.nations)} disabled={maker.work !== null} />
            {alike.length > 0 && (
              <p role="status" className="mt-2 flex items-start gap-2 text-xs text-yellow-200">
                <TriangleAlert aria-hidden className="mt-px h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                Almost the same as its neighbour{alike.length === 1 ? "" : "s"} {andList(alike)}.
              </p>
            )}
          </div>
        </div>
      )}
      {doubts.length > 0 && (
        <Note tone="warning" icon={TriangleAlert}>
          {doubts.map((doubt, index) => (
            <p key={index}>{doubt.message}</p>
          ))}
        </Note>
      )}
    </NationSheet>
  );
}
