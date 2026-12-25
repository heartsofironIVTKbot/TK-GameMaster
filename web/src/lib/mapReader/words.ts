// Puts script into words: goes through a list of effects or conditions the
// way the game's own tooltip does, and asks effectKinds.ts and
// conditionKinds.ts for the sentence of each single line.
import { asText, Block, type Value } from "./block.ts";
import { elsesOf, holds, holdsInState, type Answer } from "./conditions.ts";
import { settled, wordsForCondition } from "./conditionKinds.ts";
import { conditionScope } from "./conditionScopes.ts";
import { plainName } from "./definitions.ts";
import { EFFECT_KINDS, effectScope, SILENT_EFFECTS } from "./effectKinds.ts";
import { FocusMemory, verdict } from "./focusMemory.ts";
import type { GainNotes } from "./gains.ts";
import { LineIcons } from "./lineIcons.ts";
import type { Lookups } from "./lookups.ts";
import { toLines, type Fillings, type Scope, type TipLine, type Tooltip } from "./tooltip.ts";

/** Where in the script we are. */
export interface Here {
  scope: Scope;
  /** The scope around it: the game's PREV. */
  prev: Scope;
  depth: number;
  /** Inside a NOT: what must not be the case. */
  not?: boolean;
  /** Among conditions of which one is enough. Otherwise all of them count. */
  any?: boolean;
  /** Where we were before the last step into another scope. */
  outer?: Here;
  /** Scripted effects and triggers opened on the way. */
  opened?: readonly Block[];
  /** Nobody sees these lines; read only for the variables they set. */
  hidden?: boolean;
  /** Who is meant is left out: "A random state:" and not where. */
  brief?: boolean;
  /** The outermost conditions say whether they are met. */
  marks?: boolean;
}

/** One part of an `if` chain; the `else` has no limit. */
export interface Choice {
  limit: Block | undefined;
  block: Block;
}

/** The lines for one instruction. An empty list: the game shows nothing for
 * it. Null: we have no words for it, and the page will say so. */
export type Kind = (value: Value, here: Here, words: Words, key: string) => TipLine[] | null;

/** A step into another country, state or group of them. `title` is the line
 * above what happens there; null when it goes without one. */
export interface Step {
  scope: Scope;
  title: string | null;
  /** Keys of the block that steer the step and are not instructions. */
  skip?: ReadonlySet<string>;
  /** Conditions for being picked, shown below the title. */
  limit?: Block;
  /** Whether what is inside stays under the NOT around it; undefined: yes. */
  not?: boolean;
}

/** Script about the mod's own sums and lists: its name says nothing to a player. */
const SUMS = /variable|array|collection|^meta_|^check_expr/i;
const MAX_DEPTH = 14;
const MAX_OPENED = 8;
/** Hidden instructions followed in one focus. A handful have scripts that open
 * each other for millions of them. */
const MAX_HIDDEN = 12_000;
/** What a tag alias may be instead of a description of the country. */
const HOLDS_A_COUNTRY = ["variable", "global_event_target", "event_target"];

export class Words {
  readonly tip: Tooltip;
  readonly look: Lookups;
  readonly icons: LineIcons;
  /** Every kind there were no words for → how often. For tests and tools. */
  readonly missing = new Map<string, number>();
  /** What the script of the present focus has worked out so far. */
  readonly memory: FocusMemory;
  /** Takes down what is gained, next to what is said. Only while a tree is
   * read for adding up. */
  notes: GainNotes | null = null;
  /** Hidden instructions followed so far in the present focus. */
  private followed = 0;

  constructor(tip: Tooltip, look: Lookups, icons = new LineIcons(tip.world.defs, look)) {
    this.tip = tip;
    this.look = look;
    this.icons = icons;
    this.memory = new FocusMemory(this);
    tip.knows = this.memory;
    tip.world = { ...tip.world, whoIs: (tag) => this.whoIs(tag) };
  }

  /** For conditions about a tag that is another word for some country. */
  private whoIs(tag: string): string | null | undefined {
    const block = this.look.tagAliases.get(tag);
    const found = block && this.memory.alias(tag);
    if (!found || found.kind !== "country") return undefined;
    // Who a variable will hold can't be known; a description that fits nobody is just not met yet.
    return found.tag ?? (HOLDS_A_COUNTRY.some((key) => block.get(key) !== undefined) ? null : undefined);
  }

  get start(): Here {
    return { scope: this.tip.rootScope, prev: this.tip.rootScope, depth: 0 };
  }

