"use client";

import { useState } from "react";
import { removeMap, type SavedMaps } from "@/lib/customMaps/savedMapClient";
import type { ListedMap } from "@/lib/customMaps/savedMap";

/** The maps this host can schedule games on. */
export default function SavedMapsList({ saved, busy, onChange }: { saved: SavedMaps; busy: boolean; onChange: () => Promise<void> }) {
  const [removing, setRemoving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const remove = async (map: ListedMap) => {
    if (!window.confirm(`Remove "${map.name}"? Games already scheduled on it keep it.`)) return;
    setRemoving(map.id);
    setError(null);
    try {
      await removeMap(map.id);
      await onChange();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setRemoving(null);
    }
  };
  return (
    <section id="saved-maps" className="gm-plate space-y-2 p-4">
      <h2 className="font-semibold">Saved maps</h2>
      {!saved.playable && <p className="text-amber-300">Games on this server can&apos;t be played on them yet: custom maps are still being tested.</p>}
      <ul className="space-y-1">
        {saved.maps.map((map) => (
          <li key={map.id} className="flex flex-wrap items-center gap-x-3">
            <span className="font-semibold">{map.name}</span>
            <span className="text-ink-300">
              {[
                map.date, `${map.nations.filter((nation) => nation.playable).length} playable nations`,
                `saved ${new Date(map.addedAt).toLocaleDateString("en-GB").replaceAll("/", ".")} by ${map.addedBy}`,
              ].filter(Boolean).join(" · ")}
            </span>
            {map.removable && (
              <button type="button" className="text-ink-300 underline hover:text-ink-100" disabled={busy || removing !== null} onClick={() => void remove(map)}>
                {removing === map.id ? "Removing…" : "Remove"}
              </button>
            )}
          </li>
        ))}
      </ul>
      {error && <p className="text-rose-300">{error}</p>}
    </section>
  );
}
