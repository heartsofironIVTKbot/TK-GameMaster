"use client";

import { useState } from "react";
import { suggestNations } from "@/lib/customMaps/finishMap";
import { MAX_NAME, type SavedNation } from "@/lib/customMaps/savedMap";
import type { CustomMap } from "@/lib/mapReader/customMap";

interface SaveMapFormProps {
  map: CustomMap;
  suggestedName: string;
  busy: boolean;
  /** How the saving goes. The page's own line is above the map, out of sight from here. */
  status: string;
  /** Show this nation on the map. */
  onSelect: (tag: string) => void;
  onSave: (name: string, nations: SavedNation[]) => void;
}

/** The last step: name the map and say who can be played. */
export default function SaveMapForm({ map, suggestedName, busy, status, onSelect, onSave }: SaveMapFormProps) {
  const [sent, setSent] = useState(false);
  const [name, setName] = useState(() => suggestedName.slice(0, MAX_NAME));
  const [nations, setNations] = useState(() => suggestNations(map));
  const [query, setQuery] = useState("");
  const change = (tag: string, patch: Partial<SavedNation>) =>
    setNations((all) => all.map((nation) => (nation.tag === tag ? { ...nation, ...patch } : nation)));
  const needle = query.trim().toLowerCase();
  const shown = nations.filter((nation) => nation.name.toLowerCase().includes(needle) || nation.tag.toLowerCase() === needle);
  const setShown = (playable: boolean) => {
    const tags = new Set(shown.map((nation) => nation.tag));
    setNations((all) => all.map((nation) => (tags.has(nation.tag) ? { ...nation, playable, major: nation.major && playable } : nation)));
  };
  const playable = nations.filter((nation) => nation.playable);
  const majors = playable.filter((nation) => nation.major).length;
  const ready = name.trim() !== "" && playable.length > 0;
  return (
    <form
      id="save-map" className="gm-plate space-y-3 p-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!ready || busy) return;
        setSent(true);
        onSave(name.trim(), nations);
      }}
    >
      <h2 className="font-semibold">4. Save this map</h2>
      <div className="flex flex-wrap items-end gap-3">
        <label className="min-w-64 flex-1 space-y-1">
          <span className="block text-ink-300">Name, as players see it</span>
          <input className="gm-input w-full" value={name} maxLength={MAX_NAME} onChange={(event) => setName(event.target.value)} />
        </label>
        <button type="submit" className="gm-btn gm-btn-primary" disabled={busy || !ready}>
          Save the map
        </button>
      </div>
      {sent && <p id="save-status" className="font-semibold">{status}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <p>
          <b>{playable.length}</b> of {nations.length} nations playable, <b>{majors}</b> of them majors
        </p>
        <input
          type="search" className="gm-input h-8 min-h-0 w-48" placeholder="Find a nation" aria-label="Find a nation" value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <button type="button" className="text-ink-300 underline hover:text-ink-100" onClick={() => setShown(true)}>
          {needle ? "Tick these" : "Tick all"}
        </button>
        <button type="button" className="text-ink-300 underline hover:text-ink-100" onClick={() => setShown(false)}>
          {needle ? "Untick these" : "Untick all"}
        </button>
      </div>
      <ul className="roster-scroll grid max-h-80 gap-x-6 gap-y-1 overflow-y-auto pr-2 sm:grid-cols-2 xl:grid-cols-3">
        {shown.map((nation) => (
          <li key={nation.tag} className="flex items-center gap-3">
            <input
              type="checkbox" aria-label={`${nation.name} is playable`} checked={nation.playable}
              onChange={(event) => change(nation.tag, { playable: event.target.checked, major: nation.major && event.target.checked })}
            />
            <button
              type="button" onClick={() => onSelect(nation.tag)}
              className={`min-w-0 flex-1 truncate text-left hover:underline ${nation.playable ? "" : "text-ink-500 line-through"}`}
            >
              {nation.name}
            </button>
            <label className="flex items-center gap-1.5 text-ink-300">
              <input
                type="checkbox" checked={nation.major}
                onChange={(event) => change(nation.tag, { major: event.target.checked, playable: nation.playable || event.target.checked })}
              />
              Major
            </label>
          </li>
        ))}
      </ul>
      <p className="text-ink-300">Nations without a tick are on the map, but nobody can reserve them. A saved map can&apos;t be changed: save it again instead.</p>
    </form>
  );
}
