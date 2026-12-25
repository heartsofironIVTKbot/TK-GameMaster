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

export const LONGEST_NAME = 60;

/** Without what Discord or GameMaster would read as something else. */
export const plainName = (name: string) => name.replace(/[\p{C}_*~`|<>@#:\\]+/gu, " ").replace(/\s+/g, " ").trim();

const clean = (name: string) => plainName(plainName(name).replace(/^Filler/, "The Filler").slice(0, 50));

/** Why a host can't give a nation this name. Null: they can. */
export function nameProblem(tag: string, name: string, nations: readonly Named[]): string | null {
  if (name === "") return "It needs a name.";
  if (name.length > LONGEST_NAME) return `It can have ${LONGEST_NAME} letters at most.`;
  if (plainName(name) !== name) return "Leave out signs like * _ ~ | < > @ # and :";
  if (/^filler/i.test(name)) return "GameMaster keeps names that start with Filler for itself.";
  const [key, own] = [canonicalName(name), nationMatchKeys(tag, name, name)];
  if (key === "") return "It needs letters from A to Z.";
  const other = nations.find((nation) => nation.tag !== tag && (own.has(canonicalName(nation.name)) || nationMatchKeys(nation.tag, nation.name, nation.name).has(key)));
  return other ? `Too close to ${other.name}: their reservations would get mixed up.` : null;
}

/** Tag → a name that belongs to it alone, as close to the game's as it can be. */
export function uniqueNames(nations: readonly Named[]): Map<string, string> {
  let named = nations.map(({ tag, name }) => ({ tag, name: clean(name) || tag }));
  const clashing = new Set(nameClashes(named).map((nation) => nation.tag));
  named = named.map((nation) => (clashing.has(nation.tag) ? { ...nation, name: `${nation.name} (${nation.tag})` } : nation));
  return new Map(named.map(({ tag, name }) => [tag, name]));
}
