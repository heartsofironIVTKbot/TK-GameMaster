// The browser's part: make a built-in map again from the mod library's copies
// and send it. The server has too little memory to read a whole mod.
import { treesNote } from "@/components/customMaps/words";
import { saveMap } from "@/lib/customMaps/saveMap";
import { editionAddress, onlyNations, sourcesOf } from "@/lib/mapEditions/editionTypes";
import type { MapReader } from "@/lib/mapReader/workerClient";
import { MAP_STARTS, type MapWithTrees } from "@/lib/mapVersions";
import { readAnswer } from "@/lib/modLibrary/libraryClient";
import type { LibraryMod } from "@/lib/modLibrary/libraryTypes";

type Progress = (step: string, done?: number, total?: number) => void;

export async function makeEdition(reader: MapReader, map: MapWithTrees, label: string, library: readonly LibraryMod[], progress: Progress): Promise<void> {
  const sources = sourcesOf(map, (key) => library.find((mod) => mod.key === key)?.live);
  if (!sources) throw new Error("The library doesn't have all mods of this map yet.");
  await readAnswer(await fetch(editionAddress(map), { method: "POST" }));
  const { default: all } = await import("@/data/nationNames.json");
  const names: Record<string, string> = all[map];
  const [game, ...mods] = sources.copies;
  progress("Opening its mods");
  await reader.open(game, mods);
  await reader.readSave(null);
  progress("Reading its nations");
  const made = onlyNations(await reader.build(MAP_STARTS[map]), names);
  const nations = Object.keys(made.nations).map((tag) => ({ tag, name: names[tag], playable: true, major: false }));
  await saveMap(reader, made, label, nations, treesNote(made.date, made.mods), progress, { edition: { map, madeFrom: sources.madeFrom } });
}

/** Back to the edition before. */
export async function undoEdition(map: MapWithTrees): Promise<void> {
  await readAnswer(await fetch(editionAddress(map), { method: "DELETE" }));
}
