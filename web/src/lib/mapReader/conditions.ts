// Answers the game's "is this true for this country?" conditions, as far as
// a map needs them. Used for texts that pick their wording and for the
// opening moves mods make on day one.
import { asNumber, asText, Block, type Value } from "./block.ts";
import type { Definitions } from "./definitions.ts";
import type { SaveCountry, SaveData, SaveState } from "./saveData.ts";
import { dateNumber, type StateDefinition } from "./states.ts";

export interface World {
  save: SaveData;
  defs: Definitions;
  /** State → continent; only known when reading the mod's map files. */
  continentOf?: ReadonlyMap<number, string>;
  /** States at the sea; also from the map files. */
  coastal?: ReadonlySet<number>;
  /** The mod's own list of states: whose cores they are, which are impassable. */
  states?: ReadonlyMap<number, StateDefinition>;
  /** The country a tag of common/country_tag_aliases stands for just now.
   * Null: nobody can say. Undefined: it is none of them, or fits nobody yet. */
  whoIs?: (tag: string) => string | null | undefined;
  /** The mod's script constants by their whole name. */
  constants?: ReadonlyMap<string, string>;
}

/** true / false, or null when the reader cannot know. */
export type Answer = boolean | null;

const not = (answer: Answer): Answer => (answer === null ? null : !answer);

/** Both stop asking as soon as the outcome is certain. */
function every(answers: Iterable<Answer>): Answer {
  let sure = true;
  for (const answer of answers) {
    if (answer === false) return false;
    sure &&= answer !== null;
  }
  return sure ? true : null;
}

function some(answers: Iterable<Answer>): Answer {
  let sure = true;
  for (const answer of answers) {
    if (answer === true) return true;
    sure &&= answer !== null;
  }
  return sure ? false : null;
}

/** Where a question is asked from: the nation reading, and the step before.
 * With it far more can be answered: who ROOT and PREV are, conditions about
 * states, and groups of countries. Without it (the map's own texts and the
 * mod's day-one instructions, which are read while the world is still being
 * put together) those stay unanswered. */
export interface Around {
  root: string;
  prev: string | number | null;
}

/** How one condition is answered where we are. */
interface Ask {
  (key: string, value: Value): Answer;
  /** Without `around` two old misreadings stay as the map has always had
   * them: an `else` that belongs to an `if` inside an `if`, and `Exists`. */
  exact: boolean;
}

const askFor = (exact: boolean, answer: (key: string, value: Value) => Answer): Ask => Object.assign(answer, { exact });
const askCountry = (country: SaveCountry, world: World, depth: number, around?: Around): Ask =>
  askFor(around !== undefined, (key, value) => check(key, value, country, world, depth, around));
const askState = (state: SaveState, world: World, depth: number, around: Around): Ask =>
  askFor(true, (key, value) => checkState(key, value, state, world, depth, around));
/** About a country that isn't on the map, or (null) one we can't name. */
const askAbsent = (tag: string | null, world: World, depth: number, around: Around): Ask =>
  askFor(true, (key, value) => checkAbsent(key, value, tag, world, depth, around));

const all = (trigger: Block, ask: Ask): Answer => every(answers(trigger, ask));

export function holds(trigger: Block, country: SaveCountry, world: World, depth = 0, around?: Around): Answer {
  return all(trigger, askCountry(country, world, depth, around));
}

/** The same for a state. */
export function holdsInState(trigger: Block, state: number, world: World, around: Around, depth = 0): Answer {
  const known = stateOf(world, state);
  return known ? all(trigger, askState(known, world, depth, around)) : null;
}

/** The same for a country that isn't on the map (yet). Null: for one we can't
 * name, of which only what it asks about others can be answered. */
export function holdsForAbsent(trigger: Block, tag: string | null, world: World, around: Around): Answer {
  return all(trigger, askAbsent(tag, world, 0, around));
}

function* answers(trigger: Block, ask: Ask): IterableIterator<Answer> {
  /** Whether a branch of the current if chain applied; undefined outside one. */
  let taken: Answer | undefined;
  for (const [key, value] of trigger.entries()) {
    const kind = key?.toLowerCase();
    if (kind === "if" || kind === "else_if" || kind === "else") {
      if (!(value instanceof Block) || (kind !== "if" && taken === undefined)) continue;
      const before: Answer = kind === "if" ? false : taken!;
      if (before === true) continue;
      const limit = value.block("limit") ?? value.block("LIMIT");
      const applies = kind === "else" || !limit ? true : all(limit, ask);
      // `else` may also sit inside its own `if`.
      const [inside, otherwise] = splitElse(value, ask.exact);
      const outcome = applies === false ? (otherwise ? all(otherwise, ask) : true) : all(inside, ask);
      // An unanswered limit only matters when the branch asks for something.
      yield before === null || applies === null ? (outcome === true ? true : null) : outcome;
      taken = applies === true || (applies === false && otherwise !== null) ? true : applies === null || before === null ? null : false;
      continue;
    }
    taken = undefined;
    yield key === null ? null : ask(key, value);
  }
}

