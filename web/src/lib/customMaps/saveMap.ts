import type { CustomMap } from "../mapReader/customMap.ts";
import type { MapReader } from "../mapReader/workerClient.ts";
import { readAnswer, sendPart } from "../modLibrary/libraryClient.ts";
import { finishMap, packPictures } from "./finishMap.ts";
import type { MapTrees } from "./makeTrees.ts";
import { mapAddress, type SavedNation } from "./savedMap.ts";

export interface SavedResult {
  id: string;
  /** How many nations have a focus tree, or why none does. */
  trees: number | string;
}

/** Send the map on the host's screen to the site: pictures, focus trees, then
 * the map itself. `note` says which moment and mods the trees show. */
export async function saveMap(
  reader: MapReader, map: CustomMap, name: string, nations: SavedNation[], note: string,
  progress: (step: string, done?: number, total?: number) => void,
): Promise<SavedResult> {
  const id = crypto.randomUUID().replaceAll("-", "");
  // A map without focus trees is still a map: whatever goes wrong with them, it is saved.
  let problem: string | null = null;
  const failed = (error: unknown) => {
    problem = error instanceof Error ? error.message : String(error);
    return null;
  };
  progress("Making the focus trees");
  let trees: Omit<MapTrees, "finish"> | null = await reader.trees().then((made) => {
    if (made.without.length > 0) problem = `The library doesn't have the focus trees of ${made.without.join(", ")} yet.`;
    return made.trees;
  }, failed);

  const { files, places, readyPlaces } = await packPictures(
    map, (path, width) => reader.picture(path, width), (done, total) => progress("Collecting the pictures", done, total), trees?.pictures,
  );
  progress("Saving the pictures");
  for (const [file, blob] of files) await sendPart(`${mapAddress(id)}/${file}`, blob);

  const stored: { name: string; size: number }[] = [];
  const placeOf: Record<string, string> = {};
  if (trees) {
    try {
      const parts = await reader.treeFiles(readyPlaces);
      for (const [index, part] of parts.entries()) {
        progress("Saving the focus trees", index, parts.length);
        const file = `trees-${index}`;
        const answer = await sendPart<{ places: Record<string, string>; size: number }>(`${mapAddress(id)}/${file}`, part);
        Object.assign(placeOf, answer.places);
        stored.push({ name: file, size: answer.size });
      }
    } catch (error) {
      trees = failed(error);
    }
  }

  progress("Saving the map");
  const about = {
    id, name, date: map.date, mods: map.mods, nations, pictures: [...files].map(([file, blob]) => ({ name: file, size: blob.size })),
    ...(trees && { trees: stored, packs: trees.packs }),
  };
  const finished = finishMap(map, about, places);
  const onMap = new Set(nations.map(({ tag }) => tag));
  const shown = Object.entries(placeOf).filter(([tag]) => onMap.has(tag));
  if (trees) finished.scenario.trees = { note, places: Object.fromEntries(shown) };
  const text = new Blob([JSON.stringify({ about, ...finished })]);
  const body = await new Response(text.stream().pipeThrough(new CompressionStream("gzip"))).blob();
  await readAnswer(await fetch("/api/custom-maps", { method: "POST", body }));
  return { id, trees: trees ? shown.length : (problem ?? "They could not be made.") };
}
