"use client";

import { useEffect, useRef, useState } from "react";
import type { Work } from "@/components/customMaps/useMapMaker";
import { modsOf, type MadeMapId, type MapState } from "@/lib/mapEditions/editionTypes";
import { MapReader } from "@/lib/mapReader/workerClient";
import type { LibraryMod } from "@/lib/modLibrary/libraryTypes";
import { makeEdition, undoEdition } from "./makeEdition";

/** Whether a map is made with any of these mods, or with the game itself. */
export const usesAny = (map: MadeMapId, keys: readonly string[]) => keys.some((key) => key === "game" || modsOf(map).includes(key));

/** A map to make, and what it is called. */
export interface MapJob {
  map: MadeMapId;
  label: string;
}

const wordsOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Reads the library again. */
type Refresh = () => Promise<unknown>;

/** Making the built-in maps again from the library, and those of mods' own game
 * modes, one after the other. */
export function useBuiltInMaps() {
  const [work, setWork] = useState<(Work & { map: MadeMapId }) | null>(null);
  const [problems, setProblems] = useState<Partial<Record<MadeMapId, string>>>({});
  const reader = useRef<MapReader | null>(null);
  useEffect(() => () => reader.current?.stop(), []);
  /** Closing the page now would stop it halfway: the browser asks first. */
  const isWorking = work !== null;
  useEffect(() => {
    if (!isWorking) return undefined;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [isWorking]);

  const update = async (maps: readonly MapJob[], library: readonly LibraryMod[], refresh: Refresh) => {
    if (maps.length === 0) return;
    setProblems({});
    for (const [index, { map, label }] of maps.entries()) {
      const title = maps.length > 1 ? `${label} (${index + 1} of ${maps.length})` : label;
      const say = (step: string, done?: number, total?: number) => setWork({ map, text: `${title}: ${step.charAt(0).toLowerCase()}${step.slice(1)}`, done, total });
      say("Starting");
      // A new one for each: what a big mod took stays with the old one.
      const own = new MapReader(say);
      reader.current = own;
      try {
        await makeEdition(own, map, label, library, say);
      } catch (error) {
        setProblems((all) => ({ ...all, [map]: wordsOf(error) }));
      } finally {
        own.stop();
        if (reader.current === own) reader.current = null;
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
    update: (maps: readonly MapJob[], library: readonly LibraryMod[], refresh: Refresh) => void update(maps, library, refresh),
    undo: (state: MapState, refresh: Refresh) => void undo(state, refresh),
  };
}

export type BuiltInUpdates = ReturnType<typeof useBuiltInMaps>;