/** Which parts of an `if` are its own `else`, written inside it. One that
 * follows another `if` in there belongs to that one. */
export function elsesOf(block: Block): Set<number> {
  const found = new Set<number>();
  let inner = false;
  for (const [index, key] of block.keys.entries()) {
    const isElse = /^else(_if)?$/i.test(key ?? "");
    inner = /^if$/i.test(key ?? "") || (inner && isElse);
    if (isElse && !inner && block.values[index] instanceof Block) found.add(index);
  }
  return found;
}

/** What an `if` asks for, and what the `else` parts written inside it ask. */
function splitElse(block: Block, exact = true): [Block, Block | null] {
  const inside = new Block();
  let otherwise: Block | null = null;
  const own = exact ? elsesOf(block) : null;
  for (const [index, key] of block.keys.entries()) {
    const value = block.values[index];
    const kind = key?.toLowerCase();
    if (kind === "limit") continue;
    if ((own?.has(index) ?? (kind === "else" || kind === "else_if")) && value instanceof Block) {
      otherwise ??= new Block();
      // The first one now opens the chain.
      otherwise.push(kind === "else" ? "AND" : otherwise.size === 0 ? "if" : key, value);
    } else inside.push(key, value);
  }
  return [inside, otherwise];
}

/** `{ tooltip = X … }`: the wording is not a condition. */
function withoutTooltip(block: Block): Block {
  const rest = new Block();
  for (const [key, value] of block.entries()) if (key === null || !/^(tooltip|not_tooltip|tooltip_key)$/i.test(key)) rest.push(key, value);
  return rest;
}

const TAG = /^[A-Z][A-Z0-9]{2}$/;
const COMPARISON = /^([<>]=?)?(.+)$/;
/** `SOU` is whoever leads the Soviet Union, not a country of its own. */
function tagOf(word: string, world: World): string | null {
  const found = world.whoIs?.(word);
  return found === undefined ? word : found;
}
const MAX_OPENED = 6;

function compare(left: number, sign: string | undefined, right: number): boolean {
  if (sign === "<") return left < right;
  if (sign === ">") return left > right;
  const same = Math.abs(left - right) < 1e-6;
  return same || (sign === "<=" && left < right) || (sign === ">=" && left > right);
}

/** The answer when the number that was compared is only the most it can be. */
function atMost(answer: Answer, asked = ""): Answer {
  if (asked.startsWith(">")) return answer === false ? false : null;
  return asked.startsWith("<") && answer ? true : null;
}

/** `>0.5` against a number we know. Null when it asks for a variable. */
function measure(left: number | undefined, value: Value | undefined): Answer {
  const [, sign, text] = COMPARISON.exec(asText(value) ?? "") ?? [];
  const right = asNumber(text);
  return left === undefined || right === undefined ? null : compare(left, sign, right);
}

/** `var:GER.x^3@SOV` → x */
export const lastName = (word: string) => word.toLowerCase().replace(/^[<>=!]+/, "").replace(/[\^@?].*$/, "").replace(/^.*[.:]/, "");

/** `= some_flag`, or `{ flag = some_flag days > 30 }`, which can also ask for
 * its value and its date. */
function hasFlag(flags: ReadonlySet<string>, value: Value, { save }: World, exact: boolean): Answer {
  const inside = value instanceof Block ? value : null;
  const flag = (inside ? inside.text("flag") : asText(value)) ?? "";
  if (!flags.has(flag)) return exact && save.maybeSet?.has(lastName(flag)) ? null : false;
  if (!inside || ["days", "value", "date"].every((key) => inside.get(key) === undefined)) return true;
  // On the first day every flag was set just now.
  const days = save.format === "files" ? measure(0, inside.get("days")) : null;
  return days === false || (inside.get("value") === undefined && inside.get("date") === undefined) ? days : null;
}

/** What means the same for a country, a state and anyone else. Undefined: it
 * is none of these. */