  /** Another focus: nothing of the last one counts any more. */
  private begin(): Here {
    this.memory.clear();
    this.followed = 0;
    return this.start;
  }

  /** One of the game's or the mod's sentences as tooltip lines; null when
   * there is no such sentence. */
  say(key: string, fillings: Fillings, here: Here): TipLine[] | null {
    const line = this.tip.line(key, fillings, here.scope, here.prev);
    return line ? toLines(line, here.depth) : null;
  }

  /** What `GER`, `64`, `ROOT` or `PREV.PREV` stands for here. */
  scopeOf(word: string, here: Here): Scope {
    let at = here;
    let rest = word;
    while (/^prev\.prev\b/i.test(rest) && at.outer) {
      at = at.outer;
      rest = rest.slice("prev.".length);
    }
    return this.tip.scopeOf(rest, at.scope, at.prev);
  }

  /** Our own wording, for the few things the game has no sentence for. */
  plain(text: string, here: Here): TipLine[] {
    return [{ depth: here.depth, text }];
  }

  /** True, false, or null when it can't be known. */
  holds(limit: Block, here: Here): Answer {
    limit = this.memory.settle(limit, here.scope, here.prev);
    const settled = verdict(limit);
    if (settled !== null || this.memory.isUnclear(limit)) return settled;
    const { world, root } = this.tip;
    const idOf = (scope: Scope) => (scope.kind === "country" ? scope.tag : scope.kind === "state" ? scope.id : null);
    const around = { root: root.tag, prev: idOf(here.prev) };
    if (here.scope.kind === "state" && here.scope.id !== null) return holdsInState(limit, here.scope.id, world, around);
    const country = this.tip.countryAt(here.scope);
    return country ? holds(limit, this.memory.withChanges(country), world, 0, around) : null;
  }

  private unknown(key: string, here: Here): TipLine {
    if (!here.hidden) this.missing.set(key, (this.missing.get(key) ?? 0) + 1);
    return { depth: here.depth, text: SUMS.test(key) ? "Something the mod works out during the game" : plainName(key), unsure: true };
  }

  effects(block: Block, here: Here = this.begin(), skip?: ReadonlySet<string>): TipLine[] {
    const lines: TipLine[] = [];
    if (here.depth > MAX_DEPTH) return lines;
    if (here.hidden && this.followed > MAX_HIDDEN) {
      this.memory.lose(block);
      return lines;
    }
    let chain: Choice[] = [];
    const finish = () => {
      if (chain.length > 0) lines.push(...this.choose(chain, here));
      chain = [];
    };
    for (const [key, value] of chained(block)) {
      const kind = key.toLowerCase();
      if (skip?.has(kind)) continue;
      const goesOn = kind === "else_if" || kind === "else";
      if (!goesOn) finish();
      if (!goesOn && kind !== "if") lines.push(...this.effect(key, value, here));
      else if (value instanceof Block && (kind === "if" || chain.length > 0)) {
        chain.push({ limit: kind === "else" ? undefined : (value.block("limit") ?? value.block("LIMIT")), block: value });
      }
    }
    finish();
    return lines;
  }

  /** What each of these says, which may or may not happen. */
  perhaps(parts: readonly (() => TipLine[])[]): TipLine[][] {
    const read = () => this.memory.suppose(parts);
    return this.notes ? this.notes.unsure(read) : read();
  }

  /** Of `if`, `else_if` and `else` one happens. Where the reader can't tell
   * which, the conditions themselves are put into words. */
  private choose(chain: readonly Choice[], here: Here): TipLine[] {
    if (this.notes?.on) return this.notes.choose(chain, here);
    const open: Choice[] = [];
    /** Whether one of the open ones happens for sure. */
    let complete = false;
    for (const choice of chain) {
      const applies = choice.limit ? this.holds(choice.limit, here) : true;
      if (applies === false) continue;
      if (applies && open.length === 0) return this.effects(choice.block, here, STEERING);
      open.push(choice);
      complete = applies === true;
      if (complete) break;
    }
    if (open.length === 0) return [];
    const read = (inner: Here) => open.map(({ block }) => () => this.effects(block, inner, STEERING));
    const deeper: Here = { ...here, depth: here.depth + 1 };
    return this.memory.suppose(read(deeper), (outcomes) => {
      if (here.hidden || outcomes.every((lines) => lines.length === 0)) return [];
      if (open.length > 1 && outcomes.every((lines) => lines.length > 0)) {
        // Often they only differ in who is picked: then it is said once.
        const [first, ...others] = this.memory.suppose(read({ ...(complete ? here : deeper), brief: true }));
        const same = JSON.stringify(first);
        if (others.every((lines) => JSON.stringify(lines) === same)) {
          return complete ? first : [{ depth: here.depth, text: "If possible:" }, ...first];
        }
      }
      return this.alternatives(open, outcomes, here);
    }, complete);
  }

