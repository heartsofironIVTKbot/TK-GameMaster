import type { CustomMap } from "../mapReader/customMap.ts";
import type { MapReader } from "../mapReader/workerClient.ts";
import { readAnswer, sendPart } from "../modLibrary/libraryClient.ts";
import { finishMap, packPictures } from "./finishMap.ts";
import { mapAddress, type SavedNation } from "./savedMap.ts";

/** Send the map on the host's screen to the site, pictures first. Gives its id. */
export async function saveMap(
  reader: MapReader, map: CustomMap, name: string, nations: SavedNation[],
  progress: (step: string, done?: number, total?: number) => void,
): Promise<string> {
  const id = crypto.randomUUID().replaceAll("-", "");
  const { files, places } = await packPictures(map, (path, width) => reader.picture(path, width), (done, total) =>
    progress("Collecting the pictures", done, total),
  );
  progress("Saving the map");
  for (const [file, blob] of files) await sendPart(`${mapAddress(id)}/${file}`, blob);
  const about = {
    id, name, date: map.date, mods: map.mods, nations, pictures: [...files].map(([file, blob]) => ({ name: file, size: blob.size })),
  };
  const text = new Blob([JSON.stringify({ about, ...finishMap(map, about, places) })]);
  const body = await new Response(text.stream().pipeThrough(new CompressionStream("gzip"))).blob();
  await readAnswer(await fetch("/api/custom-maps", { method: "POST", body }));
  return id;
}
