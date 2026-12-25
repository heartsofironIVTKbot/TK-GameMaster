// What the script of one focus has worked out so far. Many mods first set a
// variable and then use it as the number of an effect or show it in a sentence
// ("[?my_value|+%]"). Everything here belongs to one focus and is gone before
// the next; the country itself never changes.
import { asNumber, asText, Block, type Value } from "./block.ts";
import { holds, holdsInState, lastName, type Answer } from "./conditions.ts";
import { plainName } from "./definitions.ts";
import { versionsOf, type Lookups } from "./lookups.ts";
import type { SaveCountry } from "./saveData.ts";
import type { Words } from "./words.ts";
import { giftLines, ideaGifts, techLines, traitGifts, traitsOf } from "./ideaWords.ts";
import { formatNumber, paint, type Knowledge, type Scope, type TipLine, type Tooltip } from "./tooltip.ts";

/** What a variable can hold: a number, the id of something, or a place. */
export type Known = number | string | Scope;

interface Entry {
  name: string;
  /** Null: set, but to something the reader can't work out. A list for an array. */
  value: Known | readonly Known[] | null;
  /** So as things stand; earlier focuses can make it something else. */
  guess?: true;
}

/** Scratch numbers belong to nobody: the game's own scripts set `x`, add to
 * `ROOT.x` in a state and then go on with `x`. */
function scratchName(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot < 0 || PLACE.test(name) || /^global\.|@/i.test(name) ? name : name.slice(dot + 1);
}
const scratchKey = (name: string) => `~${scratchName(name).toLowerCase()}`;
const listKey = (name: string) => `[]${name.toLowerCase()}`;

/** Words that stand for a country or state wherever a variable may stand. */
const PLACE = /^(root|this|prev|from|owner|controller|overlord|capital|faction_leader|occupied)(\.(root|this|prev|from|owner|controller|overlord|capital|faction_leader|id))*$/i;
/** The same of a place given by its number or tag: `323.owner`, `GER.capital`. */
const PLACE_OF = /^(\d+|[A-Z][A-Z0-9]{2})(\.(owner|controller|overlord|capital|faction_leader|occupied))+$/;
const MAX_MATH_DEPTH = 6;
/** Instructions that leave something under a name. */
const SETS_SOMETHING = /variable|array|_loop|event_target|_scored_/i;
/** Longer lists than this aren't kept track of. */
const MAX_ITEMS = 300;

/** Variables the game works out itself (documentation/dynamic_variables_documentation.md).
 * Any other one that nobody has set counts as 0. */
const GAMES_OWN = /[@:^]|^(global\.|ai_|num_|has_|days_|total_|faction_|max_|modifier|army_|navy_|air_|enemies|allies|exiles|neighbors)/i;
const MORE_OF_THEM: ReadonlySet<string> = new Set(
  (
    "agency_upgrade_number any_war_score autonomy_ratio capital casualties casualties_k civilian_intel command_power command_power_daily " +
    "controlled_states convoy_threat convoys_destroyed core_compliance core_resistance core_states country_leader current_party_ideology_group " +
    "energy_ratio foreign_manpower fuel_k fuel_ratio high_command highest_party_ideology highest_party_popularity host land_doctrine_level " +
    "legitimacy longest_war_length manpower manpower_k mine_threat occupied_countries operatives original_tag overlord owned_states " +
    "owned_controlled_states party_popularity party_popularity_100 political_advisor political_power political_power_daily " +
    "political_power_growth potential_and_current_enemies researched_techs resource stability subjects surrender_progress theorist " +
    "war_support countries date difficulty ideology_groups majors states threat year funds size skill skill_level"
  ).split(" "),
);

/** Whether a step takes a share of something; "times -1" only turns it around. */
export const isShare = (step: string, by: unknown): boolean =>
  (step === "multiply" || step === "divide") && !(typeof by === "number" && Math.abs(by) === 1);

/** A sum in script form: `{ value = a add = b multiply = c }`. */
const MATH: Record<string, (total: number, by: number) => number> = {
  add: (total, by) => total + by,
  subtract: (total, by) => total - by,
  multiply: (total, by) => total * by,
  divide: (total, by) => (by === 0 ? 0 : total / by),
  mod: (total, by) => (by === 0 ? 0 : total % by),
  modulo: (total, by) => (by === 0 ? 0 : total % by),
  max: Math.max,
  min: Math.min,
  pow: (total, by) => total ** by,
};

export class FocusMemory implements Knowledge {
  /** The game's FROM, while a text is read that has one. */
  from: Scope | null = null;
  /** Flags this focus has put on states it picked, so as not to pick them twice. */
  readonly marked = new Set<string>();
  private readonly tip: Tooltip;
  private readonly look: Lookups;
  /** The script's scratch numbers under "~name", which are the same in every
   * scope; variables of a country or state under "ger.name"; lists under
   * "[]name". */
  private readonly entries = new Map<string, Entry>();
  /** Names of variables the reader lost track of → how many there are. */
  private readonly unknown = new Map<string, number>();
  private readonly targets = new Map<string, Scope>();
  /** Names of what script that wasn't followed to its end may have changed. */
  private readonly lost = new Set<string>();
  private readonly skipped = new Set<Block>();
  /** What was added to these two while a "perhaps" is read. */
  private added: { names: string[]; blocks: Block[] } | null = null;
  /** Scratch numbers that are only assumed to be 0. */
  private readonly assumed = new Set<string>();
  /** What stood there before each change, while a "perhaps" is read. */
  private journal: [key: string, before: Entry | undefined][] | null = null;
  /** What a country's modifiers of one kind come to; no focus changes that. */
  private readonly totals = new Map<string, number | undefined>();
  /** Each country as it is with everything this focus has changed. */
  private readonly changed = new Map<SaveCountry, SaveCountry>();
  /** Who the tags stand for that are no country of their own. */
  private readonly aliases = new Map<string, Scope>();

