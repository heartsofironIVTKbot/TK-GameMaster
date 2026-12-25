// Effects that are about the script itself: variables, lists, chance, loops,
// a mod's own sentences, and what leads to events, decisions and focuses.
import { asText, Block, type Value } from "./block.ts";
import { asTitle, each, named, nameOf, numberOf, part, sentence, spoken, under } from "./effectParts.ts";
import type { EventInfo } from "./lookups.ts";
import { isShare, type Known } from "./focusMemory.ts";
import { inside } from "./ideaWords.ts";
import { withoutIcons } from "./sprites.ts";
import { formatNumber, paint, type Filled, type Fillings, type Scope, type TipLine } from "./tooltip.ts";
import type { Here, Kind, Words } from "./words.ts";

const NOTHING: TipLine[] = [];
/** More rounds of a loop than this say nothing a player would read. */
const MAX_ROUNDS = 40;
const MAX_SIZE = 300;

// ---- Variables. The game says nothing about them unless the script brings a
// sentence of its own, but later lines use their values.

/** `{ x = 5 }` and `{ var = x value = 5 }` both occur. */
export function change(block: Block): { name: string; by: Value | undefined; tooltip: Value | undefined } | null {
  const tooltip = block.get("tooltip");
  const name = block.text("var") ?? block.text("which") ?? block.text("name");
  if (name !== undefined) return { name, by: block.get("value"), tooltip };
  for (const [key, value] of block.entries()) if (key !== null && key.toLowerCase() !== "tooltip") return { name: key, by: value, tooltip };
  return null;
}

/** A sentence about a number that was $LEFT$ and has $RIGHT$ added. */
function aboutChange(tooltip: Value, left: Known | undefined, right: Known | undefined, here: Here, words: Words): TipLine[] | null {
  const show = (known: Known | undefined) => (typeof known === "object" ? (words.tip.scopeName(known) ?? undefined) : known);
  const fillings: Fillings = { LEFT: show(left), RIGHT: show(right), VALUE: show(right) };
  const key = asText(tooltip);
  if (key !== undefined) return key === "" ? [] : spoken(words.tip.line(key, fillings, here.scope, here.prev), here);
  const filled = new Block();
  for (const [name, value] of (tooltip as Block).entries()) filled.push(name, value);
  for (const [name, value] of Object.entries(fillings)) if (value !== undefined) filled.push(name, value);
  return spoken(words.tip.bound(filled, here.scope, here.prev), here);
}

const STEPS: Record<string, (old: number, by: number) => number> = {
  add_to: (old, by) => old + by,
  subtract_from: (old, by) => old - by,
  multiply: (old, by) => old * by,
  divide: (old, by) => (by === 0 ? 0 : old / by),
  modulo: (old, by) => (by === 0 ? 0 : old % by),
};

/** A variable nobody has set yet counts as 0 in the game. One we have merely
 * no value for doesn't. */
function before(name: string, temporary: boolean, here: Here, words: Words): Known | undefined {
  const { memory } = words;
  const isNew = temporary ? memory.isNewScratch(name) : memory.isUnset(name, here.scope, here.prev);
  return memory.read(name, here.scope, here.prev) ?? (isNew ? 0 : undefined);
}

const setVariable = (temporary: boolean): Kind => (value, here, words) => {
  const what = value instanceof Block ? change(value) : null;
  if (!what) return [];
  const left = before(what.name, temporary, here, words);
  const { result: known, guess } = words.memory.guessing(() => words.memory.value(what.by, here.scope, here.prev));
  words.memory.write(what.name, known, temporary, here.scope, here.prev, what.by, guess);
  return what.tooltip === undefined ? [] : aboutChange(what.tooltip, left, known, here, words);
};

const changeVariable = (step: keyof typeof STEPS, temporary: boolean): Kind => (value, here, words) => {
  const what = value instanceof Block ? change(value) : null;
  if (!what) return [];
  const { result: [old, by], guess } = words.memory.guessing(() => [before(what.name, temporary, here, words), words.memory.value(what.by, here.scope, here.prev)]);
  const assumed = words.memory.isAssumed(what.name, old, here.scope, here.prev);
  const unclear = assumed && isShare(step, by);
  const result = typeof old === "number" && typeof by === "number" && !unclear ? STEPS[step](old, by) : undefined;
  words.memory.write(what.name, result, temporary, here.scope, here.prev, assumed ? what.by : undefined, guess);
  return what.tooltip === undefined ? [] : aboutChange(what.tooltip, old, by, here, words);
};

