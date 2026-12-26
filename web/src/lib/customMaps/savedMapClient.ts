// The page's side of saved maps: list, change and remove them (saving a new
// one: saveMap.ts).
import { readAnswer } from "../modLibrary/libraryClient.ts";
import type { MapCollection } from "../mapReader/customMap.ts";
import { versionedMapUrl } from "../mapVersion.ts";
import type { OlderMap } from "./savedMapRequests.ts";
import { mapAddress, shownAddress, type ListedMap, type SavedNation } from "./savedMap.ts";

export interface SavedMaps {
  maps: ListedMap[];
  /** Those of mods' game modes, for GameMaster's owner only. */
  modeMaps: ListedMap[];
  /** Games on this server can be played on them. */
  playable: boolean;
}

export async function fetchSavedMaps(): Promise<SavedMaps> {
  return readAnswer<SavedMaps>(await fetch("/api/custom-maps", { cache: "no-store" }));
}

/** Its drawing, from where players get it too. */
export async function fetchDrawing(id: string): Promise<MapCollection> {
  const answer = await fetch(versionedMapUrl(`${shownAddress(id)}/map`));
  if (!answer.ok) throw new Error("This map can't be loaded right now. Try again shortly.");
  return (await answer.json()) as MapCollection;
}

/** Saved as a new map. */
export async function changeMap(id: string, change: { name: string; nations: SavedNation[]; water: string | null }): Promise<{ id: string; older: OlderMap }> {
  return readAnswer(await fetch(mapAddress(id), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(change) }));
}

export async function removeMap(id: string): Promise<void> {
  await readAnswer(await fetch(mapAddress(id), { method: "DELETE" }));
}
