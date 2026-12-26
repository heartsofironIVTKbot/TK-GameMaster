import { getSavedMaps } from "../customMaps/savedMapStore.ts";
import type { SavedMap } from "../customMaps/savedMap.ts";
import type { MapWithTrees } from "../mapVersions.ts";
import { getLibraryStore } from "../modLibrary/libraryStore.ts";
import { sharedCache } from "../ttlCache.ts";
import { modeMapsInUse } from "../modModes/modeMaps.ts";
import { Leases, liveIds } from "./editions.ts";

type Ids = Partial<Record<MapWithTrees, string>>;

/** Every page with a map asks for this, and each look at the storage counts
 * against its free limit. */
const cache = sharedCache<Ids>("map-editions", 10 * 60 * 1000);
let last: Ids = {};

/** Map → its edition. When the storage can't be reached, as it was before. */
export function readLiveIds(): Promise<Ids> {
  return cache.get("ids", async () => {
    const [store, library] = [getSavedMaps(), getLibraryStore()];
    if (!store || !library) return {};
    try {
      last = liveIds(await store.all(), await library.versions());
    } catch (error) {
      console.error("[map-editions] look-up failed:", error);
    }
    return last;
  });
}

/** For tidying up: what players see mustn't go. */
export async function idsInUse(maps: readonly SavedMap[]): Promise<string[]> {
  const library = getLibraryStore();
  if (!library) return [];
  const versions = await library.versions();
  return [...Object.values(liveIds(maps, versions)), ...modeMapsInUse(maps, versions)];
}

/** After an update, an undo or a new edition. */
export const editionsChanged = () => cache.delete("ids");

export const leases = ((globalThis as { __gmMapLeases?: Leases }).__gmMapLeases ??= new Leases());