function checkCommon(key: string, value: Value, world: World, ask: Ask): Answer | undefined {
  const text = asText(value) ?? "";
  const inside = value instanceof Block ? value : null;
  switch (key.toLowerCase()) {
    case "and":
    case "hidden_trigger":
      return inside && all(inside, ask);
    case "or":
      return inside && some(answers(inside, ask));
    case "not":
      return not(inside && some(answers(inside, ask)));
    case "custom_trigger_tooltip":
    case "custom_override_tooltip":
      return inside && all(withoutTooltip(inside), ask);
    case "always":
      return text === "yes";
    case "has_global_flag":
      return hasFlag(world.save.globalFlags, value, world, ask.exact);
    case "has_dlc":
      return true;
    case "is_debug":
      return text === "no";
    case "country_exists": {
      // PREV and the like: whoever that is here.
      if (ask.exact && !TAG.test(text)) return undefined;
      const tag = tagOf(text, world);
      return tag === null ? null : world.save.countries.has(tag);
    }
    case "has_game_rule": {
      if (!inside) return null;
      const rule = inside.text("rule") ?? "";
      // A rule missing from the save was left on its default.
      const option = world.save.gameRules[rule] ?? world.defs.defaultRules.get(rule);
      return option === undefined ? null : option === inside.text("option");
    }
    case "date":
    case "has_start_date":
      return compareDates(world.save.date, text);
  }
  return undefined;
}

function check(key: string, value: Value, country: SaveCountry, world: World, depth: number, around?: Around): Answer {
  const common = checkCommon(key, value, world, askCountry(country, world, depth, around));
  if (common !== undefined) return common;
  const more = around && checkFromHere(key, value, country, world, depth, around);
  if (more !== undefined) return more;
  const text = asText(value) ?? "";
  const yes = (fact: boolean) => fact === (text !== "no");
  const inside = value instanceof Block ? value : null;
  switch (key.toLowerCase()) {
    case "root":
    case "this":
      return inside && holds(inside, country, world, depth);
    case "tag":
      return country.tag === text;
    case "original_tag":
      return country.originalTag === text;
    case "has_government":
      return country.rulingParty === text;
    case "has_cosmetic_tag":
      return country.cosmeticTag === text;
    case "has_country_flag":
      return hasFlag(country.flags, value, world, around !== undefined);
    case "has_idea":
      return country.ideas.includes(world.defs.ideas.named(text));
    case "has_dynamic_modifier":
      return inside && country.dynamicModifiers.some((entry) => entry.key === world.defs.dynamicModifiers.named(inside.text("modifier") ?? ""));
    // Nothing known of divisions that are there means their size isn't.
    case "has_army_manpower": {
      if (!inside || inside.text("type") || (country.manpower === 0 && country.divisions > 0)) return null;
      const size = inside.get("size");
      const enough = measure(country.manpower, size);
      // Many divisions aren't full yet when a game starts.
      return world.save.format === "files" && country.divisions > 0 ? atMost(enough, asText(size)) : enough;
    }
    case "has_completed_focus":
      return country.focuses.has(text);
    case "has_focus_tree":
      return country.focusTree === null ? null : country.focusTree === text;
    case "is_in_array":
      return inside && isInArray(inside, country, world);
    case "is_subject":
      return yes(country.overlord !== null);
    case "is_subject_of":
      return country.overlord === text;
    case "has_autonomy_state":
      return country.autonomy === text;
    case "has_war":
      return yes(isAtWar(country));
    case "is_in_faction":
      return yes(factionOf(country.tag, world) !== undefined);
    case "is_in_faction_with":
      return world.save.factions.some((faction) => faction.members.includes(country.tag) && faction.members.includes(text));
    case "any_other_country_with_original_tag_of": {
      const tags = new Set((inside?.block("target")?.items() ?? []).map((tag) => asText(tag) ?? ""));
      const others = [...world.save.countries.values()].filter((other) => other.tag !== country.tag && tags.has(other.originalTag));
      return inside && (others.length === 0 ? false : null);
    }
    case "is_faction_leader":
      return yes(world.save.factions.some((faction) => faction.members[0] === country.tag));
    case "has_country_leader": {
      const leader = leaderOf(country);
      if (!inside || !leader) return null;
      const wanted = inside.text("character") ?? inside.text("name");
      return wanted === leader.token || wanted === leader.name;
    }
    case "exists":
      return (around !== undefined || key === "exists") && yes(true);
    case "check_variable":
      return inside && checkVariable(inside, country, world, around);
    case "has_variable": {
      const found = variableOf(text, country, world, around);
      // A save doesn't keep every kind of variable in a way that can be read.
      return found === null || (found === undefined && world.save.format !== "files") ? null : found !== undefined;
    }
    case "is_ai":
      return yes(country.tag !== world.save.player);
    case "is_dynamic_country":
      return yes(country.tag !== country.originalTag);
    case "capital_scope":
      return inside && inside.keys.length === 1 && inside.keys[0] === "is_on_continent"
        ? check("is_on_continent", inside.values[0], country, world, depth)
        : null;
    case "is_on_continent": {
      const continent = world.continentOf?.get(country.capital ?? -1);
      return continent === undefined ? null : continent === text;
    }
    case "owns_state":
      return world.save.states.some((state) => state.id === Number(text) && state.owner === country.tag);
    case "is_puppet":
      return yes(isPuppet(country, world));
  }
  if (inside && TAG.test(key)) {
    const tag = tagOf(key, world);
    if (tag === null) return null;
    const other = world.save.countries.get(tag);
    return other ? holds(inside, other, world, depth) : false;
  }
  return checkScripted(key, value, world, depth, (trigger) => holds(trigger, country, world, depth + 1, around));
}

