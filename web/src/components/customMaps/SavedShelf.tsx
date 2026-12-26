"use client";

import { ChevronDown, Info } from "lucide-react";
import type { ListedMap } from "@/lib/customMaps/savedMap";
import type { SavedMaps } from "@/lib/customMaps/savedMapClient";
import MapThumb from "./MapThumb";
import { count, gameDay } from "./words";

/** The maps this host can schedule games on, along the bottom of the map. */
export default function SavedShelf({ saved, open, onOpen, onPick }: { saved: SavedMaps; open: boolean; onOpen: ((open: boolean) => void) | null; onPick: (map: ListedMap) => void }) {
  const maps = [...saved.maps, ...saved.modeMaps];
  if (maps.length === 0) return null;
  return (
    <section id="saved-maps" data-tour="maps.saved" aria-label="Saved maps" className={open ? "border-t border-ink-800 bg-ink-950/90 pb-3" : "pb-3 pl-3"}>
      {onOpen ? (
        <button type="button" aria-expanded={open} onClick={() => onOpen(!open)} className={`gm-btn h-9 text-[13px] ${open ? "gm-btn-quiet mx-1 my-1" : "gm-btn-secondary bg-ink-950"}`}>
          Saved maps <span className="font-normal text-ink-400">{maps.length}</span>
          <ChevronDown aria-hidden className={`transition-transform ${open ? "" : "rotate-180"}`} strokeWidth={1.75} />
        </button>
      ) : (
        <h2 className="px-5 pb-2.5 pt-3 text-[13px] font-semibold text-ink-100">
          Saved maps <span className="font-normal text-ink-400">{maps.length}</span>
        </h2>
      )}
      {open && (
        <>
          <ul className="roster-scroll flex gap-2.5 overflow-x-auto px-5 pb-1.5">
            {maps.map((map) => (
              <li key={map.id} className="w-[220px] shrink-0">
                <button
                  type="button" onClick={() => onPick(map)}
                  className="gm-cut group block w-full bg-ink-900 text-left transition-colors [--cut:10px] hover:bg-ink-800 focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-ink-100"
                >
                  <MapThumb map={map} />
                  <span className="block px-3 pb-2.5 pt-2">
                    <span className="block truncate text-[13.5px] font-semibold text-ink-100">{map.name}</span>
                    <span className="block truncate text-xs text-ink-400">
                      {[saved.modeMaps.includes(map) ? "Game mode" : gameDay(map.date), count(map.nations.filter((nation) => nation.playable).length, "nation")].filter(Boolean).join(", ")}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {!saved.playable && (
            <p className="mt-1.5 flex items-center gap-1.5 px-5 text-xs text-yellow-200">
              <Info aria-hidden className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} /> Games on this server can&apos;t be played on them yet: custom maps are still being tested.
            </p>
          )}
        </>
      )}
    </section>
  );
}