const clampVariable = (temporary: boolean): Kind => (value, here, words) => {
  if (!(value instanceof Block)) return [];
  const name = value.text("var") ?? value.text("name") ?? "";
  const edge = (key: string) => (value.get(key) === undefined ? null : numberOf(value.get(key), words, here));
  const { result: { old, min, max }, guess } = words.memory.guessing(() => ({ old: before(name, temporary, here, words), min: edge("min"), max: edge("max") }));
  const known = typeof old === "number" && min !== undefined && max !== undefined;
  words.memory.write(name, known ? Math.max(min ?? -Infinity, Math.min(max ?? Infinity, old)) : undefined, temporary, here.scope, here.prev, undefined, guess);
  return [];
};

const roundVariable = (temporary: boolean): Kind => (value, here, words) => {
  const name = asText(value instanceof Block ? value.get("var") : value) ?? "";
  const { result: old, guess } = words.memory.guessing(() => before(name, temporary, here, words));
  words.memory.write(name, typeof old === "number" ? Math.round(old) : undefined, temporary, here.scope, here.prev, undefined, guess);
  return [];
};

/** The dice decide. */
const rollVariable = (temporary: boolean): Kind => (value, here, words) => {
  const name = asText(value instanceof Block ? (value.get("var") ?? value.get("name")) : value) ?? "";
  if (name) words.memory.write(name, undefined, temporary, here.scope, here.prev);
  return [];
};

const variableKinds: Record<string, Kind> = {
  clear_variable: (value, here, words) => {
    for (const name of value instanceof Block ? value.items().map((item) => asText(item) ?? "") : [asText(value) ?? ""]) {
      words.memory.write(name, 0, false, here.scope, here.prev);
    }
    return [];
  },
};
for (const temporary of [false, true]) {
  const name = temporary ? "temp_variable" : "variable";
  variableKinds[`set_${name}`] = setVariable(temporary);
  variableKinds[`clamp_${name}`] = clampVariable(temporary);
  variableKinds[`round_${name}`] = roundVariable(temporary);
  variableKinds[`set_${name}_to_random`] = rollVariable(temporary);
  for (const step of Object.keys(STEPS)) variableKinds[`${step}_${name}`] = changeVariable(step, temporary);
}

// ---- Lists.

/** What goes into a list or out of it, and where. Undefined: it can't be
 * known; null: the script doesn't say. */
interface Entry {
  list: string;
  item: Known | undefined | null;
  index: number | undefined | null;
}

/** `{ list = x }` and `{ array = list value = x index = 2 }` both occur. */
function entryOf(value: Value, here: Here, words: Words): Entry | null {
  if (!(value instanceof Block)) return null;
  const list = value.text("array");
  const written = list === undefined ? value.values[0] : value.get("value");
  const name = list ?? value.keys[0];
  if (!name) return null;
  return {
    list: name,
    item: written === undefined ? null : words.memory.value(written, here.scope, here.prev),
    index: list === undefined || value.get("index") === undefined ? null : numberOf(value.get("index"), words, here),
  };
}

const same = (a: Known, b: Known): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Undefined when nobody can tell what the list looks like afterwards. */
type ListStep = (items: readonly Known[], entry: Entry, here: Here) => readonly Known[] | undefined;

const changeList = (step: ListStep, temporary: boolean): Kind => (value, here, words) => {
  const entry = entryOf(value, here, words);
  if (!entry) return [];
  // A scratch list nobody has filled yet is an empty one.
  const items = words.memory.list(entry.list, here.scope, here.prev) ?? (temporary && !words.memory.isKept(entry.list) ? [] : undefined);
  words.memory.setList(entry.list, items && step(items, entry, here), temporary, here.scope, here.prev);
  return [];
};

/** Without a value the country or state spoken of is added. */
const added: ListStep = (items, { item, index }, here) => {
  if (item === undefined || index === undefined) return undefined;
  const at = index ?? items.length;
  return [...items.slice(0, at), item ?? here.scope, ...items.slice(at)];
};

