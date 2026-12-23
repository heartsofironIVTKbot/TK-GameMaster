"use client";

import { Map as MapIcon, Plus } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { gameDay } from "@/components/customMaps/words";
import { pickedMap, type PickedMap } from "@/lib/customMaps/gameMap";
import { forGame, type ListedMap } from "@/lib/customMaps/savedMap";
import { fetchSavedMaps } from "@/lib/customMaps/savedMapClient";
import { SectionCard, Spinner } from "../ui";

/** Game setup: play on the mode's own map, or on one saved on the Custom maps page. */
export default function MapPicker({ value, onChange }: { value: PickedMap | null; onChange: (map: PickedMap | null) => void }) {
  const [maps, setMaps] = useState<ListedMap[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchSavedMaps()
      .then((saved) => {
        if (!cancelled) setMaps(saved.maps);
      })
      .catch((reason: unknown) => {
        if (!cancelled) setError(reason instanceof Error ? reason.message : "Couldn't load your maps.");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // A game keeps its map even when that was taken off the list.
  const listed = maps ?? [];
  const options = value && !listed.some((map) => map.id === value.id) ? [{ id: value.id, name: value.name, facts: "This game's map" }] : [];
  const rows = [
    ...options,
    ...listed.map((map) => ({ id: map.id, name: map.name, facts: [`${map.nations.filter((nation) => nation.playable).length} nations`, gameDay(map.date), `by ${map.addedBy}`].filter(Boolean).join(", ") })),
  ];
  const pick = (id: string | null) => {
    if (id === (value?.id ?? null)) return;
    const saved = listed.find((map) => map.id === id);
    if (id !== null && !saved) return;
    const own = saved ? forGame(saved) : null;
    onChange(own ? pickedMap(own.map, own.notPlayable) : null);
  };

  return (
    <SectionCard
      icon={MapIcon}
      title="Map"
      subtitle="The mode's own map, or one saved on the Custom maps page."
      right={
        <Link href="/custom-maps" className="gm-btn gm-btn-quiet h-7 px-2 text-xs [--cut:6px]">
          <Plus aria-hidden strokeWidth={2} /> New
        </Link>
      }
    >
      <ul role="radiogroup" aria-label="Map" className="roster-scroll max-h-64 space-y-1 overflow-y-auto">
        {[{ id: null, name: "The mode's map", facts: null }, ...rows].map((row) => {
          const active = row.id === (value?.id ?? null);
          return (
            <li key={row.id ?? "mode"}>
              <button
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => pick(row.id)}
                className={`gm-cut w-full px-2.5 py-2 text-left [--cut:8px] ${active ? "bg-brand-400 text-brand-950" : "bg-ink-950 text-ink-300 hover:text-ink-100"}`}
              >
                <span className="block truncate text-[13px] font-semibold">{row.name}</span>
                {row.facts && <span className={`block truncate text-[11.5px] ${active ? "" : "text-ink-400"}`}>{row.facts}</span>}
              </button>
            </li>
          );
        })}
      </ul>
      {value && <p className="mt-2 text-xs text-ink-400">A preset still sets the rules, mods and who can reserve. The nations are this map&apos;s.</p>}
      {maps === null && !error && (
        <p className="mt-2 flex items-center gap-2 text-xs text-ink-400">
          <Spinner className="h-3.5 w-3.5 text-brand-400" /> Loading your maps…
        </p>
      )}
      {error && <p className="mt-2 text-xs text-rose-300">{error}</p>}
    </SectionCard>
  );
}
