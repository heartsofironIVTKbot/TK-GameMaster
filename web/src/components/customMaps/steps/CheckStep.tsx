"use client";

import { Check, CircleCheck } from "lucide-react";
import { useState } from "react";
import { groupDoubts, type Doubt, type DoubtGroup } from "@/lib/mapReader/doubts";
import { Coded, DoubtText, ForModMakers } from "../DoubtText";
import { ShelfFlag } from "../parts";
import type { MadeMap, MapMaker } from "../useMapMaker";

/** With more nations than this, the rest is behind a button. */
const FEW = 4;

/** Where the map may differ from the game: what to look at and tick off, then
 * what is only good to know. */
export default function CheckStep({
  maker,
  made,
  looked,
  onLooked,
  onSelect,
}: {
  maker: MapMaker;
  made: MadeMap;
  /** The kinds of things that were ticked off. */
  looked: ReadonlySet<string>;
  onLooked: (looked: ReadonlySet<string>) => void;
  onSelect: (tag: string) => void;
}) {
  const groups = groupDoubts(made.map.doubts);
  const toLook = groups.filter((group) => group.needsLook);
  const toKnow = groups.filter((group) => !group.needsLook);
  const names = new Map(maker.nations.map(({ tag, name }) => [tag, name]));
  const card = (group: DoubtGroup) => {
    const done = looked.has(group.kind);
    return (
      <li key={group.kind} className="gm-cut space-y-2 bg-ink-900 p-3.5 text-[12.5px] text-ink-300 [--cut:10px]">
        {group.needsLook ? (
          <label className="flex cursor-pointer items-start gap-2.5">
            <input
              type="checkbox" className="peer sr-only" checked={done}
              onChange={(event) => {
                const next = new Set(looked);
                if (event.target.checked) next.add(group.kind);
                else next.delete(group.kind);
                onLooked(next);
              }}
            />
            <span
              aria-hidden
              className={`mt-0.5 grid h-4 w-4 shrink-0 place-items-center border peer-focus-visible:outline-2 peer-focus-visible:outline-offset-1 peer-focus-visible:outline-ink-100 ${done ? "border-emerald-300 bg-emerald-300 text-emerald-950" : "border-yellow-300/70"}`}
            >
              {done && <Check className="h-3 w-3" strokeWidth={3} />}
            </span>
            <span className={`text-[13.5px] font-semibold ${done ? "text-ink-500" : "text-ink-100"}`}>{group.title}</span>
          </label>
        ) : (
          <h4 className="text-[13.5px] font-semibold text-ink-100">{group.title}</h4>
        )}
        {!done && (
          <>
            <DoubtText group={group} />
            <Concerned group={group} made={made} names={names} onSelect={onSelect} />
            <ForModMakers details={group.details} />
          </>
        )}
      </li>
    );
  };
  return (
    <>
      {toLook.length > 0 ? (
        <>
          <div>
            <h2 className="gm-title text-[26px]">Worth a look</h2>
            <p className="mt-1.5 text-[13px] text-ink-400">Here the map may be different from your game, and only you can tell. Tick off what you&apos;ve looked at. None of it stops you from saving.</p>
          </div>
          <ul id="doubts" className="space-y-2">{toLook.map(card)}</ul>
        </>
      ) : (
        <div className={toKnow.length > 0 ? "py-4 text-center" : "py-12 text-center"}>
          <CircleCheck aria-hidden className="mx-auto h-8 w-8 text-brand-400" strokeWidth={1.5} />
          <h2 className="gm-title mt-3 text-[26px]">Nothing to check</h2>
          <p className="mt-1.5 text-[13px] text-ink-400">{toKnow.length > 0 ? "The map is ready to be saved." : "Everything on this map was found in the files. It can be saved."}</p>
        </div>
      )}
      {toKnow.length > 0 && (
        <section id="good-to-know" className="space-y-2">
          <div className="pt-2">
            <h3 className="text-[15px] font-semibold text-ink-100">Good to know</h3>
            <p className="mt-0.5 text-[13px] text-ink-400">Small differences from your game, and where they come from. You don&apos;t have to do anything about them.</p>
          </div>
          <ul className="space-y-2">{toKnow.map(card)}</ul>
        </section>
      )}
    </>
  );
}

/** The nations it is about, or for the whole map just what it is. */
function Concerned({ group, made, names, onSelect }: { group: DoubtGroup; made: MadeMap; names: ReadonlyMap<string, string>; onSelect: (tag: string) => void }) {
  const [all, setAll] = useState(false);
  const lines = (doubt: Doubt) =>
    doubt.lines?.map((line) => (
      <li key={line}>
        <Coded text={line} />
      </li>
    ));
  const shown = all ? group.doubts : group.doubts.slice(0, FEW);
  if (group.doubts.every(({ tag, lines: some }) => tag === null && !some?.length)) return null;
  return (
    <ul className="space-y-2 border-t border-ink-800 pt-2.5">
      {shown.map((doubt) =>
        doubt.tag === null ? (
          lines(doubt)
        ) : (
          <li key={doubt.tag}>
            <button
              type="button" onClick={() => onSelect(doubt.tag!)}
              className="flex w-full items-center gap-2.5 text-left font-semibold text-ink-100 hover:text-brand-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-100"
            >
              <ShelfFlag shelf={made.pictures} path={made.map.nations[doubt.tag]?.flag ?? null} tag={doubt.tag} />
              <span className="min-w-0 flex-1 truncate">{names.get(doubt.tag) ?? made.map.nations[doubt.tag]?.name ?? doubt.tag}</span>
              <span className="text-xs font-normal text-ink-400">Show</span>
            </button>
            {doubt.lines && doubt.lines.length > 0 && <ul className="mt-1 space-y-0.5 pl-[42px]">{lines(doubt)}</ul>}
          </li>
        ),
      )}
      {!all && group.doubts.length > FEW && (
        <li>
          <button type="button" onClick={() => setAll(true)} className="text-xs font-semibold text-ink-400 hover:text-ink-100">
            Show all {group.doubts.length}
          </button>
        </li>
      )}
    </ul>
  );
}