/** Without a value or a place the last one goes. */
const removed: ListStep = (items, { item, index }) => {
  if (item === undefined || index === undefined) return undefined;
  if (item !== null) return items.filter((other) => !same(other, item));
  return items.filter((_other, at) => at !== (index ?? items.length - 1));
};

/** `{ array = list size = 5 value = 0 }` and `{ list = 5 }` */
const resizeList = (temporary: boolean): Kind => (value, here, words) => {
  if (!(value instanceof Block)) return [];
  const named = value.text("array");
  const name = named ?? value.keys[0];
  if (!name) return [];
  const size = numberOf(named === undefined ? value.values[0] : value.get("size"), words, here);
  const filler = value.get("value") === undefined ? 0 : words.memory.value(value.get("value"), here.scope, here.prev);
  const old = words.memory.list(name, here.scope, here.prev) ?? (temporary && !words.memory.isKept(name) ? [] : undefined);
  const items = old && size !== undefined && size <= MAX_SIZE && filler !== undefined
    ? Array.from({ length: Math.max(0, size) }, (_nothing, index) => old[index] ?? filler)
    : undefined;
  words.memory.setList(name, items, temporary, here.scope, here.prev);
  return [];
};

const emptyList = (temporary: boolean): Kind => (value, here, words) => {
  const name = asText(value);
  if (name) words.memory.setList(name, [], temporary, here.scope, here.prev);
  return [];
};

/** `find_highest_in_array = { array = a value = v index = i }` */
const findIn = (better: (a: number, b: number) => boolean): Kind => (value, here, words) => {
  if (!(value instanceof Block)) return [];
  const items = words.memory.list(value.text("array") ?? "", here.scope, here.prev);
  let best: number | undefined;
  if (items?.length && items.every((item) => typeof item === "number")) {
    best = 0;
    for (let i = 1; i < items.length; i++) if (better(items[i] as number, items[best] as number)) best = i;
  }
  words.memory.write(value.text("value") ?? "v", best === undefined ? undefined : items![best], true, here.scope, here.prev);
  words.memory.write(value.text("index") ?? "i", best, true, here.scope, here.prev);
  return [];
};

const listKinds: Record<string, Kind> = {
  add_to_array: changeList(added, false),
  add_to_temp_array: changeList(added, true),
  remove_from_array: changeList(removed, false),
  remove_from_temp_array: changeList(removed, true),
  clear_array: emptyList(false),
  clear_temp_array: emptyList(true),
  resize_array: resizeList(false),
  resize_temp_array: resizeList(true),
  find_highest_in_array: findIn((a, b) => a > b),
  find_lowest_in_array: findIn((a, b) => a < b),
};
for (const kind of ["get_highest_scored_country", "get_sorted_scored_countries", "get_highest_scored_country_temp", "get_sorted_scored_countries_temp"]) {
  // They leave a country in a variable; nobody but the game can say which.
  listKinds[kind] = (value, here, words) => {
    if (value instanceof Block) {
      const name = value.text("var");
      if (name) words.memory.write(name, undefined, kind.endsWith("_temp"), here.scope, here.prev);
      for (const key of ["array", "scores"]) if (value.text(key)) words.memory.setList(value.text(key)!, undefined, true, here.scope, here.prev);
    }
    return [];
  };
}

// ---- Loops.

const LOOP_WORDS: ReadonlySet<string> = new Set([
  "array", "value", "index", "break", "start", "end", "compare", "add", "tooltip", "limit", "condition", "random_select_amount",
]);

/** The rounds one after the other, each starting from what the last one left. */
function rounds(block: Block, count: number, begin: (round: number) => Here, words: Words): TipLine[] {
  const lines: TipLine[] = [];
  const stop = block.text("break") ?? "break";
  for (let round = 0; round < count; round++) {
    const inner = begin(round);
    lines.push(...words.effects(block, inner, LOOP_WORDS));
    if (words.memory.read(stop, inner.scope, inner.prev)) break;
  }
  return lines;
}

/** Nobody can tell how often or with what: one round, with nothing known
 * about what it is about. */
function anyRound(block: Block, here: Here, words: Words): TipLine[] {
  const [lines] = words.perhaps([
    () => {
      for (const name of [block.text("value") ?? "v", block.text("index") ?? "i"]) words.memory.write(name, undefined, true, here.scope, here.prev);
      return words.effects(block, inside(here), LOOP_WORDS);
    },
  ]);
  return lines;
}