  private guesses = 0;

  private readonly words: Words;

  constructor(words: Words) {
    this.words = words;
    this.tip = words.tip;
    this.look = words.look;
  }

  /** Before the next focus. */
  clear(): void {
    this.from = null;
    this.marked.clear();
    this.entries.clear();
    this.unknown.clear();
    this.targets.clear();
    this.lost.clear();
    this.skipped.clear();
    this.assumed.clear();
    this.journal = null;
  }

  /** This script happens too, but nobody works out what it changes. */
  lose(block: Block): void {
    if (this.skipped.has(block)) return;
    this.skipped.add(block);
    this.added?.blocks.push(block);
    this.loseNames(namesSetIn(block, this.look.scriptedEffects));
  }

  private loseNames(names: Iterable<string>): void {
    for (const name of names) {
      if (this.lost.has(name)) continue;
      this.lost.add(name);
      this.added?.names.push(name);
    }
  }

  private isLost(name: string): boolean {
    return this.lost.size > 0 && this.lost.has(lastName(name));
  }

  private put(key: string, entry: Entry | undefined): void {
    const before = this.entries.get(key);
    this.journal?.push([key, before]);
    this.count(before, -1);
    this.count(entry, 1);
    if (entry) this.entries.set(key, entry);
    else this.entries.delete(key);
  }

  private count(entry: Entry | undefined, by: number): void {
    if (!entry || entry.value !== null) return;
    const name = entry.name.toLowerCase();
    const left = (this.unknown.get(name) ?? 0) + by;
    if (left > 0) this.unknown.set(name, left);
    else this.unknown.delete(name);
  }

  /** Undefined: never set. Null: set to something we can't work out. */
  private entry(key: string): Known | null | undefined {
    const entry = this.entries.get(key);
    if (entry?.guess) this.guesses += 1;
    return entry?.value as Known | null | undefined;
  }

  /** Whether what this reads hangs on what earlier focuses did. */
  guessing<T>(read: () => T): { result: T; guess: boolean } {
    const before = this.guesses;
    const result = read();
    return { result, guess: this.guesses > before };
  }

  private place(scope: Scope): string {
    if (scope.kind === "country") return scope.tag ?? "a country";
    if (scope.kind === "state") return String(scope.id ?? "a state");
    return scope.kind === "character" ? `character ${scope.name}` : "elsewhere";
  }

  /** `GER.x`, `ROOT.x` and `global.x` are about someone else than who is
   * spoken of here. Undefined when we can't tell about whom. */
  private locate(path: string, scope: Scope, prev?: Scope): { scope: Scope; name: string; key: string } | undefined {
    const named = (_whole: string, word: string) => `@${this.place(this.tip.scopeOf(word, scope, prev))}`;
    const name = path.includes("@") ? path.replace(/@(ROOT|THIS|PREV|FROM)\b/gi, named) : path;
    const dot = name.lastIndexOf(".");
    if (dot < 0 || /^global\./i.test(name)) return { scope, name, key: (dot < 0 ? `${this.place(scope)}.${name}` : name).toLowerCase() };
    const about = this.tip.scopeOf(name.slice(0, dot), scope, prev);
    if (about.kind === "other") return undefined;
    const own = name.slice(dot + 1);
    return { scope: about, name: own, key: `${this.place(about)}.${own}`.toLowerCase() };
  }

  /** What a word in a script stands for: a number, a variable, `ROOT`, `GER`,
   * `constant:x`, `token:x`. Undefined when it isn't known. */
  read(word: string, scope: Scope, prev?: Scope): Known | undefined {
    const [path, fallback] = word.trim().replace(/^var:/i, "").split("?", 2);
    const plain = asNumber(path);
    if (plain !== undefined || path === "") return plain;
    const [, prefix, rest] = /^(constant|token|event_target|mio|sp):(.+)$/i.exec(path) ?? [];
    if (prefix) {
      if (/^constant$/i.test(prefix)) return asNumber(this.look.constants.get(rest));
      if (/^event_target$/i.test(prefix)) return this.targets.get(rest.toLowerCase());
      return rest;
    }
    if (this.isLost(path)) return undefined;
    const element = /^(.+)\^([^^]+)$/.exec(path);
    if (element && !/^global\./i.test(path)) return this.element(element[1], element[2], scope, prev);
    const scratch = this.entry(scratchKey(path));
    if (scratch !== undefined) return scratch ?? undefined;
    const at = this.locate(path, scope, prev);
    const own = at && !this.tip.asOfNow ? this.entry(at.key) : undefined;
    if (own !== undefined) return own ?? undefined;
    const bareWord = path.replace(/\.id$/i, "");
    if (PLACE.test(path) || PLACE_OF.test(bareWord) || (bareWord !== path && /^\d+$/.test(bareWord))) {
      const place = this.tip.scopeOf(bareWord, scope, prev);
      return place.kind === "other" ? undefined : place;
    }
    if (bareWord !== path) return this.read(bareWord, scope, prev);
    const country = at && !/^global\./i.test(at.name) ? this.tip.countryAt(at.scope) : null;
    const known = country?.variables[at!.name] ?? country?.variables[at!.name.toLowerCase()];
    if (known !== undefined) return known;
    if (this.tip.world.save.countries.has(path)) return { kind: "country", tag: path };
    if (at && /^modifier@/i.test(at.name)) return this.modifierTotal(at.name.slice("modifier@".length), at.scope);
    const games = at && this.gamesOwn(at.name, at.scope);
    if (games !== undefined) return games;
    if (fallback !== undefined) return asNumber(fallback);
    // The mod's constants also occur without their `constant:`.
    const constant = asNumber(this.look.constants.get(path));
    if (constant !== undefined) return constant;
    // A country that doesn't exist yet.
    if (/^[A-Z][A-Z0-9]{2}$/.test(path) && this.tip.nameOf(path, "name")) return { kind: "country", tag: path };
    return this.isUnset(path, scope, prev) ? 0 : undefined;
  }