  /** "If: … Then: … Otherwise: …" for choices that may each be the one. */
  alternatives(open: readonly Choice[], outcomes: readonly TipLine[][], here: Here): TipLine[] {
    const deeper: Here = { ...here, depth: here.depth + 1 };
    const said: TipLine[] = [];
    // Of a choice the player sees nothing of, only that it must not apply.
    let silent: Block[] = [];
    for (const [index, lines] of outcomes.entries()) {
      const { limit } = open[index];
      if (lines.length === 0) {
        if (limit) silent.push(limit);
        continue;
      }
      const asked = silent.flatMap((other) => this.conditions(other, { ...deeper, not: true }));
      if (limit) asked.push(...this.conditions(limit, deeper));
      silent = [];
      const title = said.length === 0 ? "If:" : asked.length === 0 ? "Otherwise:" : "Otherwise, if:";
      said.push({ depth: here.depth, text: title }, ...asked);
      if (asked.length > 0) said.push({ depth: here.depth, text: "Then:" });
      said.push(...lines);
    }
    return said;
  }

  private effect(key: string, value: Value, here: Here): TipLine[] {
    const kind = key.toLowerCase();
    if (here.hidden) this.followed++;
    if (SILENT_EFFECTS.has(kind)) {
      this.notes?.flag(kind, value, here);
      return [];
    }
    const words = EFFECT_KINDS[kind];
    if (words) {
      const read = () => words(value, here, this, key);
      const lines = this.notes ? this.notes.follow(kind, value, here, read) : read();
      if (!lines) return [this.unknown(key, here)];
      return here.hidden || lines.length === 0 ? lines : [LineIcons.put(lines[0], this.icons.effect(kind, value)), ...lines.slice(1)];
    }
    const scripted = this.look.scriptedEffects.get(key);
    if (scripted) {
      if (asText(value) === "no") return [];
      const lines = this.open(scripted, here, (inner) => this.effects(scripted, inner));
      if (!lines) this.memory.lose(scripted);
      return lines ?? [];
    }
    if (value instanceof Block) {
      const step = effectScope(key, value, here, this);
      if (step) {
        const read = () => this.into(step, value, here, (block, inner) => this.effects(block, inner, step.skip));
        return this.notes ? this.notes.into(step, kind, value, here, read) : read();
      }
    }
    return [this.unknown(key, here)];
  }

  /** Step into a scripted effect or trigger. Null for one that is open
   * already: some do the same for every subject of a subject, and once says
   * it all. */
  private open(script: Block, here: Here, read: (inner: Here) => TipLine[]): TipLine[] | null {
    const { opened = [] } = here;
    if (opened.length >= MAX_OPENED || opened.includes(script)) return null;
    return read({ ...here, opened: [...opened, script] });
  }

  private into(step: Step, block: Block, here: Here, read: (block: Block, inner: Here) => TipLine[]): TipLine[] {
    const titled = step.title !== null;
    const inner: Here = { ...here, scope: step.scope, prev: here.scope, outer: here, depth: here.depth + (titled ? 1 : 0) };
    if (titled) inner.any = false;
    if (step.not !== undefined) inner.not = step.not;
    const lines = read(block, inner);
    // Nothing to see inside: then the title isn't shown either.
    if (lines.length === 0) return [];
    if (!titled) return lines;
    const limits = step.limit && !here.brief && !here.hidden ? this.conditions(step.limit, { ...inner, depth: inner.depth + 1, not: false }) : [];
    const title = limits.length > 0 ? step.title!.replace(/:?$/, " where:") : step.title!;
    return [{ depth: here.depth, text: title }, ...limits, ...lines];
  }

  /** Conditions that must all be met. */
  conditions(block: Block, here: Here = this.begin(), skip?: ReadonlySet<string>): TipLine[] {
    return this.list(block, false, here, skip);
  }

  /** What a focus asks for, each condition with whether it is met. */
  asked(block: Block): TipLine[] {
    return this.conditions(block, { ...this.begin(), marks: true });
  }