/** `for_loop_effect = { start = 0 end = 5 value = v … }` */
const countingLoop: Kind = (value, here, words) => {
  if (!(value instanceof Block)) return null;
  const [start, end, step] = [["start", 0], ["end", undefined], ["add", 1]].map(([key, usual]) =>
    value.get(key as string) === undefined ? (usual as number | undefined) : numberOf(value.get(key as string), words, here),
  );
  if (start === undefined || end === undefined || !step) return under("Several times:", anyRound(value, here, words), here);
  const compare = value.text("compare") ?? "less_than";
  const count = Math.max(0, Math.ceil((end - start) / step + (/equals/.test(compare) ? 1e-9 : 0)));
  if (count > MAX_ROUNDS) return under(`${paint(String(count), "Y")} times:`, anyRound(value, here, words), here);
  return rounds(value, count, (round) => {
    words.memory.write(value.text("value") ?? "v", start + round * step, true, here.scope, here.prev);
    return here;
  }, words);
};

/** `for_each_loop = { array = a … }`: the entry is in a variable. */
const listLoop: Kind = (value, here, words) => {
  if (!(value instanceof Block)) return null;
  const items = words.memory.list(value.text("array") ?? "", here.scope, here.prev);
  if (!items || items.length > MAX_ROUNDS) return under("For each one in a list:", anyRound(value, here, words), here);
  return rounds(value, items.length, (round) => {
    words.memory.write(value.text("value") ?? "v", items[round], true, here.scope, here.prev);
    words.memory.write(value.text("index") ?? "i", round, true, here.scope, here.prev);
    return here;
  }, words);
};

const asScope = (known: Known): Scope =>
  typeof known === "object" ? known : typeof known === "number" ? { kind: "state", id: known } : { kind: "other" };

/** `for_each_scope_loop = { array = a … }`: each entry is stepped into. */
const scopeLoop: Kind = (value, here, words) => {
  if (!(value instanceof Block)) return null;
  const title = words.tip.bound(value.get("tooltip"), here.scope, here.prev)?.text;
  const items = words.memory.list(value.text("array") ?? "", here.scope, here.prev);
  const step = (scope: Scope): Here => ({ ...inside(here), scope, prev: here.scope, outer: here });
  if (title === undefined && items && items.length <= MAX_ROUNDS) {
    return items.flatMap((item) => {
      const scope = asScope(item);
      return under(`${paint(words.tip.scopeName(scope) ?? "That one", "Y")}:`, words.effects(value, step(scope), LOOP_WORDS), here);
    });
  }
  const [any, name] = oneOf(items);
  const [lines] = words.perhaps([() => words.effects(value, step(any), LOOP_WORDS)]);
  return under(asTitle(title ?? `Every ${name} in a list`), lines, here);
};

/** What kind of thing a list is made of; mostly it is countries. */
const oneOf = (items: readonly Known[] | undefined): [Scope, string] =>
  items?.[0] !== undefined && asScope(items[0]).kind === "state" ? [{ kind: "state", id: null }, "state"] : [{ kind: "country", tag: null }, "country"];

const randomInList: Kind = (value, here, words) => {
  if (!(value instanceof Block)) return null;
  const [scope, name] = oneOf(words.memory.list(value.text("array") ?? "", here.scope, here.prev));
  const inner: Here = { ...inside(here), scope, prev: here.scope, outer: here };
  const [lines] = words.perhaps([() => words.effects(value, inner, LOOP_WORDS)]);
  if (lines.length === 0) return [];
  const limit = value.block("limit");
  const asked = limit && !here.hidden ? words.conditions(limit, { ...inside(inner), not: false, any: false }) : [];
  return [{ depth: here.depth, text: `A random ${name} in a list${asked.length > 0 ? " where" : ""}:` }, ...asked, ...lines];
};

// ---- Chance.

const RANDOM_WORDS: ReadonlySet<string> = new Set(["chance", "seed", "log", "modifier"]);

/** The game's sentence ends in a space, for what comes after it. */
const chanceTitle = (share: number, words: Words): string =>
  `${(words.tip.line("RANDOM_EFFECT", { CHANCE: share })?.text ?? `${formatNumber(share, "%0H")} chance of`).replace(/\s+(?=(§!)?$)/, "")}:`;