  /** The few variables of the game itself that the country at hand answers. */
  private gamesOwn(name: string, scope: Scope): Known | undefined {
    if (scope.kind === "character") return this.skill(name.toLowerCase(), scope.token);
    const country = this.tip.countryAt(scope);
    if (!country) return undefined;
    const [, asked, party] = /^(party_popularity(?:_100)?)@(?:token:)?(.+)$/i.exec(name) ?? [];
    if (asked) {
      const share = country.parties.find(({ key }) => key === party)?.popularity ?? 0;
      // It is another one every day.
      this.guesses += 1;
      return asked.endsWith("100") ? share : share / 100;
    }
    switch (name.toLowerCase()) {
      case "current_party_ideology_group": return country.rulingParty ?? undefined;
      case "original_tag": return { kind: "country", tag: country.originalTag };
      case "num_owned_states": return this.tip.world.save.states.filter(({ owner }) => owner === country.tag).length;
    }
    return undefined;
  }

  /** `skill_level` and `attack_level` of a general or admiral. */
  private skill(name: string, token: string | undefined): number | undefined {
    const [, which] = /^(\w+?)(?:_skill)?_level$/.exec(name) ?? [];
    const character = this.look.characters.get(token?.toLowerCase() ?? "");
    const roles = ["corps_commander", "field_marshal", "navy_leader"].flatMap((role) => (character ? versionsOf(character).flatMap((version) => version.blocks(role)) : []));
    if (!which || roles.length === 0) return undefined;
    return roles[0].number(which === "skill" ? "skill" : `${which}_skill`);
  }

  /** `list^3`, `list^some_index` and `list^num`, how many there are. */
  private element(name: string, index: string, scope: Scope, prev?: Scope): Known | undefined {
    const items = this.list(name, scope, prev);
    if (/^num$/i.test(index)) return items?.length;
    const at = this.read(index, scope, prev);
    if (typeof at !== "number") return undefined;
    if (items) return items[at] ?? 0;
    const known = this.entry(scratchKey(`${name}^${at}`)) ?? this.entry(this.locate(`${name}^${at}`, scope, prev)?.key ?? "");
    return known ?? this.tip.countryAt(scope)?.variables[`${name}^${at}`];
  }

  /** `modifier@x`: what the country's spirits, laws, leader and dynamic
   * modifiers give together, where nothing else could add to it. */
  private modifierTotal(name: string, scope: Scope): number | undefined {
    const country = this.tip.countryAt(scope);
    // In a game under way there are agencies, decisions and continuous focuses too.
    if (!country || this.tip.world.save.format !== "files" || this.look.hiddenModifiers.has(name)) return undefined;
    const id = `${country.tag} ${name}`;
    if (!this.totals.has(id)) this.totals.set(id, this.addUp(name, country));
    return this.totals.get(id);
  }

  private addUp(name: string, country: SaveCountry): number | undefined {
    const { ideas, traits, dynamicModifiers } = this.tip.world.defs;
    // Whether a power balance of theirs is under way can't be seen.
    const balance = [...this.look.powerBalances].some(([id, block]) => id.startsWith(`${country.tag}_`) && mentions(block, name));
    if (balance) return undefined;
    const leader = country.parties.find((party) => party.key === country.rulingParty)?.leader;
    const sources = [
      ...country.ideas.map((idea) => ideas.get(idea)?.block),
      ...country.ideas.flatMap((idea) => traitsOf(ideas.get(idea)?.block ?? new Block())).map((trait) => traits.get(trait)),
      ...(leader?.traits ?? []).map((trait) => traits.get(trait)),
      ...country.dynamicModifiers.filter(({ enabled }) => enabled).map(({ key }) => dynamicModifiers.get(key)),
    ];
    let total = 0;
    for (const source of sources) {
      const written = source?.block("modifier")?.get(name) ?? source?.get(name);
      if (written === undefined) continue;
      const value = asNumber(written) ?? country.variables[asText(written)?.replace(/^var:/i, "") ?? ""] ?? 0;
      total += value;
    }
    return total;
  }

  /** Whether the script hasn't used a scratch number of this name yet. One
   * with a value we can't work out is not 0. */
  isNewScratch(name: string): boolean {
    const [list] = name.split("^", 1);
    return !this.isLost(name) && !this.entries.has(scratchKey(name)) && (list === name || !this.entries.has(listKey(scratchKey(list))));
  }