/** A condition the mod put together itself. */
function checkScripted(key: string, value: Value, world: World, depth: number, ask: (trigger: Block) => Answer): Answer {
  const scripted = world.defs.scriptedTriggers.get(key);
  if (!scripted || value instanceof Block || depth >= MAX_OPENED) return null;
  const answer = ask(scripted);
  return asText(value) === "no" ? not(answer) : answer;
}

const isAtWar = (country: SaveCountry) => country.attacking || country.defending;
const factionOf = (tag: string, world: World) => world.save.factions.find((faction) => faction.members.includes(tag));
const leaderOf = (country: SaveCountry) => country.parties.find((party) => party.key === country.rulingParty)?.leader;
const isPuppet = (country: SaveCountry, world: World) =>
  country.overlord !== null && world.defs.puppetTypes.get(country.autonomy ?? "")?.isPuppet !== false;

const statesById = new WeakMap<SaveState[], Map<number, SaveState>>();
const buildingKinds = new WeakMap<SaveState[], Set<string>>();

function stateOf(world: World, id: number): SaveState | undefined {
  const { states } = world.save;
  let byId = statesById.get(states);
  if (!byId) statesById.set(states, (byId = new Map(states.map((state) => [state.id, state]))));
  return byId.get(id);
}

/** These stand in a single province and aren't counted for the state. */
const PROVINCE_BUILDINGS = /^(naval_base|bunker|coastal_bunker|supply_node|rail_way|floating_harbor)$/;

/** Buildings somebody has. One nobody has may be a kind the reader doesn't
 * count, so there is nothing to say about it. */
function isBuilding(name: string, world: World): boolean {
  const { states } = world.save;
  let kinds = buildingKinds.get(states);
  if (!kinds) buildingKinds.set(states, (kinds = new Set(states.flatMap((state) => Object.keys(state.buildings)))));
  return kinds.has(name) && !PROVINCE_BUILDINGS.test(name);
}

const controllerOf = (state: SaveState) => state.occupier ?? state.owner;

/** A tag or the number of a state. Undefined: nobody and nowhere, such as the
 * overlord of a free country. Null: we can't tell. */
type Place = string | number | null | undefined;

function placeOf(word: string, here: string | number | null, world: World, around: Around): Place {
  const dot = word.lastIndexOf(".");
  if (dot > 0) {
    // A country the mod keeps in a variable of the world; before anybody has set it there is none.
    if (/^var:global\.\w+$/i.test(word) && !hasGlobal(word.slice("var:".length), world)) return undefined;
    const first = placeOf(word.slice(0, dot).replace(/^var:/i, ""), here, world, around);
    return typeof first === "string" || typeof first === "number" ? placeOf(word.slice(dot + 1), first, world, { ...around, prev: null }) : first;
  }
  if (/^\d+$/.test(word)) return Number(word);
  const country = typeof here === "string" ? world.save.countries.get(here) : undefined;
  const state = typeof here === "number" ? stateOf(world, here) : undefined;
  switch (word.toLowerCase()) {
    case "root": return around.root;
    case "this": return here;
    case "prev": return around.prev;
    case "overlord": return country ? (country.overlord ?? undefined) : null;
    case "faction_leader": return country ? factionOf(country.tag, world)?.members[0] : null;
    case "capital":
    case "capital_scope": return country?.capital ?? null;
    case "owner": return state ? (state.owner ?? undefined) : null;
    case "controller": return state ? (controllerOf(state) ?? undefined) : null;
  }
  return TAG.test(word) ? tagOf(word, world) : null;
}

function hasGlobal(name: string, { save }: World): boolean {
  const small = name.toLowerCase();
  for (const { variables } of save.countries.values()) if (variables[name] !== undefined || variables[small] !== undefined) return true;
  return false;
}

