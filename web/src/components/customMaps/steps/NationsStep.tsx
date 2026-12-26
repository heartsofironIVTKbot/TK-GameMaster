"use client";

import { Search, TriangleAlert } from "lucide-react";
import { useMemo, useState } from "react";
import { needsLook } from "@/lib/mapReader/doubts";
import { MajorButton, ShelfFlag, Switch } from "../parts";
import type { MadeMap, MapMaker } from "../useMapMaker";

type Filter = "all" | "majors" | "off";

/** Who can be reserved, and who counts as a major. */
export default function NationsStep({ maker, made, onSelect }: { maker: MapMaker; made: MadeMap; onSelect: (tag: string) => void }) {
  const { nations, choose } = maker;
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const doubtful = useMemo(() => new Set(made.map.doubts.filter(needsLook).map((doubt) => doubt.tag)), [made]);
  const playable = nations.filter((nation) => nation.playable).length;
  const majors = nations.filter((nation) => nation.major).length;
  const needle = query.trim().toLowerCase();
  const shown = nations.filter(
    (nation) =>
      (filter === "all" || (filter === "majors" ? nation.major : !nation.playable)) &&
      (nation.name.toLowerCase().includes(needle) || nation.gameName?.toLowerCase().includes(needle) || nation.tag.toLowerCase() === needle),
  );
  const filters: { id: Filter; label: string; amount: number }[] = [
    { id: "all", label: "All", amount: nations.length },
    { id: "majors", label: "Majors", amount: majors },
    { id: "off", label: "Not playable", amount: nations.length - playable },
  ];
  const all = shown.length === nations.length;
  const setShown = (on: boolean) => choose(new Set(shown.map((nation) => nation.tag)), { playable: on });
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 space-y-3 pb-3">
        <div>
          <h2 className="gm-title text-[26px]">Who can be played?</h2>
          <p className="mt-1.5 text-[13px] text-ink-400">
            <b className="font-semibold text-ink-100">{playable}</b> of {nations.length} nations can be reserved, <b className="font-semibold text-ink-100">{majors}</b> of them as majors. The
            others stay on the map, greyed out.
          </p>
        </div>
        <label className="gm-field">
          <Search aria-hidden className="h-4 w-4 shrink-0" strokeWidth={1.75} />
          <input type="search" placeholder="Find a nation" aria-label="Find a nation" value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Show">
          {filters.map(({ id, label, amount }) => (
            <button
              key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}
              className={`gm-cut h-7 px-2.5 text-xs font-semibold [--cut:6px] ${filter === id ? "bg-ink-700 text-ink-100" : "text-ink-400 hover:bg-ink-900 hover:text-ink-100"}`}
            >
              {label} <span className="font-normal tabular-nums opacity-70">{amount}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2 border-b border-ink-800 pb-2 text-xs text-ink-400">
        <span className="flex-1">{all ? "Every nation" : `${shown.length} shown`}</span>
        <button type="button" disabled={shown.length === 0} className="font-semibold text-ink-300 hover:text-ink-100 disabled:opacity-40" onClick={() => setShown(true)}>
          {all ? "All playable" : "Make these playable"}
        </button>
        <span aria-hidden className="h-3 w-px bg-ink-700" />
        <button type="button" disabled={shown.length === 0} className="font-semibold text-ink-300 hover:text-ink-100 disabled:opacity-40" onClick={() => setShown(false)}>
          None
        </button>
      </div>
      <ul id="nations" className="roster-scroll -mr-2 min-h-40 flex-1 overflow-y-auto py-1 pr-2">
        {shown.map((nation) => (
          <li key={nation.tag} className="flex items-center gap-2.5 py-1 [content-visibility:auto] [contain-intrinsic-size:auto_36px]">
            <button
              type="button" onClick={() => onSelect(nation.tag)}
              className="flex min-w-0 flex-1 items-center gap-2.5 py-0.5 text-left text-[13.5px] hover:text-brand-300 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink-100"
            >
              <ShelfFlag shelf={made.pictures} path={made.map.nations[nation.tag].flag} tag={nation.tag} className={`h-5 w-8 ${nation.playable ? "" : "opacity-40 grayscale"}`} />
              <span className={`truncate ${nation.playable ? "" : "text-ink-500"}`}>{nation.name}</span>
              {doubtful.has(nation.tag) && <TriangleAlert aria-label="Something to check" className="h-3.5 w-3.5 shrink-0 text-yellow-300" strokeWidth={1.75} />}
            </button>
            <MajorButton on={nation.major} name={nation.name} onChange={(major) => choose(new Set([nation.tag]), { major })} />
            <Switch on={nation.playable} label={`${nation.name} is playable`} onChange={(on) => choose(new Set([nation.tag]), { playable: on })} />
          </li>
        ))}
        {shown.length === 0 && (
          <li className="py-8 text-center text-[13px] text-ink-500">
            {needle ? "No nation by that name." : filter === "off" ? "Every nation can be played." : "No majors yet. Press Major next to a nation."}
          </li>
        )}
      </ul>
    </div>
  );
}