  /** Whether nobody has set this variable, so that it counts as 0. */
  isUnset(name: string, scope: Scope, prev?: Scope): boolean {
    if (!this.isNewScratch(name) || this.tip.world.save.maybeSet?.has(lastName(name))) return false;
    const plain = name.replace(/^var:/i, "").replace(/^(root|this|[A-Z][A-Z0-9]{2})\./i, "").toLowerCase();
    if (GAMES_OWN.test(plain) || MORE_OF_THEM.has(plain)) return false;
    const at = this.locate(name, scope, prev);
    return at !== undefined && !this.entries.has(at.key) && this.tip.countryAt(at.scope) !== null;
  }

  /** The value of `x = …` in a script: a word as above, or a sum. */
  value(value: Value | undefined, scope: Scope, prev?: Scope, depth = 0): Known | undefined {
    if (value instanceof Block) return this.sum(value, scope, prev, depth);
    const text = asText(value);
    return text === undefined ? undefined : this.read(text, scope, prev);
  }

  /** The same where only a number makes sense. */
  number(value: Value | undefined, scope: Scope, prev?: Scope): number | undefined {
    const known = this.value(value, scope, prev);
    return typeof known === "number" ? known : undefined;
  }

  private sum(steps: Block, scope: Scope, prev: Scope | undefined, depth: number, start: number | string = 0): number | string | undefined {
    if (depth > MAX_MATH_DEPTH) return undefined;
    let total: number | string = start;
    /** Whether a branch of the current if chain applied. */
    let taken = true;
    /** Whether a share is taken of something that is only assumed to be 0. */
    let [assumed, scaled] = [false, false];
    for (const [key, value] of steps.entries()) {
      const step = key?.toLowerCase() ?? "";
      if (step === "limit" || step === "tooltip") continue;
      if (/^(if|else_if|else)$/.test(step)) {
        if (!(value instanceof Block)) return undefined;
        const limit = step === "else" ? undefined : value.block("limit");
        const applies: Answer = step !== "if" && taken ? false : limit ? this.compares(limit, scope, prev, depth) : true;
        if (applies === null) return undefined;
        const next: number | string | undefined = applies ? this.sum(value, scope, prev, depth + 1, total) : total;
        if (next === undefined) return undefined;
        [total, taken] = [next, applies || (step !== "if" && taken)];
        continue;
      }
      if (step === "round") {
        total = Math.round(Number(total));
        continue;
      }
      const edges = step === "clamp" && value instanceof Block ? value : null;
      const by = edges ? 0 : this.value(value, scope, prev, depth + 1);
      assumed ||= this.isAssumed(value, by, scope, prev);
      scaled ||= isShare(step, by);
      if (edges) {
        const [least, most] = ["min", "max"].map((edge) => (edges.get(edge) === undefined ? null : this.value(edges.get(edge), scope, prev, depth + 1)));
        if (least === undefined || most === undefined || typeof total !== "number") return undefined;
        total = Math.max(least === null ? -Infinity : Number(least), Math.min(most === null ? Infinity : Number(most), total));
      } else if (typeof by === "string" && (step === "value" || (step === "add" && total === 0))) {
        // `token:x` is a number to the game; to us it is a name.
        total = by;
      } else if (typeof by !== "number") return undefined;
      else if (step === "value") total = by;
      else if (typeof total === "number" && Object.hasOwn(MATH, step)) total = MATH[step](total, by);
      else return undefined;
    }
    // Nobody takes 2% of a size that is 0: the mod works that size out when a game begins.
    if (assumed && scaled && total === 0) return undefined;
    return typeof total === "number" && Number.isNaN(total) ? undefined : total;
  }

  /** A variable that is 0 only because no file of the mod sets it, or a
   * scratch one that was given its value. */
  isAssumed(value: Value | undefined, known: Known | undefined, scope: Scope, prev?: Scope): boolean {
    const word = asText(value);
    if (known !== 0 || word === undefined || asNumber(word) !== undefined || !this.tip.isDoubtful(known)) return false;
    const key = scratchKey(word);
    return this.assumed.has(key) || (this.entry(key) === undefined && this.isUnset(word, scope, prev));
  }

  /** `limit = { value = a less_than = b }` inside a sum. */
  private compares(limit: Block, scope: Scope, prev: Scope | undefined, depth: number): Answer {
    const how = [...limit.entries()].find(([key]) => /^(equals|not_equals|less_than|greater_than)/i.test(key ?? ""));
    if (!how) return this.answer(limit, scope);
    return compare(this.value(limit.get("value"), scope, prev, depth + 1), how[0]!.toLowerCase(), this.value(how[1], scope, prev, depth + 1));
  }

  /** `value`: undefined when the reader can't work it out. `from` is what the
   * script says it is. */
  write(name: string, value: Known | undefined, temporary: boolean, scope: Scope, prev?: Scope, from?: Value, guess = false): void {
    if (temporary && this.isAssumed(from, value, scope, prev)) this.assumed.add(scratchKey(name));
    else this.assumed.delete(scratchKey(name));
    const element = /^(.+)\^([^^]+)$/.exec(name);
    if (element) {
      const [, list, word] = element;
      const items = this.list(list, scope, prev);
      const index = this.read(word, scope, prev);
      if (items && typeof index === "number") {
        const changed = [...items];
        if (value !== undefined && index >= 0 && index < MAX_ITEMS) {
          while (changed.length < index) changed.push(0);
          changed[index] = value;
        }
        return this.setList(list, value === undefined ? undefined : changed, temporary, scope, prev);
      }
      if (items) return this.setList(list, undefined, temporary, scope, prev);
      if (typeof index === "number") name = `${list}^${index}`;
    }
    const at = temporary ? { name: scratchName(name), key: scratchKey(name) } : this.locate(name, scope, prev);
    if (at) this.put(at.key, { name: at.name, value: value ?? null, ...(guess && value !== undefined && { guess }) });
  }

