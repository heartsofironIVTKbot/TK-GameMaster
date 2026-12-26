// Built-in maps with focus trees, and the mods those were read with. Sub-mods
// change nations and trees, so Road to 56 comes in several versions: a game's
// own mod list says which one it is played on, and what else it has.
// scripts/build-nation-panels.mjs and build-focus-trees.mjs make them.

/** The Workshop mods of each such map, in load order. */
export const MAP_MODS = {
  vanilla_1936: [],
  road_to_56: ["820260968"],
  road_to_56_tk: ["820260968", "2790635823", "3342783457"],
  kaiserreich: ["1521695605"],
  modern_md: ["2777392649"],
  modern_nv: ["1827273767"],
  modern_tfr: ["3350890356"],
  tfb: ["2559317737", "3642935694"],
  oak: ["2566601386"],
  horst: ["3516496049"],
  bffu: ["3765324616"],
  old_world_blues: ["2265420196"],
  equestria: ["1826643372"],
  lord_of_the_rings: ["1314446921"],
} as const;

export type MapWithTrees = keyof typeof MAP_MODS;

/** Maps that came without a game mode. Their mods bring one themselves, as
 * every other main mod does (modModes). */
const WITHOUT_MODE: ReadonlySet<string> = new Set<MapWithTrees>(["old_world_blues", "equestria", "lord_of_the_rings"]);

/** Mods of the game modes that come with GameMaster. */
export const MODS_WITH_MODE: ReadonlySet<string> = new Set(Object.entries(MAP_MODS).flatMap(([map, mods]) => (WITHOUT_MODE.has(map) ? [] : mods)));

/** The start a map shows, where that isn't the mod's first choice. */
export const MAP_STARTS: Partial<Record<MapWithTrees, string>> = {
  // The panels that came with the site show this one.
  modern_nv: "2016.6.1",
  // Its other start, a day later, has fewer nations.
  tfb: "1936.1.1",
  // Its "I hate Asia" start is the same day at 20:00.
  horst: "1936.1.1.16",
};

/** Plain map → its other version, and the sub-mod only that one has.
 * TommyKay's sub-mod is made on top of the Roleplay one. */
const OTHER_VERSION: Partial<Record<MapWithTrees, { id: MapWithTrees; with: string }>> = {
  road_to_56: { id: "road_to_56_tk", with: "3342783457" },
};

export interface MapVersion {
  id: MapWithTrees;
  /** Mods of the game that this version doesn't have, by the names the host gave them. */
  otherMods: string[];
}

/** 820260968 in "https://steamcommunity.com/sharedfiles/filedetails/?id=820260968". */
const workshopId = (link: string) => /[?&]id=(\d+)/.exec(link)?.[1] ?? "";

/** Whether it matters which mods a game on this map has. */
export const hasTrees = (map: string | null): map is MapWithTrees => map !== null && Object.hasOwn(MAP_MODS, map);

/** The version of `map` that a game with these mods is played on. */
export function versionFor(map: MapWithTrees, mods: readonly { name: string; link: string }[]): MapVersion {
  const ids = new Set(mods.map(({ link }) => workshopId(link)));
  const other = OTHER_VERSION[map];
  const id = other && ids.has(other.with) ? other.id : map;
  const own = new Set<string>(MAP_MODS[id]);
  return { id, otherMods: mods.filter(({ link }) => !own.has(workshopId(link))).map(({ name }) => name) };
}
