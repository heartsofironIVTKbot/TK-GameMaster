// Built-in maps that come in several versions, because sub-mods change their
// nations and focus trees. A game's own mod list says which one it is played on.
// scripts/build-nation-panels.mjs and build-focus-trees.mjs make them.

/** The Workshop mods of each such map, in load order. */
export const MAP_MODS = {
  road_to_56: ["820260968"],
  road_to_56_tk: ["820260968", "2790635823", "3342783457"],
} as const;

export type VersionedMap = keyof typeof MAP_MODS;

/** Plain map → its other version, and the sub-mod only that one has.
 * TommyKay's sub-mod is made on top of the Roleplay one. */
const OTHER_VERSION: Partial<Record<VersionedMap, { id: VersionedMap; with: string }>> = {
  road_to_56: { id: "road_to_56_tk", with: "3342783457" },
};

export interface MapVersion {
  id: VersionedMap;
  /** Mods of the game that this version doesn't have, by the names the host gave them. */
  otherMods: string[];
}

/** 820260968 in "https://steamcommunity.com/sharedfiles/filedetails/?id=820260968". */
const workshopId = (link: string) => /[?&]id=(\d+)/.exec(link)?.[1] ?? "";

export const hasVersions = (map: string | null): map is VersionedMap => map !== null && map in OTHER_VERSION;

/** The version of `map` that a game with these mods is played on. */
export function versionFor(map: VersionedMap, mods: readonly { name: string; link: string }[]): MapVersion {
  const ids = new Set(mods.map(({ link }) => workshopId(link)));
  const other = OTHER_VERSION[map];
  const id = other && ids.has(other.with) ? other.id : map;
  const own = new Set<string>(MAP_MODS[id]);
  return { id, otherMods: mods.filter(({ link }) => !own.has(workshopId(link))).map(({ name }) => name) };
}