  /** Undefined: we don't know what is in it. `orEmpty`: a list of the whole
   * world nobody has mentioned yet is an empty one. */
  list(name: string, scope: Scope = this.tip.rootScope, prev?: Scope, orEmpty = false): readonly Known[] | undefined {
    if (this.isLost(name)) return undefined;
    const at = this.locate(name, scope, prev);
    const own = this.entries.get(listKey(scratchKey(name))) ?? (at && this.entries.get(listKey(at.key)));
    if (own) return (own.value as readonly Known[] | null) ?? undefined;
    const { arrays, format, date } = this.tip.world.save;
    if (/^global\./i.test(name)) return arrays?.has(name) ? this.items([...arrays.get(name)!], scope) : arrays && orEmpty ? [] : undefined;
    if (!at) return undefined;
    const country = this.tip.countryAt(at.scope);
    if (country && /^owned_(controlled_)?states$/i.test(at.name)) {
      return this.tip.world.save.states.filter((state) => (state.occupier ?? state.owner) === country.tag).map(({ id }) => ({ kind: "state", id }));
    }
    const start = format === "files" ? this.look.startLists.get(at.key) : undefined;
    return start && this.items(start.filter(({ since }) => since === "" || isBefore(since, date)).map(({ item }) => item), at.scope);
  }

  private items(words: readonly string[], scope: Scope): Known[] {
    return words.map((word) => this.read(word, scope) ?? word);
  }

  setList(name: string, items: readonly Known[] | undefined, temporary: boolean, scope: Scope, prev?: Scope): void {
    const key = temporary ? scratchKey(name) : this.locate(name, scope, prev)?.key;
    if (key !== undefined) this.put(listKey(key), { name, value: items && items.length <= MAX_ITEMS ? items : null });
  }

  /** Whether a scratch list of this name has been used in this focus. */
  isKept(name: string): boolean {
    return this.entries.has(listKey(scratchKey(name)));
  }

  /** `save_event_target_as = x` */
  remember(target: string, scope: Scope): void {
    this.targets.set(target.toLowerCase(), scope);
  }

  /** Null: the tag is that of a country. A `label` only: whoever it is then. */
  alias(tag: string): Scope | null {
    const alias = this.look.tagAliases.get(tag);
    if (!alias || this.tip.world.save.countries.has(tag)) return null;
    const path = alias.text("variable");
    const held = path === undefined ? this.targets.get((alias.text("global_event_target") ?? alias.text("event_target") ?? "").toLowerCase()) : this.read(path, this.tip.rootScope);
    if (typeof held === "object" && held.kind === "country" && held.tag !== null) return held;
    let found = this.aliases.get(tag);
    if (!found) {
      const original = alias.text("original_tag");
      const label = this.tip.nameOf(tag, "name") ?? (original === undefined ? plainAlias(alias) : this.tip.countryName(original));
      // While it is looked up it can come up again.
      this.aliases.set(tag, { kind: "country", tag: null, label });
      const fits = this.whoFits(alias);
      this.aliases.set(tag, (found = { kind: "country", tag: fits, ...(fits === null && { label }) }));
    }
    return found;
  }

  /** The country an alias finds at the start; null when it can't be said. */
  private whoFits(alias: Block): string | null {
    const { countries, arrays } = this.tip.world.save;
    if (["variable", "global_event_target", "event_target"].some((key) => alias.get(key) !== undefined)) return null;
    const original = alias.text("original_tag");
    const array = alias.text("target_array")?.replace(/^global\.countries$/, "");
    const listed = array ? [...(arrays?.get(array) ?? [])] : alias.block("targets")?.items().map((item) => asText(item) ?? "");
    const asks = new Block();
    for (const [key, value] of alias.entries()) if (!ALIAS_WORDS.test(key ?? "")) asks.push(key, value);
    const open = [...countries.values()]
      .filter(({ tag, originalTag }) => (original === undefined || originalTag === original) && (!listed || listed.includes(tag)))
      .map(({ tag }) => ({ tag, fits: this.words.holds(asks, { ...this.words.start, scope: { kind: "country", tag } }) }))
      .filter(({ fits }) => fits !== false);
    if (open.length === 0) return alias.text("fallback") ?? null;
    // The first that fits, unless they are given points.
    return open[0].fits && (open.length === 1 || !alias.block("country_score")) ? open[0].tag : null;
  }

  find(word: string, scope: Scope, prev?: Scope): Scope | null {
    if (/^from$/i.test(word)) return this.from;
    const token = /^event_target:/i.test(word) ? null : word;
    if (this.isLost(word.replace(/^event_target:/i, ""))) return null;
    const known = this.targets.get(word.replace(/^event_target:/i, "").toLowerCase());
    if (known || token === null) return known ?? null;
    const character = this.look.characters.get(word.toLowerCase());
    if (character) return { kind: "character", name: this.tip.nameFor(word, character.text("name") ?? word), token: word };
    if (/^(mio|sp):/i.test(word)) return null;
    const value = this.read(word, scope, prev);
    if (typeof value === "number") return Number.isInteger(value) && value > 0 ? { kind: "state", id: value } : null;
    if (typeof value === "string") return value === word ? null : this.find(value, scope, prev);
    return value ?? null;
  }

