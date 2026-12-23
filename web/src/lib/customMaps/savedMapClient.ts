// The page's side of saved maps: list and remove them (saving: saveMap.ts).
import { readAnswer } from "../modLibrary/libraryClient.ts";
import { mapAddress, type ListedMap } from "./savedMap.ts";

export interface SavedMaps {
  maps: ListedMap[];
  /** Games on this server can be played on them. */
  playable: boolean;
}

export async function fetchSavedMaps(): Promise<SavedMaps> {
  return readAnswer<SavedMaps>(await fetch("/api/custom-maps", { cache: "no-store" }));
}

export async function removeMap(id: string): Promise<void> {
  await readAnswer(await fetch(mapAddress(id), { method: "DELETE" }));
}
