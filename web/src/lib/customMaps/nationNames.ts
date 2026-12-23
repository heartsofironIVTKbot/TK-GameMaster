// A nation's name is its reservation, and the site and bot match names
// loosely ("German Reich" is "Germany"). On a painted map both can exist, so
// names that could be mistaken for each other get their tag added.
import { canonicalName, nationMatchKeys } from "../../data/nationMatching.ts";

interface Named {
  tag: string;
  name: string;
}

/** Nations whose name also points to another nation. */
export function nameClashes<T extends Named>(nations: readonly T[]): T[] {
  const holders = new Map<string, Set<string>>();
  for (const { tag, name } of nations) {
    for (const key of nationMatchKeys(tag, name, name)) holders.set(key, (holders.get(key) ?? new Set()).add(tag));
  }
  return nations.filter(({ name }) => (holders.get(canonicalName(name))?.size ?? 0) > 1 || canonicalName(name) === "");
}

const clean = (name: string) =>
  name.replace(/[\p{C}_*~`|<>@#:\\]+/gu, " ").replace(/\s+/g, " ").trim().replace(/^Filler/, "The Filler").slice(0, 50).trim();

/** Tag → a name that belongs to it alone, as close to the game's as it can be. */
export function uniqueNames(nations: readonly Named[]): Map<string, string> {
  let named = nations.map(({ tag, name }) => ({ tag, name: clean(name) || tag }));
  const clashing = new Set(nameClashes(named).map((nation) => nation.tag));
  named = named.map((nation) => (clashing.has(nation.tag) ? { ...nation, name: `${nation.name} (${nation.tag})` } : nation));
  return new Map(named.map(({ tag, name }) => [tag, name]));
}