  /** The same conditions, with every question about variables and lists
   * answered: nobody knows those better than this memory. */
  settle(trigger: Block, scope: Scope, prev?: Scope, oneIsEnough = false): Block {
    if (!asksForVariables(trigger)) return trigger;
    const settled = new Block();
    for (const [key, value] of trigger.entries()) {
      const kind = key?.toLowerCase() ?? "";
      // Sums on the way: the conditions after them use what comes out.
      if (SCRATCH_STEP.test(kind)) {
        this.words.condition(kind, value, { ...this.words.start, scope, prev: prev ?? scope });
        continue;
      }
      const ask = Object.hasOwn(QUESTIONS, kind) ? QUESTIONS[kind] : undefined;
      if (ask) {
        const answer = ask(this, value, scope, prev);
        // The page's condition reader has no answer to "unclear" either.
        settled.push(answer === null ? "unclear" : "always", answer === false ? "no" : "yes");
        // The game looks no further, so the sums after it aren't made.
        if (answer === oneIsEnough) break;
      } else settled.push(key, value instanceof Block && SAME_PLACE.test(kind) ? this.settle(value, scope, prev, /^(or|not)$/.test(kind)) : value);
    }
    return settled;
  }

  /** Whether a variable has been set. Null: can't be known. */
  isSet(name: string, scope: Scope, prev?: Scope): Answer {
    if (this.isLost(name)) return null;
    if (this.entries.has(scratchKey(name))) return true;
    const at = this.locate(name, scope, prev);
    if (!at) return null;
    if (this.entries.has(at.key)) return true;
    const country = this.tip.countryAt(at.scope);
    if (country?.variables[at.name] !== undefined || country?.variables[at.name.toLowerCase()] !== undefined) return true;
    return this.isUnset(name, scope, prev) ? false : null;
  }

  answer(trigger: Block, scope: Scope): Answer {
    trigger = this.settle(trigger, scope);
    const settled = verdict(trigger);
    if (settled !== null || this.isUnclear(trigger)) return settled;
    const { world, root } = this.tip;
    if (scope.kind === "state") return scope.id === null ? null : holdsInState(trigger, scope.id, world, { root: root.tag, prev: root.tag });
    const country = this.tip.countryAt(scope);
    return country && holds(trigger, this.withChanges(country), world, 0, { root: root.tag, prev: root.tag });
  }

  ownModifier(key: string, value: number): string | undefined {
    const style = this.look.ownModifiers.get(key);
    // The mod's own line, unless it only explains and has no place for the number.
    if (!style || /\$(RIGHT|VALUE|VAL)\b/.test(this.tip.world.defs.loc.raw(`${key}_tt`) ?? "")) return undefined;
    if (value === 0) return "";
    const type = style.text("value_type");
    const kind = style.text("color_type") ?? "bad";
    if (type === "yes_no") return `${this.tip.nameFor(key)}: ${paint(value > 0 ? "Yes" : "No", (value > 0) === (kind !== "bad") ? "G" : "R")}`;
    const percent = type === "percentage" ? "%" : type === "percentage_in_hundred" ? "%%" : "";
    const text = formatNumber(value, `=${percent}${asNumber(style.get("precision")) ?? 2}`);
    const after = style.text("postfix");
    const whole = after === undefined || after === "none" ? text : `${text} ${after}`;
    return `${this.tip.nameFor(key)}: ${paint(whole, kind === "neutral" ? "Y" : (value > 0) === (kind === "good") ? "G" : "R")}`;
  }

  modifierIcon(key: string): string {
    return this.words.icons.modifier(key);
  }

  nameKey(id: string): string | undefined {
    return this.look.names.get(id);
  }

  describe(formatter: string, id: string): { text: string; sure: boolean } | undefined {
    const { words, look } = this;
    const here = words.start;
    const whole = (lines: readonly TipLine[]) => ({
      text: lines.map((line) => line.text).join("\n"),
      sure: !lines.some((line) => line.unsure),
    });
    switch (formatter) {
      case "country_culture": return this.tip.line(`${this.tip.root.tag}_${id}`) ?? this.tip.line(id);
      case "tech_effect": {
        const technology = look.technologies.get(id);
        return technology && whole(techLines(technology, words, here));
      }
      case "building_state_modifier": {
        const building = look.buildings.get(id)?.block("state_modifiers");
        // The space makes each a list item, with an icon or without.
        const items = building && this.tip.modifiersIn(building, 0).map((line) => ({ ...line, text: ` ${line.text}` }));
        return items && whole([{ depth: 0, text: `§Y${this.tip.nameFor(id)}§!:` }, ...items]);
      }
      case "country_leader_desc": return this.tip.world.defs.traits.has(id) ? whole(giftLines(traitGifts(id, words, here), words, here)) : undefined;
      case "advisor_desc":
      case "idea_desc": {
        const block = this.tip.world.defs.ideas.get(id)?.block ?? look.advisors.get(id)?.role;
        return block && whole(giftLines(ideaGifts(block, words, here), words, here));
      }
    }
    return undefined;
  }

  /** Whether a condition looks at a variable that was set to something we
   * don't know. */
  isUnclear(trigger: Block): boolean {
    const { unknown } = this;
    if (unknown.size === 0 && this.lost.size === 0) return false;
    const isOpen = (word: string) => unknown.has(bare(word)) || this.isLost(word);
    const mentions = (block: Block): boolean =>
      [...block.entries()].some(([key, value]) => (value instanceof Block ? mentions(value) : isOpen(key ?? "") || isOpen(asText(value) ?? "")));
    return mentions(trigger);
  }

