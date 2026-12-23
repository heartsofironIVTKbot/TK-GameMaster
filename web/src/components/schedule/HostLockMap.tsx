"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  buildRosterNations,
  computePixelWorld,
  useCapitals,
  withWorldCopies,
  type PixelWorld,
  type ViewIntent,
} from "@/components/MapViewer";
import NationMap, { type NationMapProps } from "@/components/NationMap";
import { scenarioOf, type ScenarioId } from "@/data/scenarioData";
import { versionedMapUrl } from "@/lib/mapVersion";
import type { NationFeatureCollection, RosterNation } from "@/lib/types";

/**
 * The scenario map in "host lock" mode: clicking a nation toggles it in the
 * lock group being edited (red neon; the host's other lock groups are blue).
 * This part loads the scenario's map, NationMap draws it. The preset editor
 * passes its own, lighter sets instead.
 */

interface HostLockMapProps extends Omit<NationMapProps, "id" | "data" | "world" | "capitals" | "viewRef" | "onViewChange"> {
  scenarioId: ScenarioId;
  /** One entry per nation once the map has loaded. */
  onNationsChange: (nations: RosterNation[]) => void;
}

export default function HostLockMap({ scenarioId, onNationsChange, ...drawing }: HostLockMapProps) {
  const url = scenarioOf(scenarioId).mapUrl;
  const capitals = useCapitals(scenarioId);
  const [loaded, setLoaded] = useState<{
    url: string;
    data: NationFeatureCollection;
    world: PixelWorld;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Kept here, so another scenario opens on the same part of the world.
  const viewRef = useRef<ViewIntent | null>(null);
  const keepView = useCallback((view: ViewIntent) => {
    viewRef.current = view;
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch(versionedMapUrl(url))
      .then((response) => {
        if (!response.ok) throw new Error(`Failed to load map: HTTP ${response.status}`);
        return response.json() as Promise<NationFeatureCollection>;
      })
      .then((collection) => {
        if (cancelled) return;
        const world = computePixelWorld(collection);
        setLoaded({ url, data: withWorldCopies(collection, world), world });
        setError(null);
      })
      .catch((reason: unknown) => {
        if (!cancelled) setError(reason instanceof Error ? reason.message : String(reason));
      });
    return () => {
      cancelled = true;
    };
  }, [url]);

  const current = loaded?.url === url ? loaded : null;

  useEffect(() => {
    if (current) onNationsChange(buildRosterNations(current.data, current.world, scenarioId));
  }, [current, scenarioId, onNationsChange]);

  if (error) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[#0f1d21] p-4 text-sm text-red-300">
        {error}
      </div>
    );
  }
  if (!current) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[#0f1d21] text-sm text-ink-400">
        Loading map…
      </div>
    );
  }

  return (
    <NationMap {...drawing} id={url} data={current.data} world={current.world} capitals={capitals} viewRef={viewRef} onViewChange={keepView} />
  );
}
