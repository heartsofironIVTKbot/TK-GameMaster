"use client";

import { ArrowLeft, CalendarPlus, Pencil, RefreshCw, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import FocusTreeButton from "@/components/focus/FocusTreeButton";
import { Spinner } from "@/components/schedule/ui";
import { customScenario, placeholderFlag, type ScenarioId } from "@/data/scenarioData";
import { useScenarioNations } from "@/data/scenarioNations";
import type { ListedMap } from "@/lib/customMaps/savedMap";
import { removeMap } from "@/lib/customMaps/savedMapClient";
import { NationSheet } from "./NationPanel";
import { count, day, gameDay } from "./words";

export const scenarioOfSaved = ({ id, name, nations }: ListedMap): ScenarioId =>
  customScenario({ id, name, majorTags: nations.filter((nation) => nation.major).map((nation) => nation.tag) });

/** A saved map, to look at. */
export default function SavedMapPanel({
  map,
  playable,
  ofMode,
  selected,
  onSelect,
  onBack,
  onRemoved,
  onChange,
  onRenew,
  loses,
}: {
  map: ListedMap;
  /** Games on this server can be played on it. */
  playable: boolean;
  /** It is the map of a mod's game mode. */
  ofMode: boolean;
  selected: string | null;
  onSelect: (tag: string | null, focus?: boolean) => void;
  onBack: () => void;
  onRemoved: () => Promise<void>;
  /** Null: something else is being worked on. */
  onChange: (() => void) | null;
  /** Null: its mods have nothing newer, or it was made from a save. */
  onRenew: (() => void) | null;
  /** What isn't saved yet, and gone when another map takes its place. */
  loses: string | null;
}) {
  const scenarioId = scenarioOfSaved(map);
  const contents = useScenarioNations(scenarioId);
  /** Waits for a yes, because something else would be lost. */
  const [wants, setWants] = useState<"change" | "renew" | null>(null);
  const [asking, setAsking] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const flagOf = (tag: string) => contents?.nations[tag]?.flagUrl ?? placeholderFlag(tag);
  const nation = selected ? map.nations.find((entry) => entry.tag === selected) : null;
  if (nation) {
    return (
      <NationSheet name={nation.name} flagUrl={flagOf(nation.tag)} scenario={contents?.nations[nation.tag] ?? null} ideologies={contents?.ideologies} resources={contents?.resources} onBack={() => onSelect(null)}
        belowSpirits={<FocusTreeButton key={nation.tag} scenarioId={scenarioId} tag={nation.tag} nation={nation.name} flagUrl={flagOf(nation.tag)} />}
      >
        <p className="text-[13px] text-ink-400">{nation.major ? "A major on this map." : nation.playable ? "Playable on this map." : "Not playable: on the map, but greyed out."}</p>
      </NationSheet>
    );
  }
  const remove = async () => {
    setRemoving(true);
    setError(null);
    try {
      await removeMap(map.id);
      await onRemoved();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
      setRemoving(false);
    }
  };
  const start = { change: onChange, renew: onRenew };
  const press = (what: "change" | "renew") => (loses ? setWants(what) : start[what]?.());
  const question = (what: "change" | "renew") =>
    wants === what && loses ? (
      <div role="alertdialog" aria-label={`Drop ${loses}?`} className="mt-2.5">
        <p className="text-[13px] text-yellow-200">This drops {loses}.</p>
        <div className="mt-2 flex gap-2">
          <button type="button" disabled={!start[what]} onClick={() => start[what]?.()} className="gm-btn gm-btn-danger h-9 px-3 text-[13px]">
            Go ahead
          </button>
          <button type="button" onClick={() => setWants(null)} className="gm-btn gm-btn-quiet h-9 px-3 text-[13px]">
            Keep it
          </button>
        </div>
      </div>
    ) : null;
  const open = map.nations.filter((entry) => entry.playable);
  const facts: [string, string][] = [
    ["Shows", gameDay(map.date) ?? "The start of the game"],
    ["Mods", map.mods.length > 0 ? map.mods.join(", then ") : "None, the plain game"],
    ["Playable", `${open.length} of ${count(map.nations.length, "nation")}`],
    ["Saved", `${day(map.addedAt)} by ${map.addedBy}`],
  ];
  return (
    <>
      <div className="roster-scroll min-h-0 flex-1 space-y-4 overflow-y-auto p-3.5">
        <div>
          <button type="button" onClick={onBack} className="gm-btn gm-btn-quiet -ml-2 h-8 px-2 text-xs">
            <ArrowLeft aria-hidden strokeWidth={1.75} /> Back to making a map
          </button>
          <h2 className="gm-title mt-2 break-words text-[30px]">{map.name}</h2>
        </div>
        <dl className="gm-cut divide-y divide-ink-800 bg-ink-900 px-3.5 py-1 [--cut:10px]">
          {facts.map(([label, text]) => (
            <div key={label} className="flex gap-3 py-2 text-[13px]">
              <dt className="w-24 shrink-0 text-ink-400">{label}</dt>
              <dd className="min-w-0 flex-1 break-words text-ink-100">{text}</dd>
            </div>
          ))}
        </dl>
        <div className="gm-cut bg-ink-900 px-3.5 py-3 [--cut:10px]">
          <p className="text-[13px] text-ink-300">{ofMode && "Everyone plays this game mode on it. "}Names, colours, the water, the majors and who can be played. Games already scheduled on this map keep it as it is.</p>
          {question("change") ?? (
            <button type="button" disabled={!onChange} onClick={() => press("change")} className="gm-btn gm-btn-secondary mt-2.5 h-9 px-3 text-[13px]">
              <Pencil aria-hidden strokeWidth={1.75} /> Change it
            </button>
          )}
        </div>
        {onRenew && (
          <div className="gm-cut bg-sky-950/60 px-3.5 py-3 [--cut:10px]">
            <p className="text-[13px] text-ink-100">Its mods were updated since. Make it again with the newest ones: your names, colours and playable nations stay, and you see it before you save.</p>
            {question("renew") ?? (
              <button type="button" onClick={() => press("renew")} className="gm-btn gm-btn-secondary mt-2.5 h-9 px-3 text-[13px]">
                <RefreshCw aria-hidden strokeWidth={1.75} /> Make it again
              </button>
            )}
          </div>
        )}
        <div>
          <h3 className="text-sm font-semibold text-ink-100">Nations</h3>
          <ul className="mt-2">
            {map.nations.map((entry) => (
              <li key={entry.tag} className="[content-visibility:auto] [contain-intrinsic-size:auto_32px]">
                <button
                  type="button" onClick={() => onSelect(entry.tag, true)}
                  className="flex w-full items-center gap-2.5 py-1.5 text-left text-[13.5px] hover:text-brand-300 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink-100"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- small and already the right size */}
                  <img src={flagOf(entry.tag)} alt="" loading="lazy" className={`h-5 w-8 shrink-0 bg-ink-800 object-cover ${entry.playable ? "" : "opacity-40 grayscale"}`} />
                  <span className={`min-w-0 flex-1 truncate ${entry.playable ? "" : "text-ink-500"}`}>{entry.name}</span>
                  <span className="text-xs text-ink-400">{entry.major ? "Major" : entry.playable ? "" : "Not playable"}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <footer className="shrink-0 space-y-2 border-t border-ink-800 px-3.5 py-3">
        {error && <p role="alert" className="gm-cut bg-rose-950/70 px-3 py-1.5 text-xs text-rose-100">{error}</p>}
        {asking ? (
          <div role="alertdialog" aria-label={`Remove ${map.name}?`}>
            <p className="text-[13px] text-ink-100">
              Remove <b className="font-semibold">{map.name}</b>? It goes off the list for every host. Games already scheduled on it keep it.
            </p>
            <div className="mt-2.5 flex gap-2">
              <button type="button" disabled={removing} onClick={() => void remove()} className="gm-btn gm-btn-danger">
                {removing ? <Spinner className="h-3.5 w-3.5" /> : <Trash2 aria-hidden strokeWidth={1.75} />} {removing ? "Removing" : "Remove the map"}
              </button>
              <button type="button" disabled={removing} onClick={() => setAsking(false)} className="gm-btn gm-btn-quiet">
                Keep it
              </button>
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2">
            {map.removable ? (
              <button type="button" onClick={() => setAsking(true)} className="gm-btn gm-btn-quiet px-2.5">
                <Trash2 aria-hidden strokeWidth={1.75} /> Remove
              </button>
            ) : (
              <span />
            )}
            {playable || ofMode ? (
              <Link href="/schedule/new" className="gm-btn gm-btn-primary">
                <CalendarPlus aria-hidden strokeWidth={1.75} /> Schedule a game
              </Link>
            ) : (
              <span className="text-xs text-ink-400">Not open for games on this server yet</span>
            )}
          </div>
        )}
      </footer>
    </>
  );
}