  /** The country with the variables this focus has changed. They are looked up
   * when asked for: some mods give a country thousands. */
  withChanges(country: SaveCountry): SaveCountry {
    if (this.entries.size === 0) return country;
    let copy = this.changed.get(country);
    if (!copy) {
      const own = `${country.tag}.`.toLowerCase();
      const get = (variables: Record<string, number>, name: string | symbol) => {
        if (typeof name === "symbol") return undefined;
        const lower = name.toLowerCase();
        // Scratch numbers come before the country's own of the same name.
        const changed = [scratchKey(lower), own + lower].map((key) => this.entries.get(key)?.value).find((value) => typeof value === "number");
        return changed ?? variables[name];
      };
      copy = { ...country, variables: new Proxy(country.variables, { get }) };
      this.changed.set(country, copy);
    }
    return copy;
  }

  /** Looks something up and forgets the sums made on the way. */
  justAsking<T>(look: () => T): T {
    const outer = this.journal;
    const journal: [string, Entry | undefined][] = [];
    this.journal = journal;
    const found = look();
    this.journal = null;
    for (const [key, before] of journal.reverse()) this.put(key, before);
    this.journal = outer;
    return found;
  }

  /** Parts of the script that may or may not happen. Each starts from what is
   * known now, and so does `finish`, which puts together what came out;
   * afterwards nobody can tell what any of them changed, unless it is the same
   * whichever happens. `one`: exactly one of them does. */
  suppose<T, R = T[]>(parts: readonly (() => T)[], finish: (results: T[]) => R = (results) => results as R, one = false, likely?: number): R {
    const outer = this.journal;
    const touched = new Map<string, string>();
    const ends: Map<string, Entry | undefined>[] = [];
    // What one of them makes unknown is still known in the next.
    const outside = this.added;
    const gone: { names: string[]; blocks: Block[] }[] = [];
    const results = parts.map((part) => {
      const journal: [string, Entry | undefined][] = [];
      this.journal = journal;
      this.added = { names: [], blocks: [] };
      const result = part();
      this.journal = null;
      gone.push(this.added);
      for (const name of this.added.names) this.lost.delete(name);
      for (const block of this.added.blocks) this.skipped.delete(block);
      const end = new Map(journal.map(([key]) => [key, this.entries.get(key)]));
      for (const [key, entry] of end) touched.set(key, entry?.name ?? touched.get(key) ?? "");
      ends.push(end);
      for (const [key, before] of journal.reverse()) this.put(key, before);
      return result;
    });
    this.journal = outer;
    this.added = outside;
    for (const { names, blocks } of gone) {
      this.loseNames(names);
      for (const block of blocks) if (!this.skipped.has(block)) {
        this.skipped.add(block);
        outside?.blocks.push(block);
      }
    }
    const whole = finish(results);
    for (const [key, name] of touched) {
      const before = this.entries.get(key);
      const possible = ends.map((end) => (end.has(key) ? end.get(key) : before));
      if (!one) possible.push(before);
      // A scratch number nobody has used yet is as good as 0.
      const unused = key.startsWith(scratchKey("")) ? 0 : undefined;
      const [first, ...others] = possible.map((entry) => JSON.stringify(entry ? entry.value : unused));
      const guessed = likely === undefined ? undefined : likely < 0 ? before : possible[likely];
      if (others.every((other) => other === first)) this.put(key, possible.find((entry) => entry?.guess) ?? possible.find(Boolean));
      else if (guessed && guessed.value !== null) this.put(key, { ...guessed, guess: true });
      else this.put(key, { name, value: null });
    }
    return whole;
  }
}

/** What an alias is told by, next to its conditions. */
const ALIAS_WORDS = /^(original_tag|targets|target_array|country_score|fallback|variable|global_event_target|event_target)$/i;

/** `global_event_target = KR_entente_leader` → "Entente leader" */
const plainAlias = (alias: Block): string =>
  plainName((alias.text("global_event_target") ?? alias.text("event_target") ?? alias.text("variable") ?? "that country").replace(/^.*[.:]/, "").replace(/^[A-Z][A-Z0-9]{1,2}_/, ""));

/** `1936.1.1` against the date the page shows. */
function isBefore(since: string, date: string | null): boolean {
  const [a, b] = [since, date ?? ""].map((text) => text.split(".").map(Number));
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) < (b[i] ?? 0);
  return true;
}

// ---- What conditions ask about variables.

/** Blocks among conditions that stay with the same country or state. */
const SAME_PLACE = /^(and|or|not|if|else_if|else|limit|hidden_trigger|custom_trigger_tooltip|custom_override_tooltip|count_triggers|this)$/;

/** A state and its number, a country and its tag: the same thing. */
function plain(known: Known): number | string | null {
  if (typeof known !== "object") return known;
  return known.kind === "country" ? known.tag : known.kind === "state" ? known.id : null;
}

/** Whether two places are the same one, also when nobody can say which. */
export function samePlace(a: Scope, b: Scope): Answer {
  if (a === b) return true;
  if (a.kind !== b.kind) return false;
  const [one, other] = [plain(a), plain(b)];
  if (one !== null && other !== null) return one === other;
  const apart = (x: Scope, y: Scope) => x.kind === "country" && x.besides !== undefined && samePlace(x.besides, y) === true;
  return apart(a, b) || apart(b, a) ? false : null;
}

