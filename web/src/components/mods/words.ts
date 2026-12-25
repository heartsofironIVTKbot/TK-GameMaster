import { modsBelow, type LibraryMod } from "@/lib/modLibrary/libraryTypes";
import type { Topic } from "@/lib/modLibrary/modNews";

export const TOPIC_NAMES: Record<Topic, string> = {
  nation: "Nation", statistics: "Statistics", ideas: "National ideas", trees: "Focus tree", map: "Map",
};
/** What each of them covers. */
export const TOPIC_HINTS: Record<Topic, string> = {
  nation: "Name, colour, leader, flag, party support", statistics: "Stability and war support", ideas: "National spirits",
  trees: "Focuses and what they do", map: "States, factories, resources, armies",
};

/** Main mods by name, each followed by what goes on top of it. */
export function inOrder(library: readonly LibraryMod[]): { mod: LibraryMod; depth: number }[] {
  const mods = library.filter((mod) => !mod.isGame);
  const listed: { mod: LibraryMod; depth: number }[] = [];
  const add = (mod: LibraryMod, depth: number) => {
    if (listed.some((entry) => entry.mod === mod)) return;
    listed.push({ mod, depth });
    for (const other of mods) if (other.parent === mod.key) add(other, depth + 1);
  };
  const isMain = (mod: LibraryMod) => mod.parent === null || mod.parent === "game" || modsBelow(mod.key, library).length === 0;
  for (const mod of mods) if (isMain(mod)) add(mod, 0);
  // Mods that name each other have no main mod among them.
  for (const mod of mods) add(mod, 0);
  return listed;
}

export const parentName = (parent: string | null, library: readonly LibraryMod[]): string | null =>
  parent === "game" ? "Vanilla" : parent === null ? null : library.find((mod) => mod.key === parent)?.name ?? null;