const random: Kind = (value, here, words) => {
  if (!(value instanceof Block)) return [];
  const chance = numberOf(value.get("chance"), words, here);
  const [lines] = words.perhaps([() => words.effects(value, inside(here), RANDOM_WORDS)]);
  return under(chance === undefined ? "Perhaps:" : chanceTitle(chance / 100, words), lines, here);
};

/** How much an option of a random list counts; `modifier = { factor = 2 … }`
 * changes that. Undefined when it hangs on something we can't know. */
function weightOf(written: string, option: Block, here: Here, words: Words): number | undefined {
  let weight = numberOf(written, words, here);
  for (const modifier of option.blocks("modifier")) {
    const asks = new Block();
    for (const [key, part] of modifier.entries()) if (!/^(factor|add)$/i.test(key ?? "")) asks.push(key, part);
    const applies = asks.size === 0 ? true : words.holds(asks, here);
    if (applies === false) continue;
    const [factor, add] = ["factor", "add"].map((key) => (modifier.get(key) === undefined ? null : numberOf(modifier.get(key), words, here)));
    if (applies === null || factor === undefined || add === undefined || weight === undefined) return undefined;
    weight = weight * (factor ?? 1) + (add ?? 0);
  }
  return weight === undefined ? undefined : Math.max(0, weight);
}

const randomList: Kind = (value, here, words) => {
  if (!(value instanceof Block)) return null;
  const options = [...value.entries()].filter((entry): entry is [string, Block] => entry[0] !== null && entry[1] instanceof Block);
  const weights = options.map(([written, option]) => weightOf(written, option, here, words));
  const total = weights.reduce<number>((sum, weight) => sum + (weight ?? NaN), 0);
  const shown = options.filter((_option, index) => weights[index] !== 0);
  const deeper = inside(inside(here));
  const outcomes = words.perhaps(shown.map(([, option]) => () => words.effects(option, deeper, RANDOM_WORDS)));
  if (outcomes.every((lines) => lines.length === 0)) return [];
  const nothing: TipLine[] = [{ depth: deeper.depth, text: words.tip.line("NO_EFFECT")?.text ?? "Nothing happens" }];
  const title = words.tip.line("RANDOM_LIST_EFFECT", { SIZE: shown.length })?.text ?? `One of ${shown.length} options will happen.`;
  const chances = weights.filter((weight) => weight !== 0);
  return [
    { depth: here.depth, text: title },
    ...outcomes.flatMap((lines, index) => [
      // Without every weight nobody can say how likely one of them is.
      { depth: here.depth + 1, text: total > 0 ? chanceTitle(chances[index]! / total, words) : `Option ${index + 1}:` },
      ...(lines.length > 0 ? lines : nothing),
    ]),
  ];
};

// ---- Effects put together from pieces of text.

/** The word that `[?variable]` or `[THIS.GetTag]` leaves in a script. */
function wordFor(command: string, here: Here, words: Words): string | undefined {
  const [path, format = ""] = command.split("|");
  const idOf = (known: Known | undefined): string | undefined => {
    if (typeof known === "object") return known.kind === "country" ? (known.tag ?? undefined) : known.kind === "state" ? known.id?.toString() : undefined;
    if (typeof known !== "number") return known;
    const digits = /\d/.exec(format)?.[0];
    return digits === undefined ? String(known) : known.toFixed(Number(digits));
  };
  const variable = /^\?(.+?)(?:\.(GetTag|GetTokenKey|GetID|GetTokenLocalizedKey))?$/i.exec(path);
  if (variable) return idOf(words.memory.read(variable[1], here.scope, here.prev));
  const scope = /^(?:(.+)\.)?(?:GetTag|GetID)$/i.exec(path);
  if (scope) return idOf(scope[1] ? words.scopeOf(scope[1], here) : here.scope);
  const said = words.tip.fill(`[${command}]`, {}, here.scope, here.prev);
  return said.sure ? withoutIcons(said.text).replace(/§./g, "") : undefined;
}

