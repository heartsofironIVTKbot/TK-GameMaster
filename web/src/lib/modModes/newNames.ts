// Presets store nations by name. When GameMaster's owner renames one on a mod's
// map, or an update of the mod does, presets made before follow.
import type { GameMap } from "../customMaps/gameMap.ts";
import type { PresetData } from "../presetTypes.ts";
import type { FormerNames } from "./modeRows.ts";

/** Names of any time → what the map calls these nations now. Those that can't
 * be played on it any more are left out. */
export function namesNow({ nations, tags }: Pick<GameMap, "nations" | "tags">, former: FormerNames): (names: readonly string[]) => string[] {
  const [known, byTag] = [new Set(nations), new Map(tags.map((tag, index) => [tag, nations[index]]))];
  const now = (name: string) => (known.has(name) ? name : byTag.get(former[name] ?? ""));
  return (names) => [...new Set(names.flatMap((name) => now(name) ?? []))];
}

/** A preset for this map, as if it was made today. */
export function withNamesNow(data: PresetData, map: Pick<GameMap, "nations" | "tags">, former: FormerNames): PresetData {
  const now = namesNow(map, former);
  return {
    ...data,
    layout: data.layout && data.layout.map((group) => ({ ...group, tiers: group.tiers.map((tier) => ({ ...tier, nations: now(tier.nations) })) })),
    nation_locks: data.nation_locks.map((lock) => ({ ...lock, nations: now(lock.nations) })),
    ...(data.colors && { colors: Object.fromEntries(Object.entries(data.colors).flatMap(([name, color]) => now([name]).map((current) => [current, color]))) }),
  };
}