/** The conditions inside `GER = { … }`, `64 = { … }` or `owner = { … }`. */
function holdsAt(place: Place, inside: Block, from: string | number | null, world: World, depth: number, around: Around): Answer {
  if (place === null) return null;
  if (place === undefined) return false;
  const next: Around = { root: around.root, prev: from };
  if (typeof place === "number") return holdsInState(inside, place, world, next, depth);
  const country = world.save.countries.get(place);
  return country ? holds(inside, country, world, depth, next) : all(inside, askAbsent(place, world, depth, next));
}

/** What can be said about a country that isn't on the map. */
function checkAbsent(key: string, value: Value, tag: string | null, world: World, depth: number, around: Around): Answer {
  const common = checkCommon(key, value, world, askAbsent(tag, world, depth, around));
  if (common !== undefined) return common;
  if (value instanceof Block) return holdsAt(placeOf(key, tag, world, around), value, tag, world, depth, around);
  if (world.defs.scriptedTriggers.has(key)) {
    return checkScripted(key, value, world, depth, (trigger) => all(trigger, askAbsent(tag, world, depth + 1, around)));
  }
  if (tag === null) return null;
  const text = asText(value) ?? "";
  switch (key.toLowerCase()) {
    case "exists":
    case "has_war":
    case "is_subject":
    case "is_puppet":
    case "is_in_faction":
    case "is_faction_leader":
      return text === "no";
    case "has_war_with":
    case "is_in_faction_with":
    case "is_subject_of":
    case "is_puppet_of":
    case "owns_state":
    case "controls_state":
    case "has_full_control_of_state":
      return false;
    case "tag":
      return TAG.test(text) ? text === tag : null;
  }
  return null;
}

/** Groups of countries or states we can name one by one. */
function groupOf(kind: string, inside: Block, here: string | number, world: World): (string | number)[] | null {
  const { countries, states } = world.save;
  const country = typeof here === "string" ? countries.get(here) : undefined;
  const tags = (fits: (other: SaveCountry) => boolean) => [...countries.values()].filter(fits).map((other) => other.tag);
  /** Also when they aren't on the map: scripts ask whether they exist. */
  const from = (originals: readonly string[]) => [...new Set([...originals, ...tags((other) => originals.includes(other.originalTag))])];
  const listed = (key: string) => inside.block(key)?.items().map((item) => asText(item) ?? "").map((word) => tagOf(word, world) ?? word);
  switch (kind) {
    case "state": return states.map((state) => state.id);
    case "state_of": return listed("target")?.map(Number) ?? null;
    case "country_of": return listed("target") ?? null;
    case "country_with_original_tag": {
      const original = inside.text("original_tag_to_check") ?? "";
      return TAG.test(original) ? from([original]) : null;
    }
    case "country_with_original_tag_of": return listed("target") ? from(listed("target")!) : null;
    case "other_country_with_original_tag_of": return listed("target") ? from(listed("target")!).filter((tag) => tag !== here) : null;
  }
  if (!country) return null;
  switch (kind) {
    case "owned_state": return states.filter((state) => state.owner === country.tag).map((state) => state.id);
    case "controlled_state": return states.filter((state) => controllerOf(state) === country.tag).map((state) => state.id);
    // Whose core a state is changes during the game and isn't read from saves.
    case "core_state": return world.save.format === "files" && world.states ? [...world.states.values()].filter((state) => coresOf(state).includes(country.tag)).map((state) => state.id) : null;
    case "subject_country": return tags((other) => other.overlord === country.tag);
    case "allied_country": return tags((other) => other.tag !== country.tag && areAllied(country, other, world));
    // Who fights whom isn't known, only who fights at all.
    case "enemy_country": return isAtWar(country) ? null : [];
  }
  return null;
}

const areAllied = (one: SaveCountry, other: SaveCountry, world: World) =>
  one.tag === other.tag || one.overlord === other.tag || other.overlord === one.tag || factionOf(one.tag, world)?.members.includes(other.tag) === true;

/** Keys that say who is meant or what the tooltip says, not what must be true. */
const GROUP_KEYS = /^(tooltip|target|original_tag_to_check)$/i;

function checkGroup(key: string, inside: Block, here: string | number, world: World, depth: number, around: Around): Answer | undefined {
  const [, which, kind] = /^(any|all)_(.+)$/i.exec(key) ?? [];
  if (!kind) return undefined;
  const rest = new Block();
  for (const [name, value] of inside.entries()) if (name !== null && !GROUP_KEYS.test(name)) rest.push(name, value);
  const isCountry = /^(other_)?country$/i.test(kind);
  const members = isCountry
    ? [...world.save.countries.keys()].filter((tag) => !/^other/i.test(kind) || tag !== here)
    : groupOf(kind.toLowerCase(), inside, here, world);
  if (members === null || rest.get("count") !== undefined) return null;
  function* found() {
    for (const member of members!) yield holdsAt(member, rest, here, world, depth, around);
  }
  if (which.toLowerCase() !== "any") return every(found());
  const answer = some(found());
  // The states' own files need not name every core.
  return answer === false && kind.toLowerCase() === "core_state" ? null : answer;
}