/** `meta_effect = { text = { add_ideas = x_[LEVEL] } LEVEL = "[?level]" }` */
const metaEffect: Kind = (value, here, words) => {
  const text = value instanceof Block ? value.block("text") : undefined;
  if (!text) return null;
  let known = true;
  const fillings = new Map<string, string>();
  const { guess } = words.memory.guessing(() => {
    for (const [name, part] of (value as Block).entries()) {
      if (name === null || part instanceof Block) continue;
      fillings.set(name, (asText(part) ?? "").replace(/\[([^[\]]+)\]/g, (_whole, command: string) => {
        const word = wordFor(command, here, words);
        known &&= word !== undefined;
        return word ?? "";
      }));
    }
  });
  if (!known) return null;
  const put = (word: string) => word.replace(/\[([^[\]]+)\]/g, (whole, name: string) => fillings.get(name) ?? whole);
  const copy = (block: Block): Block => {
    const filled = new Block();
    for (const [key, part] of block.entries()) {
      const filling = part instanceof Block ? copy(part) : typeof part === "string" ? put(part) : part;
      filled.push(key === null ? null : put(key), filling);
    }
    return filled;
  };
  const filled = copy(text);
  return guess ? words.perhaps([() => words.effects(filled, here)])[0] : words.effects(filled, here);
};

// ---- Sentences of the mod itself.

const ownSentence: Kind = (value, here, words) => {
  if (asText(value) === "") return [];
  return spoken(words.tip.bound(value, here.scope, here.prev), here);
};

/** The effects happen, but only the mod's own sentence shows. */
const overridden: Kind = (value, here, words) => {
  if (!(value instanceof Block)) return null;
  const lines = value.get("tooltip") === undefined ? [] : ownSentence(value.get("tooltip")!, here, words, "tooltip");
  words.effects(value, { ...here, hidden: true }, new Set(["tooltip"]));
  return lines;
};

const hidden: Kind = (value, here, words) => {
  if (value instanceof Block) words.effects(value, { ...here, hidden: true });
  return [];
};

const saveTarget: Kind = (value, here, words) => {
  words.memory.remember(asText(value) ?? "", here.scope);
  return [];
};

/** Nobody sees a flag, but conditions further down can ask for it. */
const markState: Kind = (value, _here, words) => {
  words.memory.marked.add(asText(part(value, ["flag"])) ?? "");
  return [];
};

// ---- Events, decisions and focuses.

/** "in 5 days", or nothing for right away. */
function delay(block: Block, here: Here, words: Words): string {
  const amount = (key: string) => numberOf(block.get(key), words, here) ?? 0;
  const hours = amount("hours") + (amount("days") + amount("months") * 30) * 24;
  // `random_hours = 18` adds 0 to 17 hours.
  const chance = amount("random_hours") + amount("random") + amount("random_days") * 24;
  const most = hours + Math.max(0, chance - 1);
  if (most < 24) return "";
  const days = (count: number) => Math.max(1, Math.round(count / 24));
  const [from, to] = [days(hours), days(most)];
  return ` in ${paint(from === to ? String(to) : `${from} to ${to}`, "H")} ${to === 1 ? "day" : "days"}`;
}

/** An event speaks of its sender as FROM and of who gets it as ROOT. */
export function asReceiver<T>(here: Here, words: Words, read: () => T): T {
  const before = [words.memory.from, words.tip.receiver];
  [words.memory.from, words.tip.receiver] = [words.tip.rootScope, here.scope.kind === "country" ? here.scope : null];
  const found = read();
  [words.memory.from, words.tip.receiver] = before;
  return found;
}

/** `FROM = { … }` is about the country that sends the event. */
function fromSender(trigger: Block, sender: string): Block {
  const word = (text: string | null) => (text !== null && /^from$/i.test(text) ? sender : text);
  const block = new Block();
  for (const [key, value] of trigger.entries()) {
    block.push(word(key), value instanceof Block ? fromSender(value, sender) : typeof value === "string" ? word(value)! : value);
  }
  return block;
}

/** The first title whose conditions are met. Where that hangs on what happens
 * during the game, only a title they have in common is sure. */
function titleOf(event: EventInfo, here: Here, words: Words): Filled {
  const open: string[] = [];
  for (const { text, trigger } of event.titles) {
    const applies = trigger ? words.holds(fromSender(trigger, words.tip.root.tag), here) : true;
    if (applies !== false) open.push(text);
    if (applies) break;
  }
  // Some mods write the title itself where its key belongs.
  const lines = (open.length > 0 ? open : event.titles.map(({ text }) => text)).map((text) =>
    words.tip.line(text, {}, here.scope, here.prev) ?? { text: /\s/.test(text) ? text : "", sure: true });
  const [first = { text: "", sure: true }] = lines;
  return { text: first.text, sure: first.sure && lines.every(({ text }) => text === first.text) };
}

