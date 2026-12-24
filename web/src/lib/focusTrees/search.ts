// Finding focuses by their words, and by the game's filters.
import { plainText } from "./text.ts";
import type { FocusEntry } from "./types.ts";

/** Without capitals and accents: "Köln" is found with "koln". */
const simple = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Each focus's words, made once per tree. */
export type SearchIndex = readonly { id: string; name: string; rest: string }[];

export const indexOf = (focuses: readonly FocusEntry[]): SearchIndex =>
  focuses.map(({ id, name, description, effects }) => ({
    id,
    name: simple(name),
    rest: simple([description, ...effects.map((line) => plainText(line.text))].join("\n")),
  }));

/** The focuses that have every word asked for, those with it in their name
 * first. Null: nothing was asked. */
export function search(index: SearchIndex, asked: string): string[] | null {
  const words = simple(asked).split(/\s+/).filter(Boolean);
  if (words.length === 0) return null;
  const [named, others]: [string[], string[]] = [[], []];
  for (const { id, name, rest } of index) {
    if (words.every((word) => name.includes(word))) named.push(id);
    else if (words.every((word) => name.includes(word) || rest.includes(word))) others.push(id);
  }
  return [...named, ...others];
}

/** Those with any of the chosen filters. Null: none is chosen. */
export function withFilters(focuses: readonly FocusEntry[], chosen: ReadonlySet<string>): Set<string> | null {
  if (chosen.size === 0) return null;
  return new Set(focuses.filter(({ filters }) => filters.some((filter) => chosen.has(filter))).map(({ id }) => id));
}
