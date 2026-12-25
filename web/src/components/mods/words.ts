import { modsBelow, type LibraryMod } from "@/lib/modLibrary/libraryTypes";
import type { Topic } from "@/lib/modLibrary/modNews";
import { ANY_MOD, kindOf, kindText, KNOWN_MODS, type ModKind } from "@/lib/modKinds";

export const TOPIC_NAMES: Record<Topic, string> = {
  nation: "Nation", statistics: "Statistics", ideas: "National ideas", trees: "Focus tree", map: "Map",
};
/** What each of them covers. */
export const TOPIC_HINTS: Record<Topic, string> = {
  nation: "Name, colour, leader, flag, party support", statistics: "Stability and war support", ideas: "National spirits",
  trees: "Focuses and what they do", map: "States, factories, resources, armies",
};

export interface ListedMod {
  mod: LibraryMod;
  /** How many mods it goes on top of. */
  depth: number;
}

/** Main mods by name, each followed by its sub-mods, and the add-ons. */
export function inGroups(library: readonly LibraryMod[]): { main: ListedMod[]; addon: ListedMod[] } {
  const mods = library.filter((mod) => !mod.isGame);
  const groups = { main: [] as ListedMod[], addon: [] as ListedMod[] };
  const add = (list: ListedMod[], mod: LibraryMod, depth: number) => {
    if ([...groups.main, ...groups.addon].some((entry) => entry.mod === mod)) return;
    list.push({ mod, depth });
    for (const other of mods) if (other.parent === mod.key) add(list, other, depth + 1);
  };
  for (const mod of mods) {
    if (mod.parent === ANY_MOD) add(groups.addon, mod, 0);
    else if (modsBelow(mod.key, library).length === 0) add(groups.main, mod, 0);
  }
  // Mods that name each other have no main mod among them.
  for (const mod of mods) add(groups.main, mod, 0);
  return groups;
}

export const parentName = (parent: string | null, library: readonly LibraryMod[]): string | null =>
  parent === "game" ? "the plain game" : library.find((mod) => mod.key === parent)?.name ?? KNOWN_MODS[parent ?? ""]?.name ?? null;

/** What a mod is, for the line under its name. */
export function kindIn(mod: Pick<LibraryMod, "parent">, library: readonly LibraryMod[]): { kind: ModKind; text: string } {
  const kind = kindOf(mod.parent);
  return { kind, text: kindText(kind, parentName(mod.parent, library)) };
}