const event: Kind = (value, here, words) => {
  const id = asText(part(value, ["id"])) ?? "";
  const options = value instanceof Block ? value : new Block();
  if (options.get("tooltip") !== undefined) return ownSentence(options.get("tooltip")!, here, words, "tooltip");
  const known = words.look.events.get(id);
  // One the mod points to but doesn't have never comes.
  if (known?.hidden || (!known && id !== "" && words.look.events.size > 0)) return [];
  if (!known) return null;
  const title = asReceiver(here, words, () => titleOf(known, here, words));
  const lines = title.text === "" ? words.plain("Gets an event.", here) : words.say("EFFECT_COUNTRY_EVENT", { EVENT: title.text }, here);
  const wait = delay(options, here, words);
  const last = lines?.at(-1);
  if (last && wait) last.text = last.text.replace(/\.?$/, `${wait}.`);
  if (last && !title.sure) last.unsure = true;
  return lines;
};

/** Shows what an option of an event does, whichever event that is in. */
const eventOption: Kind = (value, here, words) => {
  const option = words.look.eventOptions.get(asText(value) ?? "");
  // A mod's own pack doesn't have what only the base game's script points to.
  if (!option) return [{ depth: here.depth, text: "What a choice in an event does.", unsure: true }];
  return asReceiver(here, words, () => words.effects(option, here, OPTION_WORDS));
};
export const OPTION_WORDS: ReadonlySet<string> = new Set(["name", "ai_chance", "trigger", "original_recipient_only", "exclusive", "fire_for_sender"]);

/** Everyone a list of `is_character = x` allows, by name. */
const characterList: Kind = (value, here, words) => {
  const limit = value instanceof Block ? value.block("limit") : undefined;
  const people = limit?.block("OR") ?? limit?.block("or") ?? limit;
  if (!people || people.size === 0 || people.keys.some((key) => key?.toLowerCase() !== "is_character")) return null;
  return people.values.map((person) => ({ depth: here.depth, text: paint(words.tip.scopeName(words.scopeOf(asText(person) ?? "", here)) ?? "", "Y") }));
};

/** A decision's name can speak of its target as FROM. */
function decisionName(id: string, target: Value | undefined, here: Here, words: Words): string {
  const name = words.look.decisions.get(id)?.text("name") ?? id;
  const [root, before] = [here.scope, words.memory.from];
  words.memory.from = target === undefined ? before : words.scopeOf(asText(target) ?? "", here);
  const line = words.tip.line(name, {}, root, here.prev) ?? words.tip.line(id, {}, root, here.prev);
  words.memory.from = before;
  return line?.text || words.tip.nameFor(id);
}

const decision = (key: string, ...fields: string[]): Kind => (value, here, words) => {
  const id = asText(part(value, ["decision", "mission", ...fields]));
  const target = value instanceof Block ? value.get("target") : undefined;
  if (!id) return null;
  const name = decisionName(id, target, here, words);
  const days = value instanceof Block ? numberOf(value.get("days"), words, here) : undefined;
  return words.say(key, { NAME: name, EFFECT: "", DAYS: days, MISSION: name, DECISION: name }, here);
};

/** With `show_effect_tooltip = yes` what the decision does is listed too. */
const unlockDecision: Kind = (value, here, words) => {
  const lines = decision("EFFECT_UNLOCK_DECISION")(value, here, words, "");
  if (!lines || !(value instanceof Block)) return lines;
  const chosen = words.look.decisions.get(value.text("decision") ?? "");
  if (!chosen) return lines;
  const deeper = inside(here);
  const add = (title: string, block: Block | undefined) => {
    const [found] = words.perhaps([() => (block ? words.effects(block, inside(deeper)) : NOTHING)]);
    lines.push(...under(words.tip.line(title)?.text ?? "", found, deeper));
  };
  if (value.text("show_effect_tooltip") === "yes") {
    add("EFFECT_UNLOCK_DECISION_SELECT_HEADER", chosen.block("complete_effect"));
    add("EFFECT_UNLOCK_DECISION_REMOVE_HEADER", chosen.block("remove_effect"));
  }
  if (value.text("show_modifiers") === "yes" && chosen.block("modifier")) lines.push(...words.tip.modifiersIn(chosen.block("modifier")!, deeper.depth));
  return lines;
};

