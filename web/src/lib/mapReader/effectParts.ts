// The parts effects are put into words with: how to get a number, a country or
// a name out of the script, and one of the game's sentences filled with them.
import { plainName } from "./definitions.ts";
import { asText, Block, type Value } from "./block.ts";
import { readable } from "./conditionScopes.ts";
import { paint, toLines, type Filled, type Fillings, type Scope, type TipLine } from "./tooltip.ts";
import type { Here, Kind, Words } from "./words.ts";

/** Gets one filling out of an effect. Undefined: it isn't there or can't be known. */
export type Get = (value: Value, here: Here, words: Words) => string | number | undefined;

/** `key = X` is X itself; of `key = { … }` it is the first of these fields. */
export function part(value: Value, fields: readonly string[]): Value | undefined {
  if (!(value instanceof Block)) return value;
  for (const field of fields) if (value.get(field) !== undefined) return value.get(field);
  return undefined;
}

export const numberOf = (value: Value | undefined, words: Words, here: Here): number | undefined =>
  words.memory.number(value, here.scope, here.prev);

/** `years = 1 months = 2 days = 5` as "1 year, 2 months, 5 days": the game
 * names the units the script uses. `days` is about how many that are in all.
 * Null when one of them can't be known, undefined when there are none. */
export function timeSpan(value: Block, here: Here, words: Words): { text: string; days: number } | null | undefined {
  const parts: string[] = [];
  let days = 0;
  for (const [unit, length] of [["year", 365], ["month", 30], ["day", 1]] as const) {
    if (value.get(`${unit}s`) === undefined) continue;
    const count = numberOf(value.get(`${unit}s`), words, here);
    if (count === undefined) return null;
    days += count * length;
    const shown = Math.abs(Math.round(count));
    parts.push(`${paint(String(shown), "H")} ${unit}${shown === 1 ? "" : "s"}`);
  }
  return parts.length === 0 ? undefined : { text: parts.join(", "), days };
}

/** A country, state or person the way a sentence names it. */
function nameOfScope(scope: Scope, words: Words): string | undefined {
  if (scope.kind === "other") return undefined;
  return words.tip.scopeName(scope) ?? `that ${scope.kind === "character" ? "person" : scope.kind}`;
}

/** Who a script has saved under a name only the running game knows, but the
 * name itself often says it: "Leader of the reds (chosen during the game)". */
function saved(value: Value | undefined): string | undefined {
  const [, id = ""] = /^event_target:(\w+)$/i.exec(asText(value) ?? "") ?? [];
  const name = readable(id);
  return name === null ? undefined : `${name} (chosen during the game)`;
}

export function countryName(value: Value | undefined, here: Here, words: Words): string | undefined {
  const scope = words.scopeOf(asText(value) ?? "", here);
  return scope.kind === "country" ? nameOfScope(scope, words) : scope.kind === "other" ? saved(value) : undefined;
}

export function stateName(value: Value | undefined, here: Here, words: Words): string | undefined {
  const scope = words.scopeOf(asText(value) ?? "", here);
  return scope.kind === "state" ? nameOfScope(scope, words) : scope.kind === "other" ? saved(value) : undefined;
}

/** What players call the thing with this id. A variable can hold the id. */
export function nameOf(value: Value | undefined, here: Here, words: Words): string | undefined {
  const text = asText(value);
  if (text === undefined || text === "") return undefined;
  const id = text.replace(/^(mio|sp|token):/i, "");
  if (/^var:/i.test(id)) {
    const known = words.memory.read(id, here.scope, here.prev);
    return typeof known === "string" ? nameOf(known, here, words) : undefined;
  }
  // Its own name first: a doctrine track and a kind of unit can share an id.
  return words.tip.nameFor(id, id, words.look.names.get(id) ?? id);
}

export const number = (...fields: string[]): Get => (value, here, words) => numberOf(part(value, fields), words, here);
export const country = (...fields: string[]): Get => (value, here, words) => countryName(part(value, fields), here, words);
export const state = (...fields: string[]): Get => (value, here, words) => stateName(part(value, fields), here, words);
export const named = (...fields: string[]): Get => (value, here, words) => nameOf(part(value, fields), here, words);
/** The first of these that is there. */
export const either = (...gets: Get[]): Get => (value, here, words) => {
  for (const get of gets) {
    const found = get(value, here, words);
    if (found !== undefined) return found;
  }
  return undefined;
};

/** Who or what is spoken of already. */
export const thisCountry: Get = (_value, here, words) => (here.scope.kind === "country" ? nameOfScope(here.scope, words) : undefined);
export const thisState: Get = (_value, here, words) => (here.scope.kind === "state" ? nameOfScope(here.scope, words) : undefined);

export type Places = Readonly<Record<string, Get>>;

/** Undefined when one of the places can't be filled. */
export function fill(places: Places, value: Value, here: Here, words: Words): Fillings | undefined {
  const fillings: Record<string, string | number> = {};
  for (const [place, get] of Object.entries(places)) {
    const filling = get(value, here, words);
    if (filling === undefined) return undefined;
    fillings[place] = filling;
  }
  return fillings;
}

/** One of the game's sentences, each place filled from the effect. */
export const sentence = (key: string, places: Places = {}): Kind => (value, here, words) => {
  const fillings = fill(places, value, here, words);
  return fillings ? words.say(key, fillings, here) : null;
};

/** The game has one sentence for more and one for less. */
export const upOrDown = (up: string, down: string, place: string, amount: Get, more: Places = {}): Kind => (value, here, words) => {
  const size = amount(value, here, words);
  const others = fill(more, value, here, words);
  if (typeof size !== "number" || !others) return null;
  return size === 0 ? [] : words.say(size > 0 ? up : down, { ...others, [place]: Math.abs(size) }, here);
};

/** For `key = yes` and `key = no`. */
export const yesOrNo = (yes: Kind, no: Kind): Kind => (value, here, words, key) => (asText(value) === "no" ? no : yes)(value, here, words, key);

/** Our own sentence, with places in {braces}. */
export const own = (text: string, places: Places = {}): Kind => (value, here, words) => {
  const fillings = fill(places, value, here, words);
  return fillings ? words.plain(text.replace(/\{(\w+)\}/g, (_whole, place: string) => String(fillings[place])), here) : null;
};

/** The same instruction for each entry of `key = { A B }` or for `key = A`. */
export const each = (one: (id: string, here: Here, words: Words) => TipLine[] | null): Kind => (value, here, words) => {
  const ids = (value instanceof Block ? value.items() : [value]).map((item) => asText(item) ?? "").filter(Boolean);
  const lines = ids.map((id) => one(id, here, words) ?? [{ depth: here.depth, text: plainName(id.replace(/^var:/, "")), unsure: true as const }]);
  return ids.length > 0 ? lines.flat() : value instanceof Block && value.size === 0 ? [] : null;
};

/** A sentence of the mod itself. */
export const spoken = (line: Filled | undefined, here: Here): TipLine[] | null => (line ? toLines(line, here.depth, true) : null);

/** A sentence that stands above others ends in a colon and nothing else. */
export function asTitle(text: string): string {
  const line = text.trim().replace(/\s*\n\s*/g, " ");
  return /:(?:§!)*$/.test(line) ? line : `${line.replace(/[.\s]+((?:§!)*)$/, "$1")}:`;
}

/** A heading with lines below it; nothing when there are none. */
export const under = (title: string, lines: readonly TipLine[], here: Here): TipLine[] =>
  lines.length > 0 ? [{ depth: here.depth, text: title }, ...lines] : [];