/** Building → which ones count. */
const FACTORIES: Record<string, readonly string[]> = {
  num_of_factories: ["industrial_complex", "arms_factory", "dockyard"],
  num_of_civilian_factories: ["industrial_complex"],
  num_of_military_factories: ["arms_factory"],
  num_of_naval_factories: ["dockyard"],
};

/** What only makes sense when we know who asks. Undefined: nothing to add. */
function checkFromHere(key: string, value: Value, country: SaveCountry, world: World, depth: number, around: Around): Answer | undefined {
  const kind = key.toLowerCase();
  const inside = value instanceof Block ? value : null;
  const { states, countries } = world.save;
  if (inside) {
    const group = checkGroup(kind, inside, country.tag, world, depth, around);
    if (group !== undefined) return group;
    const place = placeOf(key, country.tag, world, around);
    // The country itself may be a copy with other variables.
    if (place === country.tag) return holds(inside, country, world, depth, { root: around.root, prev: country.tag });
    return place === null ? undefined : holdsAt(place, inside, country.tag, world, depth, around);
  }
  const text = asText(value) ?? "";
  const yes = (fact: Answer): Answer => (fact === null ? null : fact === (text !== "no"));
  const place = placeOf(text, country.tag, world, around);
  /** Conditions that name another country. */
  const about = (ask: (tag: string) => Answer): Answer => (place === undefined ? false : typeof place === "string" ? ask(place) : null);
  const inState = (ask: (state: SaveState) => Answer): Answer => {
    const state = typeof place === "number" ? stateOf(world, place) : undefined;
    return state ? ask(state) : null;
  };
  switch (kind) {
    case "country_exists": return about((tag) => countries.has(tag));
    case "tag": return about((tag) => tag === country.tag);
    case "original_tag": return about((tag) => tag === country.originalTag);
    case "has_government": {
      if (world.defs.ideologies.has(text)) return country.rulingParty === text;
      return about((tag) => (countries.has(tag) ? countries.get(tag)!.rulingParty === country.rulingParty : null));
    }
    case "has_idea": return country.ideas.includes(world.defs.ideas.named(text)) || country.advisors.some((advisor) => advisor.token === text);
    // Whoever reads its tooltip is a player.
    case "is_ai": return country.tag === around.root ? yes(false) : null;
    case "is_subject_of": return about((tag) => country.overlord === tag);
    case "is_puppet_of": return about((tag) => country.overlord === tag && isPuppet(country, world));
    case "has_subject": return about((tag) => countries.get(tag)?.overlord === country.tag);
    case "is_in_faction_with": return about((tag) => factionOf(country.tag, world)?.members.includes(tag) === true);
    case "is_ally_with": return about((tag) => (countries.has(tag) ? areAllied(country, countries.get(tag)!, world) : tag === country.tag));
    case "has_war_with": return about((tag) => (isAtWar(country) && countries.has(tag) && isAtWar(countries.get(tag)!) ? null : false));
    case "has_offensive_war": return yes(country.attacking);
    case "has_defensive_war": return yes(country.defending);
    // Then there are two of them.
    case "has_civil_war": return yes([...countries.values()].some((other) => other.tag !== country.tag && other.originalTag === country.originalTag && isAtWar(other)) && isAtWar(country) ? null : false);
    // None of these without a war.
    case "has_war_with_major":
    case "has_capitulated":
    case "is_government_in_exile": return yes(isAtWar(country) ? null : false);
    case "surrender_progress": return isAtWar(country) ? null : measure(0, value);
    case "owns_state": return inState((state) => state.owner === country.tag);
    case "controls_state": return inState((state) => controllerOf(state) === country.tag);
    case "has_full_control_of_state": return inState((state) => isFullyHeldBy(country.tag, state, world));
    case "num_divisions": return measure(country.divisions, value);
    case "num_subjects": return measure([...countries.values()].filter((other) => other.overlord === country.tag).length, value);
    case "num_of_controlled_states": return measure(states.filter((state) => controllerOf(state) === country.tag).length, value);
    case "num_faction_members": return measure(factionOf(country.tag, world)?.members.length ?? 0, value);
    case "threat": return measure(world.save.tension, value);
    case "has_dynamic_modifier": return country.dynamicModifiers.some((entry) => entry.key === world.defs.dynamicModifiers.named(text));
    case "has_country_leader_with_trait": return leaderOf(country)?.traits.includes(text) ?? null;
  }
  if (world.defs.ideologies.has(key)) {
    const share = (country.parties.find((party) => party.key === key)?.popularity ?? 0) / 100;
    // The game starts a hair above or below what the files say.
    const asked = asNumber(COMPARISON.exec(text)?.[2]);
    return world.save.format === "files" && share > 0 && asked !== undefined && Math.abs(share - asked) < 0.0005 ? null : measure(share, value);
  }
  if (Object.hasOwn(FACTORIES, kind)) {
    // Not every factory in a colony or an occupied state counts, so what
    // stands there is only the most it can be. Subjects may add some.
    if ([...countries.values()].some((other) => other.overlord === country.tag)) return null;
    const there = states.filter((state) => controllerOf(state) === country.tag).flatMap((state) => FACTORIES[kind].map((name) => state.buildings[name] ?? 0));
    return atMost(measure(there.reduce((sum, count) => sum + count, 0), value), text);
  }
  return undefined;
}