  /** Whether all of that is met for sure, going by the same answers. */
  meets(block: Block): boolean {
    const here = this.begin();
    return this.memory.justAsking(() => this.holds(block, here)) === true;
  }

  /** Whether one condition of a list is met; undefined when nobody can know. */
  private isMet(key: string, value: Value, here: Here): boolean | undefined {
    const one = key === "if" && value instanceof Block ? value : new Block();
    if (one !== value) one.push(key, value);
    const answer = this.memory.justAsking(() => this.holds(one, here));
    return answer === null ? undefined : answer !== (here.not ?? false);
  }

  /** A list of conditions: all of them count, or one of them is enough.
   * Inside a NOT it is the other way around: not (A or B) is the same as not A
   * and not B. A title says which of the two it is where it changes. */
  list(block: Block, oneIsEnough: boolean, here: Here, skip?: ReadonlySet<string>): TipLine[] {
    if (here.depth > MAX_DEPTH) return [];
    const negated = here.not ?? false;
    const any = oneIsEnough !== negated;
    const all = conditionItems(block, skip);
    const open: typeof all = [];
    for (const item of all) {
      // What is the same in every game needs no line, unless it can't be met.
      const answer = settled(item[0], item[1], here, this);
      const met = answer === null ? null : answer !== negated;
      if (met === true && any) return [];
      if (met === null || met === any) open.push(item);
    }
    const items = open.length === 0 && any ? all : open;
    const titled = items.length > 1 && any !== (here.any ?? false);
    const inner = titled ? { ...here, any, depth: here.depth + 1 } : here;
    const found = withoutRepeats(items.map(([key, value]) => {
      const met = inner.marks && inner.depth === 0 ? this.isMet(key, value, inner) : undefined;
      const lines = this.condition(key, value, inner);
      // A condition of the mod's own that was opened has marks inside.
      if (met === undefined || lines.length === 0 || lines.some((line) => line.met !== undefined)) return { key, lines };
      return { key, lines: [{ ...lines[0], met }, ...lines.slice(1)] };
    }));
    if (!titled || found.length === 0) return found.flat();
    // Of a list where all count, a single visible one can stand alone.
    if (!any && found.length === 1) return found[0].map((line) => ({ ...line, depth: line.depth - 1 }));
    const title = this.tip.line(any ? "TRIGGER_OR_STARTS" : "TRIGGER_AND_STARTS")?.text;
    return [{ depth: here.depth, text: `${title ?? (any ? "One of" : "All of")}:` }, ...found.flat()];
  }

  condition(key: string, value: Value, here: Here): TipLine[] {
    if (value instanceof Block && key === "if") return this.ifChain(value, here);
    const words = wordsForCondition(key, value, here, this);
    if (words !== undefined) return words ?? [this.unknown(key, here)];
    const scripted = this.tip.world.defs.scriptedTriggers.get(key);
    if (scripted && !(value instanceof Block)) return this.scriptedTrigger(key, scripted, asText(value) === "no", here);
    if (value instanceof Block) {
      const step = conditionScope(key, value, here, this);
      if (step) return this.into(step, value, here, (block, inner) => this.conditions(block, inner, step.skip));
    }
    return [this.unknown(key, here)];
  }

  /** A mod's own condition: the sentence it has under its name, or else what
   * is inside. */
  private scriptedTrigger(key: string, trigger: Block, no: boolean, here: Here): TipLine[] {
    const inner: Here = { ...here, not: no !== (here.not ?? false) };
    const own = this.either(this.tip.bound(key, here.scope, here.prev), this.tip.bound(key, here.scope, here.prev, "_NOT"), inner);
    return own ?? this.open(trigger, inner, (deeper) => this.conditions(trigger, deeper)) ?? [];
  }

  /** A sentence or, inside a NOT, the one for the opposite. Where a mod has
   * no opposite the game's "Not:" goes in front. */
  either(yes: Line | undefined, no: Line | undefined, here: Here): TipLine[] | null {
    if (!here.not) return yes ? toLines(yes, here.depth, true) : null;
    if (no) return toLines(no, here.depth, true);
    if (!yes) return null;
    const lines = toLines(yes, here.depth + 1, true);
    if (lines.length === 1) return [{ ...lines[0], depth: here.depth, text: `Not: ${lines[0].text}` }];
    return lines.length === 0 ? [] : [{ depth: here.depth, text: "Not:" }, ...lines];
  }

