"use client";

import { ArrowLeft, Info, Save, TriangleAlert, Undo2 } from "lucide-react";
import { useCallback, useEffect, useId, useMemo, useState, type ReactNode } from "react";
import ColorPicker from "@/components/ColorPicker";
import NationFacts from "@/components/NationFacts";
import FocusTreeButton from "@/components/focus/FocusTreeButton";
import { Toggle } from "@/components/schedule/ui";
import type { ResourceInfo } from "@/data/resources";
import { LONGEST_NAME, nameProblem } from "@/lib/customMaps/nationNames";
import type { SavedNation } from "@/lib/customMaps/savedMap";
import { groupDoubts } from "@/lib/mapReader/doubts";
import { customScenario, placeholderFlag, placeholderPortrait, type CountryScenarioData, type IdeologyInfo } from "@/data/scenarioData";
import { Coded, DoubtText, ForModMakers } from "./DoubtText";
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

/** What players call the nation. It is also its reservation, so a name is only
 * taken when it can't be mixed up with another nation's. */
function NameField({ nation, nations, disabled, onRename }: { nation: SavedNation; nations: readonly SavedNation[]; disabled: boolean; onRename: (name: string | null) => void }) {
  /** While typing. Null: as it is. */
  const [typed, setTyped] = useState<string | null>(null);
  /** The last name that couldn't be used, and why. */
  const [refused, setRefused] = useState<string | null>(null);
  const wanted = typed === null ? nation.name : typed.replace(/\s+/g, " ").trim();
  const id = useId();
  const problemOf = (name: string) => {
    const wrong = name === nation.name ? null : nameProblem(nation.tag, name, nations);
    return wrong && `“${name}” can't be used. ${wrong}`;
  };
  const problem = typed === null || wanted === "" ? null : problemOf(wanted);
  const take = (name: string) => {
    const wrong = problemOf(name);
    if (wrong) setRefused(wrong);
    else if (name !== nation.name) onRename(name === nation.gameName ? null : name);
    setTyped(null);
  };
  const said = problem ?? refused;
  // Leaving the field takes the name, and nothing may move then: that is often
  // a click on something below.
  return (
    <div>
      <div className="flex h-7 items-center justify-between gap-3">
        <label htmlFor={id} className="shrink-0 text-[13px] font-semibold text-ink-100">Name, as players see it</label>
        {nation.gameName && (
          <button type="button" disabled={disabled} title={`Back to ${nation.gameName}`} onClick={() => take(nation.gameName ?? nation.name)} className="gm-btn gm-btn-quiet -mr-2 h-7 min-w-0 px-2 text-xs">
            <Undo2 aria-hidden strokeWidth={1.75} /> <span className="truncate">Back to {nation.gameName}</span>
          </button>
        )}
      </div>
      <input
        id={id} type="text" className="gm-input mt-1 w-full" value={typed ?? nation.name} maxLength={LONGEST_NAME} disabled={disabled} spellCheck={false} autoComplete="off"
        aria-invalid={problem !== null || undefined} aria-describedby={said ? "name-problem" : undefined}
        onChange={(event) => {
          setTyped(event.target.value);
          setRefused(null);
        }}
        // An emptied field is the name it had.
        onBlur={() => (wanted === "" ? setTyped(null) : take(wanted))}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
          if (event.key !== "Escape" || typed === null) return;
          // Only what was typed goes, not the panel around it.
          event.stopPropagation();
          setTyped(null);
        }}
      />
      {said && (
        <p id="name-problem" role="status" className="mt-1.5 flex items-start gap-2 text-xs text-yellow-200">
          <TriangleAlert aria-hidden className="mt-px h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
          <span className="min-w-0 break-words">{said}</span>
        </p>
      )}
    </div>
  );
}

/** Focus trees are made with the saved map. Until then this says so, where
 * they will be. */
function FocusTreeOf({ maker, tag, nation, flagUrl }: { maker: MapMaker; tag: string; nation: string; flagUrl: string }) {
  const { editing, justSaved, lacking } = maker;
  // The map as it was saved last, when that is what's on screen.
  const saved = editing ?? (justSaved && typeof justSaved.trees === "number" ? justSaved : null);
  const majorTags = (editing ?? maker).nations.filter((entry) => entry.major).map((entry) => entry.tag);
  if (saved) return <FocusTreeButton key={saved.id} scenarioId={customScenario({ id: saved.id, name: saved.name, majorTags })} tag={tag} nation={nation} flagUrl={flagUrl} />;
  return (
    <section>
      <h3 className="mb-2 text-xs font-semibold text-ink-500">Focus tree</h3>
      {lacking.trees.length > 0 ? (
        <Note tone="warning" icon={TriangleAlert}>
          <p>This map will have no focus trees: the library doesn&apos;t have those of {andList(lacking.trees)} yet. Add {lacking.trees.length === 1 ? "it" : "them"} again under Mods.</p>
        </Note>
      ) : (
        <p className="gm-cut flex items-start gap-2.5 bg-ink-900 p-3 text-xs text-ink-300 [--cut:8px]">
          <Save aria-hidden className="mt-px h-4 w-4 shrink-0 text-brand-400" strokeWidth={1.75} />
          Focus trees are made when you save the map. After that, you and the players can open them here.
        </p>
      )}
    </section>
  );
}

/** A nation of the map being made, with what the host decides about it. */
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
  const doubts = groupDoubts(made.map.doubts.filter((doubt) => doubt.tag === tag));
  const set = (patch: Parameters<MapMaker["choose"]>[1]) => maker.choose(new Set([tag]), patch);
  const alike = choice?.color ? maker.alikeIn(tag, choice.color) : [];
  return (
    <NationSheet name={choice?.name ?? nation.name} flagUrl={scenario.flagUrl} scenario={scenario} ideologies={made.scenario.ideologies} resources={made.scenario.resources} onBack={onBack}
      belowSpirits={<FocusTreeOf maker={maker} tag={tag} nation={choice?.name ?? nation.name} flagUrl={scenario.flagUrl} />}
    >
      {choice && (
        <div className="gm-cut space-y-3 bg-ink-900 p-3.5 [--cut:10px]">
          <NameField nation={choice} nations={maker.nations} disabled={maker.work !== null} onRename={(name) => set({ name })} />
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
      {doubts.map((group) => (
        <Note key={group.kind} tone={group.needsLook ? "warning" : "info"} icon={group.needsLook ? TriangleAlert : Info}>
          <p className="font-semibold text-ink-100">{group.title}</p>
          {group.doubts.flatMap(({ lines }) => lines ?? []).map((line) => (
            <p key={line}>
              <Coded text={line} />
            </p>
          ))}
          <DoubtText group={group} />
          <ForModMakers details={group.details} />
        </Note>
      ))}
    </NationSheet>
  );
}