/** In a war single provinces of a state may be in other hands. */
function isFullyHeldBy(tag: string, state: SaveState, world: World): Answer {
  if (controllerOf(state) !== tag) return false;
  const owner = world.save.countries.get(tag);
  return owner && !isAtWar(owner) ? true : null;
}

function checkState(key: string, value: Value, state: SaveState, world: World, depth: number, around: Around): Answer {
  const common = checkCommon(key, value, world, askState(state, world, depth, around));
  if (common !== undefined) return common;
  const kind = key.toLowerCase();
  if (value instanceof Block) {
    const group = checkGroup(kind, value, state.id, world, depth, around);
    return group === undefined ? holdsAt(placeOf(key, state.id, world, around), value, state.id, world, depth, around) : group;
  }
  const text = asText(value) ?? "";
  const yes = (fact: Answer): Answer => (fact === null ? null : fact === (text !== "no"));
  const place = placeOf(text, state.id, world, around);
  const by = (ask: (tag: string) => Answer): Answer => (place === undefined ? false : typeof place === "string" ? ask(place) : null);
  const definition = world.states?.get(state.id);
  switch (kind) {
    case "country_exists": return by((tag) => world.save.countries.has(tag));
    case "state": return typeof place === "number" ? place === state.id : null;
    case "is_owned_by": return by((tag) => state.owner === tag);
    case "is_controlled_by": return by((tag) => controllerOf(state) === tag);
    case "is_owned_and_controlled_by": return by((tag) => state.owner === tag && controllerOf(state) === tag);
    case "is_fully_controlled_by": return by((tag) => isFullyHeldBy(tag, state, world));
    case "has_state_category": return state.category === null ? null : state.category === text;
    case "is_capital": return yes([...world.save.countries.values()].some((country) => country.capital === state.id && country.tag === state.owner));
    case "impassable": return definition ? yes(definition.impassable) : null;
    case "is_core_of": return by((tag) => isCoreOf(tag, definition, world));
    case "is_coastal": return world.coastal ? yes(world.coastal.has(state.id)) : null;
    case "is_on_continent": {
      const continent = world.continentOf?.get(state.id);
      return continent === undefined ? null : continent === text;
    }
  }
  if (isBuilding(key, world)) return measure(state.buildings[key] ?? 0, value);
  return checkScripted(key, value, world, depth, (trigger) => holdsInState(trigger, state.id, world, around, depth + 1));
}

export const coresOf = ({ history }: StateDefinition) => (history?.all("add_core_of") ?? []).map((core) => asText(core));

/** Whose core a state is changes during the game and isn't read from saves.
 * Before that only its own file tells, which need not be all of it. */
function isCoreOf(tag: string, definition: StateDefinition | undefined, world: World): Answer {
  if (world.save.format !== "files" || !definition?.history) return null;
  return coresOf(definition).includes(tag) ? true : null;
}

/** `>1936.1.1` style comparisons. */
function compareDates(now: string | null, test: string): Answer {
  const parts = /^([<>]?)=?(\d+\.\d+\.\d+)(\.\d+)?/.exec(test);
  const today = /^(\d+\.\d+\.\d+)(\.\d+)?/.exec(now ?? "");
  if (!parts || !today) return null;
  // The hour only counts when both have one.
  const hours = Boolean(parts[3] && today[2]);
  const left = dateNumber(hours ? today[0] : today[1])!;
  const right = dateNumber(hours ? parts[2] + parts[3] : parts[2])!;
  if (parts[1] === "<") return left < right;
  if (parts[1] === ">") return left > right;
  return left === right;
}