  /** `if` among conditions: what it asks for counts only when its limit is
   * met. `chain` holds the `if` and every `else_if` and `else` after it. */
  private ifChain(chain: Block, here: Here): TipLine[] {
    const branches = this.openBranches(chain, here);
    if (here.not) return this.list(failures(branches), true, { ...here, not: false });
    const deeper: Here = { ...here, any: false, depth: here.depth + 1 };
    const parts: TipLine[] = [];
    for (const [index, { limit, asked }] of branches.entries()) {
      if (!limit && index === 0) return this.conditions(asked, here);
      const lines = this.conditions(asked, deeper);
      if (lines.length === 0) continue;
      const when = limit ? this.conditions(limit, deeper) : [];
      if (limit) parts.push({ depth: here.depth, text: "If:" }, ...(when.length > 0 ? when : [this.unknown("if", deeper)]));
      parts.push({ depth: here.depth, text: limit ? "Then:" : "Otherwise:" }, ...lines);
    }
    return parts;
  }

  /** The branches of a chain that may apply, up to the first that surely does. */
  private openBranches(chain: Block, here: Here): Branch[] {
    const open: Branch[] = [];
    for (const [key, value] of chain.entries()) {
      if (!(value instanceof Block)) continue;
      const limit = key === "else" ? undefined : (value.block("limit") ?? value.block("LIMIT"));
      const applies = limit ? (this.holds(limit, here) ?? this.tip.holdsForAbsent(limit, here.scope)) : true;
      if (applies === false) continue;
      const asked = new Block();
      for (const [name, part] of value.entries()) if (!STEERING.has(name?.toLowerCase() ?? "")) asked.push(name, part);
      open.push({ limit: applies || !limit ? null : limit, asked });
      if (applies) break;
    }
    return open;
  }
}

/** `limit` is null when the branch applies for sure once those before don't. */
interface Branch {
  limit: Block | null;
  asked: Block;
}

/** The ways an if chain is not met: one of its branches applies, those before
 * it don't, and what it asks for isn't there. */
function failures(branches: readonly Branch[]): Block {
  const ways = new Block();
  const one = (key: string, value: Block) => {
    const block = new Block();
    block.push(key, value);
    return block;
  };
  for (const [index, { limit, asked }] of branches.entries()) {
    const way = new Block();
    for (const { limit: earlier } of branches.slice(0, index)) if (earlier) way.push("not", one("and", earlier));
    if (limit) way.push("and", limit);
    way.push("not", one("and", asked));
    ways.push("and", way);
  }
  return ways;
}

/** What there is to see. Next to a condition mods often repeat it with a text
 * of its own that only counts days; without the days that says nothing new. */
function withoutRepeats(items: readonly { key: string; lines: TipLine[] }[]): TipLine[][] {
  const said = new Set<string>();
  return items.flatMap(({ key, lines }) => {
    const text = JSON.stringify(lines, ["depth", "text", "unsure"]);
    if (lines.length === 0 || (/^custom_\w+_tooltip$/i.test(key) && said.has(text))) return [];
    said.add(text);
    return [lines];
  });
}

type Line = { text: string; sure: boolean };

/** The conditions of a block, with every if / else_if / else chain as one. */
function conditionItems(block: Block, skip?: ReadonlySet<string>): [string, Value][] {
  const items: [string, Value][] = [];
  let chain: Block | null = null;
  for (const [key, value] of chained(block)) {
    const kind = key.toLowerCase();
    if (skip?.has(kind)) continue;
    if (kind === "if" && value instanceof Block) {
      chain = new Block();
      items.push(["if", chain]);
    } else if (kind !== "else" && kind !== "else_if") {
      chain = null;
      items.push([key, value]);
      continue;
    }
    chain?.push(kind, value);
  }
  return items;
}

/** The part of an `if` that says when, not what. */
const STEERING: ReadonlySet<string> = new Set(["limit"]);

/** Everything in a block, one after the other. An `else` may also sit inside
 * its own `if`; it then comes after it, where others write it. */
export function* chained(block: Block): IterableIterator<[string, Value]> {
  for (const [key, value] of block.entries()) {
    if (key === null) continue;
    const elses = value instanceof Block && /^(if|else_if)$/i.test(key) ? elsesOf(value) : null;
    if (!elses?.size || !(value instanceof Block)) {
      yield [key, value];
      continue;
    }
    const rest = new Block();
    for (const [index, name] of value.keys.entries()) if (!elses.has(index)) rest.push(name, value.values[index]);
    yield [key, rest];
    for (const index of elses) yield [value.keys[index]!, value.values[index]];
  }
}
