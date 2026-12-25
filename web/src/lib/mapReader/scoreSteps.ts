// What the focuses of a tree do with variables, made as short as it can be.
// Some mods work out their whole economy anew in every other focus, from
// numbers only a running game has. What is certain is worked out here, what
// nobody can know is left out, and so is what nothing in the end hangs on.
import type { Ask, Gain } from "./gains.ts";
import { holds, isName, workOut, type Amount } from "./sums.ts";

type Focuses = ReadonlyMap<string, readonly Gain[]>;

export function* variablesIn(steps: readonly Gain[]): IterableIterator<string> {
  for (const step of steps) {
    if ("name" in step) yield step.name;
    else if (step.do === "choose") for (const [, inner] of step.options) yield* variablesIn(inner);
  }
}

function* variablesAsked(ask: Ask): IterableIterator<string> {
  if (ask === null || typeof ask === "boolean") return;
  if ("value" in ask) yield* [ask.value, ask.than].filter(isName);
  else if ("not" in ask) yield* variablesAsked(ask.not);
  else if ("all" in ask) for (const one of ask.all) yield* variablesAsked(one);
  else if ("any" in ask) for (const one of ask.any) yield* variablesAsked(one);
}

export const opposite = (ask: Ask): Ask => (ask === null ? null : typeof ask === "boolean" ? !ask : { not: ask });

/** Those nobody can answer are one and the same. */
export function together(asks: readonly Ask[], how: "all" | "any"): Ask {
  const known = asks.filter((ask) => ask !== null);
  const kept = known.length < asks.length ? [...known, null] : known;
  if (kept.length === 1) return kept[0];
  return how === "all" ? { all: kept } : { any: kept };
}

export const isOpen = (ask: Ask): boolean => {
  if (ask === null || typeof ask === "boolean") return ask === null;
  if ("all" in ask) return ask.all.some(isOpen);
  if ("any" in ask) return ask.any.some(isOpen);
  return "not" in ask && isOpen(ask.not);
};

/** One focus after the other, with what is in the variables on the way as far
 * as that is certain. */
class Folding {
  /** Variables of which nobody can ever say what is in them. */
  private readonly unknown: ReadonlySet<string>;

  constructor(unknown: ReadonlySet<string>) {
    this.unknown = unknown;
  }

  focus(steps: readonly Gain[]): Gain[] {
    const held = new Map<string, Amount>();
    // Scratch numbers are gone when the script is.
    return [...this.fold(steps, held), ...told(held).filter((set) => !("name" in set && set.name.startsWith("~")))];
  }

  private fold(steps: readonly Gain[], held: Map<string, Amount>): Gain[] {
    return steps.flatMap((step): Gain[] => {
      if (step.do === "choose") return this.choose(step, held);
      // The other focus has to find everything in its place.
      if (step.do === "finish") {
        const before = told(held);
        held.clear();
        return [...before, step];
      }
      if (!("name" in step)) return [step];
      const { name } = step;
      if (this.unknown.has(name)) return [];
      const by = this.read(step.do === "set" ? step.value : step.by, held);
      if (step.do === "set") {
        if (isName(by)) {
          held.delete(name);
          return [{ ...step, value: by }];
        }
        held.set(name, by);
        return [];
      }
      if (by === null) {
        held.set(name, null);
        return [];
      }
      const old = held.get(name);
      if (old === undefined) return [{ ...step, by }];
      if (old === null) return [];
      if (isName(by)) {
        held.delete(name);
        return [{ do: "set", name, value: old }, { ...step, by }];
      }
      held.set(name, workOut(step.do === "change" ? "plus" : step.how, old, by));
      return [];
    });
  }

