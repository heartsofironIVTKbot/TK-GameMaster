// The browser's part: make a built-in map again from the mod library's copies,
// or the map of a mod's own game mode, and send it. The server has too little memory to read a whole mod.
import { treesNote } from "@/components/customMaps/words";
import { scenarioOf } from "@/data/scenarioData";
import { choiceOf, suggestNations, withChoices, type Choice } from "@/lib/customMaps/finishMap";
import type { SavedNation } from "@/lib/customMaps/savedMap";
import { saveMap } from "@/lib/customMaps/saveMap";
import { BUILT_IN, editionAddress, isModeMap, modsOf, onlyNations, sourcesOf, type MadeMapId, type ModeMapId } from "@/lib/mapEditions/editionTypes";
import type { CustomMap } from "@/lib/mapReader/customMap";
import type { MapReader } from "@/lib/mapReader/workerClient";
import { MAP_STARTS, type MapWithTrees } from "@/lib/mapVersions";
import { readAnswer } from "@/lib/modLibrary/libraryClient";
import type { LibraryMod } from "@/lib/modLibrary/libraryTypes";
import { modeLabel } from "@/lib/modModes/modMode";

type Progress = (step: string, done?: number, total?: number) => void;

/** The majors of a mod's mode, from the built-in map of the same mod. */
const knownMajors = (map: ModeMapId): ReadonlySet<string> | undefined => {
  const same = BUILT_IN.find((other) => modsOf(other).join() === modsOf(map).join());
  return same && scenarioOf(same).majorTags;
};

/** The nations of a mode's map. What was decided about them on the map before
 * stays: who is a major, their names and colors. */
function nationsFor(map: ModeMapId, made: CustomMap, before: readonly SavedNation[] | null): SavedNation[] {
  const known = knownMajors(map);
  const nations = suggestNations(made).map((nation) => ({ ...nation, ...(before ? { major: false } : known && { major: known.has(nation.tag) }) }));
  return withChoices(nations, new Map((before ?? []).map((nation): [string, Choice] => [nation.tag, choiceOf(nation)])));
}

export async function makeEdition(reader: MapReader, map: MadeMapId, label: string, library: readonly LibraryMod[], progress: Progress): Promise<void> {
  // A new mod's mode gets its map while the mod still waits for a yes.
  const sources = sourcesOf(map, (key) => {
    const mod = library.find((entry) => entry.key === key);
    return mod?.live ?? (isModeMap(map) ? mod?.versions[0] : null);
  });
  if (!sources) throw new Error("The library doesn't have all mods of this map yet.");
  await readAnswer(await fetch(editionAddress(map), { method: "POST" }));
  const [game, ...mods] = sources.copies;
  progress("Opening its mods");
  await reader.open(game, mods);
  await reader.readSave(null);
  progress("Reading its nations");
  if (isModeMap(map)) {
    const { choices } = await readAnswer<{ choices: { nations: SavedNation[]; water: string | null } | null }>(await fetch(editionAddress(map), { cache: "no-store" }));
    const made = await reader.build();
    const nations = nationsFor(map, made, choices?.nations ?? null);
    await saveMap(reader, made, modeLabel(label), nations, treesNote(made.date, made.mods), progress, { water: choices?.water, edition: { map, madeFrom: sources.madeFrom } });
    return;
  }
  const { default: all } = await import("@/data/nationNames.json");
  const names: Record<string, string> = all[map];
  const made = onlyNations(await reader.build(MAP_STARTS[map]), names);
  const nations = Object.keys(made.nations).map((tag) => ({ tag, name: names[tag], playable: true, major: false }));
  await saveMap(reader, made, label, nations, treesNote(made.date, made.mods), progress, { edition: { map, madeFrom: sources.madeFrom } });
}

/** Back to the edition before. */
export async function undoEdition(map: MapWithTrees): Promise<void> {
  await readAnswer(await fetch(editionAddress(map), { method: "DELETE" }));
}
