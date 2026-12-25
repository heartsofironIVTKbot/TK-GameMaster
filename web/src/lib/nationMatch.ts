import { canonicalName, nationMatchKeys } from "@/data/nationCategories";

/**
 * Which nation of the map each of the bot's names is: the same name first
 * (Taiwan is "Republic of China" on both), then the looser matching
 * ("Republic of China" and "China" are both "china" to it). No nation is
 * used twice; names the map doesn't have are left out.
 */
export function matchNations<T extends { tag: string; name: string; slot_key?: string | null }>(names: readonly string[], nations: readonly T[]): Map<string, T> {
  const claimed = new Set<string>();
  const found = new Map<string, T>();
  const claim = (name: string, nation: T | undefined) => {
    if (!nation) return;
    claimed.add(nation.tag);
    found.set(name, nation);
  };
  for (const name of names) claim(name, nations.find((nation) => !claimed.has(nation.tag) && (nation.slot_key === name || nation.name === name)));
  for (const name of names) {
    if (found.has(name)) continue;
    const key = canonicalName(name);
    claim(name, nations.find((nation) => !claimed.has(nation.tag) && nationMatchKeys(nation.tag, nation.slot_key ?? "", nation.name).has(key)));
  }
  return found;
}
