"use client";

import { Check, CircleCheck, Globe } from "lucide-react";
import { ShelfFlag } from "../parts";
import type { MadeMap, MapMaker } from "../useMapMaker";

/** What the reader wasn't sure about, to look at and tick off. */
export default function CheckStep({
  maker,
  made,
  looked,
  onLooked,
  onSelect,
}: {
  maker: MapMaker;
  made: MadeMap;
  /** Places in the list of doubts that were ticked off. */
  looked: ReadonlySet<number>;
  onLooked: (looked: ReadonlySet<number>) => void;
  onSelect: (tag: string) => void;
}) {
  const { doubts, nations } = made.map;
  const names = new Map(maker.nations.map(({ tag, name }) => [tag, name]));
  const groups = new Map<string | null, { index: number; message: string }[]>();
  doubts.forEach(({ tag, message }, index) => groups.set(tag, [...(groups.get(tag) ?? []), { index, message }]));
  // The whole map first, then nation by nation.
  const order = [...groups].sort(([a], [b]) => Number(b === null) - Number(a === null));
  if (doubts.length === 0) {
    return (
      <div className="py-12 text-center">
        <CircleCheck aria-hidden className="mx-auto h-8 w-8 text-brand-400" strokeWidth={1.5} />
        <h2 className="gm-title mt-4 text-[26px]">Nothing to check</h2>
        <p className="mt-2 text-[13px] text-ink-400">Everything on this map was found in the files. It can be saved.</p>
      </div>
    );
  }
  return (
    <>
      <div>
        <h2 className="gm-title text-[26px]">Worth a look</h2>
        <p className="mt-1.5 text-[13px] text-ink-400">
          GameMaster wasn&apos;t completely sure about these. Compare them with the game and tick them off. None of them stops you from saving.
        </p>
      </div>
      <ul id="doubts" className="space-y-2">
        {order.map(([tag, entries]) => (
          <li key={tag ?? "map"} className="gm-cut bg-ink-900 p-3 [--cut:10px]">
            {tag ? (
              <button type="button" onClick={() => onSelect(tag)} className="flex w-full items-center gap-2.5 text-left text-[13.5px] font-semibold text-ink-100 hover:text-brand-300">
                <ShelfFlag shelf={made.pictures} path={nations[tag]?.flag ?? null} tag={tag} />
                <span className="min-w-0 flex-1 truncate">{names.get(tag) ?? nations[tag]?.name ?? tag}</span>
                <span className="text-xs font-normal text-ink-400">Show</span>
              </button>
            ) : (
              <p className="flex items-center gap-2.5 text-[13.5px] font-semibold text-ink-100">
                <span className="grid h-5 w-8 place-items-center bg-ink-800">
                  <Globe aria-hidden className="h-3.5 w-3.5 text-ink-300" strokeWidth={1.75} />
                </span>
                The whole map
              </p>
            )}
            <ul className="mt-2 space-y-1.5">
              {entries.map(({ index, message }) => {
                const done = looked.has(index);
                return (
                  <li key={index}>
                    <label className="flex cursor-pointer items-start gap-2.5 text-[12.5px]">
                      <input
                        type="checkbox" className="peer sr-only" checked={done}
                        onChange={(event) => {
                          const next = new Set(looked);
                          if (event.target.checked) next.add(index);
                          else next.delete(index);
                          onLooked(next);
                        }}
                      />
                      <span
                        aria-hidden
                        className={`mt-px grid h-4 w-4 shrink-0 place-items-center border peer-focus-visible:outline-2 peer-focus-visible:outline-offset-1 peer-focus-visible:outline-ink-100 ${done ? "border-emerald-300 bg-emerald-300 text-emerald-950" : "border-yellow-300/70"}`}
                      >
                        {done && <Check className="h-3 w-3" strokeWidth={3} />}
                      </span>
                      <span className={done ? "text-ink-500" : "text-ink-300"}>{message}</span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </li>
        ))}
      </ul>
    </>
  );
}