/** `{ array = global.x value = THIS }` or `{ global.x = THIS }`. */
function isInArray(test: Block, country: SaveCountry, world: World): Answer {
  const { arrays } = world.save;
  const name = test.text("array") ?? test.keys.find((key) => key !== null && key !== "value");
  const value = test.text("array") ? test.text("value") : asText(test.values[0]);
  if (!arrays || !name || value === undefined || !name.startsWith("global.")) return null;
  return arrays.get(name)?.has(/^(this|root)(\.id)?$/i.test(value) ? country.tag : value) ?? false;
}

/** Lists, numbers of the whole world and those the game works out itself
 * (documentation/dynamic_variables_documentation.md): that nobody has set one
 * says nothing. Any other one counts as 0 until it is set, and so do all while
 * the day-one instructions themselves are read. */
const NOT_OURS = new RegExp(
  "[@:^]|^(global\\.|(ai|num|has|days|total|faction|max|army|navy|air|current|highest|owned|controlled|core|manpower|casualties|" +
    "party_popularity|political_power|command_power|fuel|surrender|autonomy)_|" +
    "(manpower|casualties|political_power|command_power|party_popularity|stability|war_support|threat|date|year|capital|subjects|surrender_progress)$)",
  "i",
);
const A_COUNTRY = /^((root|this|prev|from|overlord|faction_leader|owner|controller)(\.|$)|[A-Z][A-Z0-9]{2}$|event_target:)/i;
const SIGNS: Record<string, string> = {
  equals: "=", not_equals: "!=", less_than: "<", less_than_or_equals: "<=", greater_than: ">", greater_than_or_equals: ">=",
};

/** What the game counts itself, where the answer is on the map. */
function countedBy(name: string, country: SaveCountry, { save }: World): number | undefined {
  const count = (fits: (state: SaveState) => boolean) => save.states.filter(fits).length;
  switch (name.toLowerCase()) {
    case "num_owned_states": return count((state) => state.owner === country.tag);
    case "num_controlled_states": return count((state) => controllerOf(state) === country.tag);
    case "num_owned_controlled_states": return count((state) => state.owner === country.tag && controllerOf(state) === country.tag);
  }
  return undefined;
}

/** A number, or what a variable holds; `x?5` is 5 while x isn't set.
 * Undefined: nobody has set it. Null: nobody can tell. */
function variableOf(word: string, country: SaveCountry, world: World, around?: Around): number | null | undefined {
  const [name, otherwise] = word.replace(/^var:/i, "").split("?");
  if (asNumber(name) !== undefined) return asNumber(name);
  if (/^constant:/i.test(name)) return asNumber(world.constants?.get(name.slice("constant:".length))) ?? null;
  const dot = /^global\./i.test(name) ? -1 : name.lastIndexOf(".");
  if (dot > 0) {
    const whose = placeOf(name.slice(0, dot), country.tag, world, around ?? { root: country.tag, prev: null });
    // The country itself may be a copy with other variables.
    const owner = whose === country.tag ? country : typeof whose === "string" ? world.save.countries.get(whose) : undefined;
    return owner ? variableOf(name.slice(dot + 1), owner, world, around) : null;
  }
  const known = country.variables[name] ?? country.variables[name.toLowerCase()] ?? (around && countedBy(name, country, world));
  if (known === undefined && around && world.save.maybeSet?.has(lastName(name))) return null;
  return known ?? asNumber(otherwise) ?? (around && NOT_OURS.test(name) ? null : undefined);
}

/** `{ x > 5 }`, `{ x = other }`, `{ x = 5 compare = less_than }` or `{ var = x
 * value = 5 compare = less_than }`. */
function checkVariable(test: Block, country: SaveCountry, world: World, around?: Around): Answer {
  const [first, raw] = [...test.entries()].find(([key]) => key !== null && !/^(tooltip|compare)$/i.test(key)) ?? [];
  const isLong = test.text("var") !== undefined;
  const name = isLong ? test.text("var") : first;
  const [, short = "=", bare] = COMPARISON.exec(asText(raw) ?? "") ?? [];
  const how = test.text("compare");
  const sign = how !== undefined ? SIGNS[how] : isLong ? "=" : short;
  const asked = isLong ? test.text("value") : bare;
  if (!name || !asked || !sign) return null;
  const left = variableOf(name, country, world, around);
  const right = variableOf(asked, country, world, around);
  const equal = sign === "=" || sign === "!=";
  // Compared with a country: unset is no country, and a save keeps countries
  // as numbers that can't be read back.
  if (typeof right !== "number" && A_COUNTRY.test(asked)) return equal && left === undefined ? sign === "!=" : null;
  if (left === null || right === null) return null;
  const answer = compare(left ?? 0, sign, right ?? 0);
  return sign === "!=" ? !answer : answer;
}