function compare(left: Known | undefined, how: string, right: Known | undefined): Answer {
  if (typeof left === "object" && typeof right === "object") {
    const same = samePlace(left, right);
    return same === null ? null : /^(=|equals)$/.test(how) ? same : /^(!=|not_equals)$/.test(how) ? !same : null;
  }
  const [a, b] = [left, right].map((known) => (known === undefined ? null : plain(known)));
  // A place is never "not set".
  if ((typeof left === "object" && b === 0) || (typeof right === "object" && a === 0)) return /^(!=|not_equals|>|greater_than)$/.test(how);
  if (a === null || b === null) return null;
  const same = typeof a === "number" && typeof b === "number" ? Math.abs(a - b) < 1e-6 : a === b;
  switch (how) {
    case "=": case "equals": return same;
    case "!=": case "not_equals": return !same;
    case "<": case "less_than": return !same && a < b;
    case ">": case "greater_than": return !same && a > b;
    case "<=": case "less_than_or_equals": return same || a < b;
    case ">=": case "greater_than_or_equals": return same || a > b;
  }
  return null;
}

/** Script → the variables it may change. The big ones are asked for again and again. */
const setNames = new WeakMap<object, Map<Block, readonly string[]>>();

function namesSetIn(block: Block, effects: ReadonlyMap<string, Block>): readonly string[] {
  let known = setNames.get(effects);
  if (!known) setNames.set(effects, (known = new Map()));
  const before = known.get(block);
  if (before) return before;
  const [names, seen] = [new Set<string>(), new Set<Block>()];
  const note = (word: string | undefined | null) => {
    if (word && !PLACE.test(word) && !/^([A-Z][A-Z0-9]{2}|yes|no|[\d.-]+)$/.test(word)) names.add(lastName(word));
  };
  const walk = (inside: Block) => {
    if (seen.has(inside)) return;
    seen.add(inside);
    for (const [key, value] of inside.entries()) {
      if (SETS_SOMETHING.test(key ?? "")) {
        if (value instanceof Block) for (const [name, given] of value.entries()) for (const word of [name, asText(given)]) note(word);
        else note(asText(value));
      }
      const opened = value instanceof Block ? value : effects.get(key ?? "");
      if (opened) walk(opened);
    }
  };
  walk(block);
  const found = [...names];
  known.set(block, found);
  return found;
}

/** Conditions that only change a scratch number or list. */
export const SCRATCH_STEP = /temp_(variable|array)$/;

type Question = (memory: FocusMemory, value: Value, scope: Scope, prev?: Scope) => Answer;

const QUESTIONS: Record<string, Question> = {
  has_variable: (memory, value, scope, prev) => memory.isSet(asText(value) ?? "", scope, prev),
  /** `{ x > 5 }`, `{ x = 5 compare = greater_than }` and `{ var = x value = 5
   * compare = greater_than }` */
  check_variable: (memory, value, scope, prev) => {
    if (!(value instanceof Block)) return null;
    const [name, how] = [value.text("var"), value.text("compare")];
    if (name !== undefined) return compare(memory.read(name, scope, prev), how ?? "equals", memory.value(value.get("value"), scope, prev));
    const entry = [...value.entries()].find(([key]) => key !== null && !/^(tooltip|compare)$/i.test(key));
    if (!entry) return null;
    const [, sign, word] = /^([<>]=?|!=)?([\s\S]*)$/.exec(asText(entry[1]) ?? "") ?? [];
    const right = memory.value(entry[1] instanceof Block ? entry[1] : word, scope, prev);
    return compare(memory.read(entry[0]!, scope, prev), how ?? sign ?? "=", right);
  },
  /** `{ array = a value = x }` and `{ a = x }` */
  is_in_array: (memory, value, scope, prev) => {
    if (!(value instanceof Block)) return null;
    const array = value.text("array");
    const items = memory.list(array ?? value.keys[0] ?? "", scope, prev, true);
    const item = memory.value(array === undefined ? value.values[0] : (value.get("value") ?? "THIS"), scope, prev);
    if (!items || item === undefined) return items?.length === 0 ? false : null;
    const wanted = plain(item);
    return wanted === null ? null : items.some((other) => plain(other) === wanted);
  },
};

/** Whether conditions are met going by those alone that are settled already. */
export function verdict(trigger: Block, any = false): Answer {
  let whole: Answer = !any;
  for (const [key, value] of trigger.entries()) {
    const kind = key?.toLowerCase();
    let one: Answer = null;
    if (kind === "always") one = asText(value) !== "no";
    else if (value instanceof Block && (kind === "and" || kind === "hidden_trigger")) one = verdict(value);
    else if (value instanceof Block && kind === "or") one = verdict(value, true);
    else if (value instanceof Block && kind === "not") {
      const inner = verdict(value, true);
      one = inner === null ? null : !inner;
    }
    if (one === any) return any;
    if (one === null) whole = null;
  }
  return whole;
}

const mentions = (block: Block, name: string): boolean =>
  [...block.entries()].some(([key, value]) => key === name || (value instanceof Block && mentions(value, name)));

function asksForVariables(trigger: Block): boolean {
  return [...trigger.entries()].some(([key, value]) => {
    const kind = key?.toLowerCase() ?? "";
    return Object.hasOwn(QUESTIONS, kind) || SCRATCH_STEP.test(kind) || (value instanceof Block && SAME_PLACE.test(kind) && asksForVariables(value));
  });
}

/** `<var:x` and `ROOT.x` → x */
const bare = (word: string) => word.toLowerCase().replace(/^[<>=]+/, "").replace(/^var:/, "").replace(/^(root|this)\./, "");