const focusName = (id: string, here: Here, words: Words): string => nameOf(id, here, words) ?? id;

/** `focus = X` and `focus = { X Y }` both occur. */
const focusesIn = (value: Value | undefined): string[] =>
  (value instanceof Block ? value.items() : [value]).map((item) => asText(item) ?? "").filter(Boolean);

const focusEffect = (key: string): Kind => (value, here, words) => {
  const names = focusesIn(part(value, ["focus", "id"])).map((id) => focusName(id, here, words));
  const who = words.tip.scopeName(here.scope) ?? "That country";
  return names.length > 0 ? words.say(key, { WHO: who, LIST: names.join(", ") }, here) : null;
};

const shortenFocus: Kind = (value, here, words) => {
  if (!(value instanceof Block)) return null;
  const cost = numberOf(value.get("cost"), words, here);
  const names = value.all("focus").flatMap(focusesIn).map((id) => focusName(id, here, words));
  if (cost === undefined || names.length === 0) return null;
  // A focus costs weeks, but it gets cheaper by days.
  const [ending, days] = [cost < 0 ? "_NEGATIVE" : "", Math.abs(cost)];
  if (names.length === 1) return words.say(`REDUCE_FOCUS_DAYS_EFFECT${ending}`, { FOCUS: names[0], DAYS: days }, here);
  const title = words.say(`REDUCE_FOCUS_DAYS_MULTIPLE_HEADER${ending}`, { DAYS: days }, here);
  return title && [...title, ...names.map((name) => ({ depth: here.depth + 1, text: paint(name, "Y") }))];
};

export const SCRIPT_EFFECTS: Record<string, Kind> = {
  ...variableKinds,
  ...listKinds,
  hidden_effect: hidden,
  save_event_target_as: saveTarget,
  save_global_event_target_as: saveTarget,
  set_state_flag: markState,
  effect_tooltip: (value, here, words) => (value instanceof Block ? words.effects(value, here) : null),
  custom_effect_tooltip: ownSentence,
  custom_override_tooltip: overridden,
  meta_effect: metaEffect,
  event_option_tooltip: eventOption,
  character_list_tooltip: characterList,
  random,
  random_list: randomList,
  for_loop_effect: countingLoop,
  for_each_loop: listLoop,
  for_each_scope_loop: scopeLoop,
  random_scope_in_array: randomInList,
  while_loop_effect: (value, here, words) => (value instanceof Block ? under("Several times:", anyRound(value, here, words), here) : null),

  country_event: event,
  news_event: event,
  state_event: event,
  unit_leader_event: event,
  operative_leader_event: event,

  unlock_decision_tooltip: unlockDecision,
  unlock_decision_category_tooltip: sentence("EFFECT_UNLOCK_DECISION_CATEGORY", { NAME: named("category", "decision") }),
  activate_decision: decision("EFFECT_ACTIVATE_DECISION"),
  remove_decision: decision("EFFECT_REMOVE_DECISION"),
  activate_mission: decision("EFFECT_ACTIVATES_MISSION"),
  activate_mission_tooltip: decision("EFFECT_ACTIVATES_MISSION"),
  remove_mission: decision("EFFECT_REMOVE_MISSION"),
  activate_targeted_decision: decision("EFFECT_ACTIVATE_TARGETED_DECISION"),
  remove_targeted_decision: decision("EFFECT_REMOVE_TARGETED_DECISION"),
  add_days_mission_timeout: decision("ADD_DAYS_TO_MISSION"),
  add_days_remove: decision("ADD_DAYS_TO_DECISION"),
  remove_decision_on_cooldown: each((id, here, words) => words.plain(`Decision ${paint(decisionName(id, undefined, here, words), "H")} can be taken again.`, here)),

  complete_national_focus: focusEffect("UNLOCK_COMPLETE_EFFECT"),
  unlock_national_focus: focusEffect("UNLOCK_FOCUS_EFFECT"),
  uncomplete_national_focus: focusEffect("UNCOMPLETE_FOCUS_EFFECT"),
  reduce_focus_completion_cost: shortenFocus,
  load_focus_tree: sentence("EFFECT_LOAD_FOCUS_TREE", { TREE_NAME: named("tree") }),
};
