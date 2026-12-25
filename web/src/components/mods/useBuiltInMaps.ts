"use client";

import { useEffect, useRef, useState } from "react";
import type { Work } from "@/components/customMaps/useMapMaker";
import { scenarioOf } from "@/data/scenarioData";
import type { MapState } from "@/lib/mapEditions/editionTypes";
import { MapReader } from "@/lib/mapReader/workerClient";
import { MAP_MODS, type MapWithTrees } from "@/lib/mapVersions";
import type { LibraryMod } from "@/lib/modLibrary/libraryTypes";
import { makeEdition, undoEdition } from "./makeEdition";

/** Whether a map is made with any of these mods, or with the game itself. */
export const usesAny = (map: MapWithTrees, keys: readonly string[]) => keys.some((key) => key === "game" || (MAP_MODS[map] as readonly string[]).includes(key));

const wordsOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Reads the library again. */
type Refresh = () => Promise<unknown>;

/** Making the built-in maps again from the library, one after the other. */
export function useBuiltInMaps() {
  const [work, setWork] = useState<Work | null>(null);
  const [problems, setProblems] = useState<Partial<Record<MapWithTrees, string>>>({});
  const reader = useRef<MapReader | null>(null);
  useEffect(() => () => reader.current?.stop(), []);

  const update = async (maps: readonly MapState[], library: readonly LibraryMod[], refresh: Refresh) => {
    if (maps.length === 0) return;
    setProblems({});
    for (const [index, { map }] of maps.entries()) {
      const { label } = scenarioOf(map);
      const title = maps.length > 1 ? `${label} (${index + 1} of ${maps.length})` : label;
      const say = (step: string, done?: number, total?: number) => setWork({ text: `${title}: ${step.charAt(0).toLowerCase()}${step.slice(1)}`, done, total });
      say("Starting");
      // A new one for each: what a big mod took stays with the old one.
      reader.current = new MapReader(say);
      try {
        await makeEdition(reader.current, map, label, library, say);
      } catch (error) {
        setProblems((all) => ({ ...all, [map]: wordsOf(error) }));
      } finally {
        reader.current.stop();
        reader.current = null;
      }
      await refresh().catch(() => {});
    }
    setWork(null);
  };

  const undo = async ({ map }: MapState, refresh: Refresh) => {
    setProblems({});
    try {
      await undoEdition(map);
      await refresh();
    } catch (error) {
      setProblems({ [map]: wordsOf(error) });
    }
  };

  return {
    work, problems,
    update: (maps: readonly MapState[], library: readonly LibraryMod[], refresh: Refresh) => void update(maps, library, refresh),
    undo: (state: MapState, refresh: Refresh) => void undo(state, refresh),
  };
}

export type BuiltInUpdates = ReturnType<typeof useBuiltInMaps>;