  private choose(step: Gain & { do: "choose" }, held: Map<string, Amount>): Gain[] {
    const options: { ask: Ask; steps: Gain[]; held: Map<string, Amount> }[] = [];
    for (const [at, [asked, inner]] of step.options.entries()) {
      const ask = this.answer(asked, held);
      if (ask === false) continue;
      // From here on nobody can say which it is, nor what it does to a variable.
      if (ask === null) {
        const inside = new Map(held);
        for (const [, one] of step.options.slice(at)) for (const name of variablesIn(one)) if (!this.unknown.has(name)) inside.set(name, null);
        if (options.length === 0) {
          for (const [name, value] of inside) held.set(name, value);
          return step.lines ? [{ do: "say", group: "words", lines: step.lines, maybe: true }] : [];
        }
        options.push({ ask, steps: [], held: inside });
        break;
      }
      if (ask === true && options.length === 0) return this.fold(inner, held);
      const inside = new Map(held);
      options.push({ ask, steps: this.fold(inner, inside), held: inside });
      if (ask === true) break;
    }
    if (options.length === 0) return [];
    // Where they part, each has to say itself what is in it.
    const complete = options.at(-1)!.ask === true;
    const ends = [...(complete ? [] : [held]), ...options.map((option) => option.held)];
    const parted = new Set([...held.keys(), ...options.flatMap((option) => [...option.held.keys()])].filter((name) => ends.some((end) => !end.has(name) || end.get(name) !== ends[0].get(name))));
    const before = told(held, parted);
    const chosen = options.map(({ ask, steps, held: inside }): [Ask, Gain[]] => [ask, [...steps, ...told(inside, parted).filter((set) => !("name" in set) || !held.has(set.name) || held.get(set.name) !== inside.get(set.name))]]);
    for (const [name, value] of ends[0]) if (!parted.has(name)) held.set(name, value);
    for (const name of parted) held.delete(name);
    return [...before, ...(step.lines || chosen.some(([, inner]) => inner.length > 0) ? [{ ...step, options: chosen }] : [])];
  }

  private read(amount: Amount, held: ReadonlyMap<string, Amount>): Amount {
    if (!isName(amount)) return amount;
    if (this.unknown.has(amount)) return null;
    return held.has(amount) ? held.get(amount)! : amount;
  }

  private answer(ask: Ask, held: ReadonlyMap<string, Amount>): Ask {
    if (ask === null || typeof ask === "boolean") return ask;
    if ("value" in ask) {
      const [value, than] = [this.read(ask.value, held), this.read(ask.than, held)];
      if (value === null || than === null) return null;
      return isName(value) || isName(than) ? { value, is: ask.is, than } : holds(value, ask.is, than);
    }
    if ("not" in ask) return opposite(this.answer(ask.not, held));
    if (!("all" in ask) && !("any" in ask)) return ask;
    const [how, asks] = "all" in ask ? (["all", ask.all] as const) : (["any", ask.any] as const);
    const settles = how === "any";
    const left = asks.map((one) => this.answer(one, held)).filter((one) => one !== !settles);
    return left.includes(settles) ? settles : left.length === 0 ? !settles : together(left, how);
  }
}

/** The steps that put what is certain where it belongs. */
const told = (held: ReadonlyMap<string, Amount>, only?: ReadonlySet<string>): Gain[] =>
  [...held].filter(([name]) => !only || only.has(name)).map(([name, value]) => ({ do: "set", name, value }));

export interface Shortened {
  focuses: Map<string, Gain[]>;
  /** Variables that something in the end hangs on. */
  needed: Set<string>;
  /** Of those it matters where they begin. */
  exact: Set<string>;
}

/** `gives`: variables that are the number of a modifier. `recalculated`: those
 * the mod sets anew all the time, whatever a focus does. */
export function shortened(all: Focuses, gives: ReadonlySet<string>, recalculated: ReadonlySet<string>): Shortened {
  const folding = new Folding(recalculated);
  const folded = new Map([...all].map(([id, steps]) => [id, folding.focus(steps)]));
  return keepNeeded(folded, new Set([...gives].filter((name) => !recalculated.has(name))));
}

/** Only the steps with variables that something in the end hangs on. */
function keepNeeded(all: Focuses, gives: ReadonlySet<string>): Shortened {
  const needed = new Set(gives);
  const exact = new Set<string>();
  const note = (name: string) => {
    needed.add(name);
    exact.add(name);
  };
  const keep = (steps: readonly Gain[]): Gain[] => steps.flatMap((step): Gain[] => {
    if ("name" in step) {
      if (!needed.has(step.name)) return [];
      const by = step.do === "set" ? step.value : step.by;
      if (isName(by)) note(by);
      if (step.do === "work") exact.add(step.name);
      return [step];
    }
    if (step.do !== "choose") return [step];
    const options = step.options.map(([ask, inner]): [Ask, Gain[]] => [ask, keep(inner)]);
    if (!step.lines && options.every(([, inner]) => inner.length === 0)) return [];
    for (const [ask] of options) for (const name of variablesAsked(ask)) note(name);
    return [{ ...step, options }];
  });
  // What one of them is made from can be made from others in turn.
  for (;;) {
    const before = needed.size + exact.size;
    const focuses = new Map([...all].map(([id, steps]) => [id, keep(steps)] as const).filter(([, steps]) => steps.length > 0));
    if (needed.size + exact.size === before) return { focuses, needed, exact };
  }
}
