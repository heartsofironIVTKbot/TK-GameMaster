// A built-in map made again from the mod library: the panels and focus trees of
// its nations, as the newest copies have them. Its borders, which nations are on
// it and what they are called stay as they came with the site: players reserve
// by those, and the bot has the same list.
// The map of a mod's own game mode (modModes) is made and kept the same way,
// but all of it: there is none that came with the site.
import type { CustomMap } from "../mapReader/customMap.ts";
import { MAP_MODS, type MapWithTrees } from "../mapVersions.ts";
import { printOf, type LibraryVersion } from "../modLibrary/libraryTypes.ts";

/** Raised when the reader makes more of the same files, so that every map is
 * made once more. */
const READER = "1";

/** The map of a mod's game mode: "mod-" and the mod's Workshop number. */
export type ModeMapId = `mod-${string}`;
export type MadeMapId = MapWithTrees | ModeMapId;

export const modeMapId = (key: string): ModeMapId => `mod-${key}`;
export const isModeMap = (map: string): map is ModeMapId => /^mod-\d{5,12}$/.test(map);
/** Keys of the mods a map is made with. */
export const modsOf = (map: MadeMapId): readonly string[] => (isModeMap(map) ? [map.slice("mod-".length)] : MAP_MODS[map]);

export interface Edition {
  map: MadeMapId;
  /** What it was made from: the reader, the game's copy and each mod's. */
  madeFrom: string[];
  /** Nations on the map that its mods don't have any more, by name. They show
   * what they had before. */
  gone: string[];
  /** A mode's map, once players had it: the owner said yes to what it was made
   * from. That still counts when those copies went to make room. */
  agreed?: true;
}

/** How a built-in map stands, for the Mods page. */
export interface MapState {
  map: MapWithTrees;
  /** "old": the library has something newer than it was made from. "lacking":
   * not all of its mods are there. "kept": the owner took this one back. */
  state: "current" | "old" | "lacking" | "kept";
  /** Null: as it came with the site. */
  made: { at: number; by: string; gone: string[] } | null;
  /** Who is making it right now. */
  maker: string | null;
}

export const editionAddress = (map: string) => `/api/map-editions/${map}`;
export const isBuiltIn = (map: string): map is MapWithTrees => Object.hasOwn(MAP_MODS, map);
export const BUILT_IN = Object.keys(MAP_MODS) as MapWithTrees[];

type Copy = Pick<LibraryVersion, "fingerprint" | "print" | "focuses">;

/** The copies a map is made from, the game first. Null: some are missing, or
 * lack their focus trees. `live`: everyone's copy of a mod, by its key. */
export function sourcesOf<T extends Copy>(map: MadeMapId, live: (key: string) => T | null | undefined): { copies: T[]; madeFrom: string[] } | null {
  const mods = modsOf(map);
  const copies = ["game", ...mods].flatMap((key) => live(key) ?? []);
  if (copies.length <= mods.length || !copies.every((copy) => copy.focuses?.whole)) return null;
  return { copies, madeFrom: [READER, ...copies.flatMap((copy) => [printOf(copy), printOf(copy.focuses!)])] };
}

/** Only what players see on a map: a mod can have added nations since its
 * borders were drawn. `names`: the nations on it. */
export function onlyNations(map: CustomMap, names: Readonly<Record<string, string>>): CustomMap {
  const nations = Object.fromEntries(Object.entries(map.nations).filter(([tag]) => Object.hasOwn(names, tag)));
  const shown = new Set(Object.values(nations).flatMap(({ flag, portrait, spirits }) => [flag, portrait, ...spirits.map(({ icon }) => icon)]));
  return { ...map, nations, pictures: map.pictures.filter((path) => shown.has(path)) };
}

export const isSameSources = (one: readonly string[], other: readonly string[]) => one.length === other.length && one.every((print, index) => print === other[index]);
