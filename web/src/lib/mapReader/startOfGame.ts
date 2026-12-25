// The opening situation of a mod, worked out from its files alone. It plays
// the mod's own day-one instructions (history files, then the "on startup"
// ones) and hands back the same shape a save game does, so everything after
// this point treats both alike.
//
// A save made on day one is always the better source: it holds the result
// of every instruction, including the kinds this file steps over.
import { asNumber, asText, Block, type Value } from "./block.ts";
import { holds, lastName, type World } from "./conditions.ts";
import type { Definitions } from "./definitions.ts";
import type { GameFiles } from "./gameFiles.ts";
import { constantsIn } from "./lookups.ts";
import type { SaveCountry, SaveData, SaveFaction, SaveLeader } from "./saveData.ts";
import { DATE, dateNumber, loadGround, startNumber, type Ground, type StateDefinition } from "./states.ts";

export interface StartDate {
  name: string;
  /** YYYY.M.D, with the hour (YYYY.M.D.H) when the mod has more starts that day. */
  date: string;
  isDefault: boolean;
}

/** The start dates the mod's own "new game" screen offers. */
export async function loadStartDates(files: GameFiles, nameOf: (key: string) => string | undefined): Promise<StartDate[]> {
  const dates = new Map<string, StartDate & { day: string }>();
  for (const file of await files.parseFolder("common/bookmarks")) {
    for (const group of file.blocks("bookmarks")) {
      for (const bookmark of group.blocks("bookmark")) {
        const match = /^(\d+\.\d+\.\d+)(\.\d+)?/.exec(bookmark.text("date") ?? "");
        if (!match || dates.has(match[0])) continue;
        const key = bookmark.text("name") ?? "";
        dates.set(match[0], { name: nameOf(key) || key, date: match[0], day: match[1], isDefault: bookmark.text("default") === "yes" });
      }
    }
  }
  const found = [...dates.values()];
  return found.map(({ day, date, ...rest }) => ({ ...rest, date: found.filter((other) => other.day === day).length > 1 ? date : day }));
}

interface CharacterRole {
  /** Meant for an earlier time; leads only when nobody else can. */
  expired: boolean;
  leader: SaveLeader;
  party: string;
}

type Country = SaveCountry & { orders: { land: string[]; navy: string[]; air: string[] }; templates: Map<string, number> };

const TAG = /^[A-Z][A-Z0-9]{2}$/;
const OF_COUNTRY = /^([A-Z][A-Z0-9]{2})\.(.+)$/;
const DEFAULT_DIVISION_MANPOWER = 10000;
const MAX_DEPTH = 12;
/** Research slots of a nation whose file says nothing of them. */
export const BASE_SLOTS = 2;
const FOR_THE_WORLD = new Set(["set_global_flag", "clr_global_flag", "every_country", "every_possible_country"]);
/** What the instructions about variables make of the value before. */
const SUMS: Record<string, (before: number, amount: number) => number> = {
  set_variable: (_, amount) => amount,
  add_to_variable: (before, amount) => before + amount,
  subtract_from_variable: (before, amount) => before - amount,
  multiply_variable: (before, amount) => before * amount,
  divide_variable: (before, amount) => (amount === 0 ? before : before / amount),
};
/** Longer lists than this aren't kept track of. */
const MAX_ITEMS = 300;

/** `add_ideas = X` and `add_ideas = { X Y }` both occur. */
function names(value: Value): string[] {
  return (value instanceof Block ? value.items() : [value]).map((item) => asText(item) ?? "").filter(Boolean);
}

function nested(block: Block): Block[] {
  return block.values.filter((value) => value instanceof Block);
}

function without(block: Block, key: string): Block {
  const rest = new Block();
  for (const [name, value] of block.entries()) if (name !== key) rest.push(name, value);
  return rest;
}

const USUAL_PARTY = "neutrality";

function newCountry(tag: string): Country {
  return {
    tag, originalTag: tag, rulingParty: null, parties: [], ideas: [], dynamicModifiers: [], stability: 0.5, warSupport: 0.5,
    cosmeticTag: null, capital: null, overlord: null, autonomy: null, attacking: false, defending: false, divisions: 0,
    manpower: 0, warships: 0, prideOfTheFleet: false, aircraft: 0, resources: {}, variables: {}, flags: new Set(),
    focusTree: null, focuses: new Set(), currentFocus: null, advisors: [], orders: { land: [], navy: [], air: [] }, templates: new Map(),
  };
}

class Opening {
  readonly countries = new Map<string, Country>();
  /** Conditions the reader could not answer, for the "unsure about" list. */
  readonly unanswered = new Set<string>();
  readonly world: World;
  private readonly defs: Definitions;
  private readonly states: Map<number, StateDefinition>;
  private readonly characters: Map<string, Block>;
  private readonly effects: Map<string, Block>;
  private readonly unitManpower: Map<string, number>;
  private readonly partyOf: Map<string, string>;
  private readonly start: number;
  /** Variables that belong to the whole world, under "global.x". */
  readonly globals: Record<string, number> = {};
  /** And to a character, such as "monarch" in Kaiserreich. */
  private readonly notes = new Map<string, Record<string, number>>();
  /** Faction template → what a faction made from it is called. */
  private readonly factionNames: Map<string, string>;
  /** Variables and flags that skipped script may set. */
  readonly maybeSet = new Set<string>();
  private readonly skipped = new Set<Block>();
  /** Asked to join a faction whose leader's own file comes later. */
  private readonly joining: { leader: string; tag: string }[] = [];
  private root: Country | null = null;
  private prev: Country | null = null;

  constructor(
    save: SaveData,
    defs: Definitions,
    states: Map<number, StateDefinition>,
    sources: {
      characters: Map<string, Block>;
      effects: Map<string, Block>;
      unitManpower: Map<string, number>;
      partyOf: Map<string, string>;
      ground: Ground;
      constants: Map<string, string>;
      factionNames: Map<string, string>;
    },
  ) {
    this.world = { save, defs, ...sources.ground, constants: sources.constants };
    this.defs = defs;
    this.states = states;
    this.characters = sources.characters;
    this.effects = sources.effects;
    this.unitManpower = sources.unitManpower;
    this.partyOf = sources.partyOf;
    this.factionNames = sources.factionNames;
    this.start = startNumber(save.date);
  }

  country(tag: string): Country {
    let country = this.countries.get(tag);
    if (!country) {
      country = newCountry(tag);
      country.stability = this.defs.rules.defaultStability;
      country.warSupport = this.defs.rules.defaultWarSupport;
      this.countries.set(tag, country);
    }
    return country;
  }

  /** Everything one file says, for the country it is about, or for a state
   * and the country that owns it. */
  runFile(effects: Block, country: Country, state?: number): void {
    this.root = country;
    if (state === undefined) this.run(effects, country);
    else this.runForState(state, effects, country);
  }

  /** Go on with another country, which can call this one PREV. */
  private runFor(other: Country, effects: Block, from: Country, depth: number): void {
    const before = this.prev;
    this.prev = from;
    this.run(effects, other, depth + 1);
    this.prev = before;
  }

  run(effects: Block, country: Country, depth = 0): void {
    this.walk(effects, country, depth, (key, value) => this.apply(key, key.toLowerCase(), value, country, depth));
  }

  /** Go through a list of instructions, following only the branches of
   * if / else_if / else and the dated blocks that count on day one. */
  private walk(effects: Block, country: Country, depth: number, act: (key: string, value: Value) => void): void {
    if (depth > MAX_DEPTH) return;
    // Whether a branch of the current if chain was taken; null before any
    // `if`. An `else` may also sit inside its own `if`, at the end.
    let taken: boolean | null = null;
    for (const [key, value] of effects.entries()) {
      if (key === null) continue;
      const lower = key.toLowerCase();
      if (lower === "if") {
        taken = value instanceof Block && this.branch(value, country, depth, act);
      } else if (lower === "else_if" || lower === "else") {
        if (taken !== false || !(value instanceof Block)) continue;
        if (lower === "else") this.walk(value, country, depth + 1, act);
        taken = lower === "else" || this.branch(value, country, depth, act);
      } else if (DATE.test(key)) {
        if (value instanceof Block && dateNumber(key)! <= this.start) this.walk(value, country, depth + 1, act);
      } else act(key, value);
    }
  }

  private branch(block: Block, country: Country, depth: number, act: (key: string, value: Value) => void): boolean {
    const limit = block.block("limit") ?? block.block("LIMIT");
    if (!limit || this.isTrue(limit, country, block)) {
      this.walk(without(block, "limit"), country, depth + 1, act);
      return true;
    }
    for (const [key, value] of block.entries()) {
      const lower = key?.toLowerCase();
      if (lower === "if") break;
      if (!(value instanceof Block)) continue;
      if (lower === "else_if" && this.branch(value, country, depth + 1, act)) return true;
      if (lower === "else") {
        this.walk(value, country, depth + 1, act);
        return true;
      }
    }
    return false;
  }

  /** `then`: what stays undone when the answer isn't known. */
  private isTrue(limit: Block, country: Country, then: Block): boolean {
    const answer = holds(limit, country, this.world);
    if (answer === null) {
      for (const key of limit.keys) if (key) this.unanswered.add(key);
      this.skip(then);
    }
    return answer === true;
  }

  /** Notes what script that isn't followed would have set. */
  private skip(effects: Block): void {
    if (this.skipped.has(effects)) return;
    this.skipped.add(effects);
    for (const [key, value] of effects.entries()) {
      const inside = value instanceof Block ? value : null;
      const lower = key?.toLowerCase() ?? "";
      if (/^set_(country|global)_flag$/.test(lower)) this.maybeSet.add(lastName(inside?.text("flag") ?? asText(value) ?? ""));
      else if (/^(set|add_to|subtract_from|multiply|divide|clamp|round)_variable(_to_random)?$/.test(lower)) {
        const first = inside?.keys.find((name) => name !== null && name.toLowerCase() !== "tooltip");
        this.maybeSet.add(lastName(inside?.text("var") ?? first ?? asText(value) ?? ""));
      } else if (inside && lower !== "limit") this.skip(inside);
      else if (asText(value) === "yes" && this.effects.has(key!)) this.skip(this.effects.get(key!)!);
    }
  }

  private apply(key: string, lower: string, value: Value, country: Country, depth: number): void {
    const inside = value instanceof Block ? value : null;
    const text = asText(value) ?? "";
    switch (lower) {
      case "hidden_effect":
      case "this":
      case "from":
        if (inside) this.run(inside, country, depth + 1);
        return;
      case "root":
      case "prev":
        if (inside) this.runFor((lower === "root" ? this.root : this.prev) ?? country, inside, country, depth);
        return;
      case "create_faction": this.found(country.tag, inside?.text("name") ?? text); return;
      case "create_faction_from_template": {
        const template = inside?.text("template") ?? text;
        this.found(country.tag, inside?.text("name") ?? this.factionNames.get(template) ?? template);
        return;
      }
      case "add_to_faction": this.join(this.tagOf(text, country), country.tag); return;
      case "remove_from_faction": this.leave(this.tagOf(text, country)); return;
      case "leave_faction": this.leave(country.tag); return;
      case "dismantle_faction": this.factions = this.factions.filter(({ members }) => !members.includes(country.tag)); return;
      case "capital": country.capital = asNumber(value) ?? country.capital; return;
      case "set_research_slots": country.researchSlots = this.number(value, country); return;
      case "add_research_slot": country.researchSlots = (country.researchSlots ?? BASE_SLOTS) + this.number(value, country); return;
      case "set_stability": country.stability = this.number(value, country); return;
      case "set_war_support": country.warSupport = this.number(value, country); return;
      case "add_stability": country.stability += this.number(value, country); return;
      case "add_war_support": country.warSupport += this.number(value, country); return;
      case "set_politics": {
        if (!inside) return;
        country.rulingParty = inside.text("ruling_party") ?? country.rulingParty;
        // Older mods list the party shares here.
        for (const [party, facts] of inside.block("parties")?.entries() ?? []) {
          if (party !== null && facts instanceof Block) this.party(country, party).popularity = this.number(facts.get("popularity"), country);
        }
        return;
      }
      case "set_popularities":
        // Parties it doesn't name are left with nothing.
        if (inside) for (const party of country.parties) party.popularity = 0;
        for (const [party, share] of inside?.entries() ?? []) {
          if (party !== null) this.party(country, party).popularity = this.number(share, country);
        }
        return;
      case "add_popularity": {
        const party = inside?.text("ideology");
        if (!inside || !party) return;
        // What one wins the others lose, each by its size.
        const grown = this.party(country, party);
        const others = country.parties.filter((other) => other !== grown);
        const before = others.reduce((sum, { popularity }) => sum + popularity, 0);
        grown.popularity = Math.min(100, Math.max(0, grown.popularity + this.number(inside.get("popularity"), country) * 100));
        if (before > 0) for (const other of others) other.popularity *= (100 - grown.popularity) / before;
        return;
      }
      case "set_party_name": {
        const party = inside?.text("ideology");
        if (inside && party) {
          this.party(country, party).name = inside.text("name") ?? null;
          this.party(country, party).longName = inside.text("long_name") ?? null;
        }
        return;
      }
      case "add_ideas":
        for (const idea of names(value)) this.addIdea(country, idea);
        return;
      case "add_timed_idea": if (inside) this.addIdea(country, inside.text("idea") ?? ""); return;
      case "remove_ideas": {
        const gone = new Set(names(value).map((idea) => this.defs.ideas.named(idea)));
        country.ideas = country.ideas.filter((idea) => !gone.has(idea));
        return;
      }
      case "swap_ideas":
        country.ideas = country.ideas.filter((idea) => idea !== this.defs.ideas.named(inside?.text("remove_idea") ?? ""));
        this.addIdea(country, inside?.text("add_idea") ?? "");
        return;
      case "activate_advisor": this.hire(country, text); return;
      case "add_dynamic_modifier": {
        const modifier = this.defs.dynamicModifiers.named(inside?.text("modifier") ?? "");
        if (modifier && !inside?.get("scope") && !country.dynamicModifiers.some((entry) => entry.key === modifier)) {
          country.dynamicModifiers.push({ key: modifier, values: [], enabled: true });
        }
        return;
      }
      case "remove_dynamic_modifier":
        country.dynamicModifiers = country.dynamicModifiers.filter((entry) => entry.key !== this.defs.dynamicModifiers.named(inside?.text("modifier") ?? text));
        return;
      case "recruit_character": this.recruit(country, text, false); return;
      case "promote_character": this.recruit(country, inside?.text("character") ?? text, true, inside?.text("ideology")); return;
      case "retire_character":
        for (const party of country.parties) if (party.leader?.token === text) party.leader = null;
        return;
      case "add_country_leader_trait":
      case "remove_country_leader_trait": {
        const leader = country.parties.find((party) => party.key === country.rulingParty)?.leader;
        const trait = inside?.text("trait") ?? text;
        if (!leader || !trait) return;
        leader.traits = leader.traits.filter((known) => known !== trait);
        if (lower === "add_country_leader_trait") leader.traits.push(trait);
        return;
      }
      case "create_country_leader": if (inside) this.createLeader(country, inside); return;
      case "set_variable":
      case "add_to_variable":
      case "subtract_from_variable":
      case "multiply_variable":
      case "divide_variable": {
        if (!inside) return;
        const name = inside.text("var") ?? inside.keys[0];
        const value = inside.get("value") ?? inside.values[0];
        const amount = this.number(value, country);
        if (!name) return;
        const [variables, own] = this.variableAt(name, country);
        // What it is worked out from isn't known: the number the nation's own file gives is nearer than 0.
        if (variables[own] !== undefined && !this.isKnown(value, country)) return;
        variables[own] = SUMS[lower](variables[own] ?? 0, amount);
        // Modifiers ask for it by the name that is written here.
        country.variables[name] = variables[own];
        return;
      }
      case "clear_variable": {
        const [variables, own] = this.variableAt(text, country);
        delete variables[own];
        delete country.variables[text];
        return;
      }
      case "resize_array": {
        // `{ x = 6 }` or `{ array = x value = 1 size = 6 }`
        const array = inside?.text("array") ?? inside?.keys[0];
        const size = Math.min(this.number(inside?.get("size") ?? inside?.values[0], country), MAX_ITEMS);
        for (let i = 0; array && i < size; i++) country.variables[`${array}^${i}`] ??= this.number(inside?.get("value"), country);
        return;
      }
      case "set_country_flag": country.flags.add(inside?.text("flag") ?? text); return;
      case "clr_country_flag": country.flags.delete(text); return;
      case "set_global_flag": this.world.save.globalFlags.add(inside?.text("flag") ?? text); return;
      case "clr_global_flag": this.world.save.globalFlags.delete(text); return;
      case "add_to_array":
      case "remove_from_array": {
        const named = inside?.text("array");
        const name = named ?? inside?.keys[0];
        const item = asText(named ? inside?.get("value") : inside?.values[0]) ?? "THIS";
        if (!name?.startsWith("global.")) return;
        const { arrays } = this.world.save;
        const list = arrays?.get(name) ?? new Set<string>();
        const member = /^(this|root)(\.id)?$/i.test(item) ? country.tag : item;
        if (lower === "add_to_array") list.add(member);
        else list.delete(member);
        arrays?.set(name, list);
        return;
      }
      case "complete_national_focus": country.focuses.add(text); return;
      case "load_focus_tree": country.focusTree = inside?.text("tree") ?? (text || null); return;
      case "set_cosmetic_tag": country.cosmeticTag = text || null; return;
      case "drop_cosmetic_tag": country.cosmeticTag = null; return;
      case "set_autonomy": {
        const target = inside?.text("target");
        if (target) this.subject(target, country.tag, inside?.text("autonomous_state") ?? inside?.text("autonomy_state") ?? null);
        return;
      }
      case "puppet": this.subject(inside?.text("target") ?? text, country.tag, "autonomy_puppet"); return;
      case "end_puppet": this.subject(inside?.text("target") ?? text, null, null); return;
      case "oob":
      case "set_oob": country.orders.land = [text]; return;
      case "load_oob": country.orders.land.push(text); return;
      case "set_naval_oob": country.orders.navy = [text]; return;
      case "set_air_oob": country.orders.air = [text]; return;
      case "division_template": if (inside) this.addTemplate(country, inside); return;
      case "transfer_state": this.giveState(this.number(value, country), country.tag); return;
      case "annex_country": {
        const target = inside?.text("target");
        for (const state of this.states.values()) if (state.owner === target) this.giveState(state.id, country.tag);
        return;
      }
      case "declare_war_on": {
        const target = inside?.text("target");
        if (target) {
          country.attacking = true;
          this.country(target).defending = true;
        }
        return;
      }
      case "every_country":
      case "every_other_country":
      case "every_possible_country":
        if (!inside) return;
        for (const other of [...this.countries.values()]) {
          if (lower === "every_other_country" && other === country) continue;
          if (lower !== "every_possible_country" && !this.ownsLand(other.tag)) continue;
          const limit = inside.block("limit");
          if (!limit || this.isTrue(limit, other, inside)) this.runFor(other, without(inside, "limit"), country, depth);
        }
        return;
    }
    if (!inside) {
      const scripted = text === "yes" ? this.effects.get(key) : undefined;
      if (scripted) this.run(scripted, country, depth + 1);
      return;
    }
    if (TAG.test(key)) {
      this.runFor(this.country(key), inside, country, depth);
    } else if (/^\d+$/.test(key)) {
      this.runForState(Number(key), inside, country, depth + 1);
    } else if (this.characters.has(key.toLowerCase())) {
      this.runForCharacter(key.toLowerCase(), inside, country, depth + 1);
      const traits = inside.block("add_country_leader_trait") ?? inside.all("add_country_leader_trait");
      const added = traits instanceof Block ? [traits.text("trait") ?? ""] : traits.map((trait) => asText(trait) ?? "");
      const leader = country.parties.find((party) => party.leader?.token === key)?.leader;
      if (leader) leader.traits.push(...added.filter(Boolean));
    } else this.skip(inside);
  }

  runForState(id: number, effects: Block, country: Country, depth = 0): void {
    const state = this.states.get(id);
    if (!state) return;
    this.walk(effects, country, depth, (key, value) => {
      const inside = value instanceof Block ? value : null;
      const lower = key.toLowerCase();
      if (lower === "transfer_state_to" || lower === "set_state_owner_to") this.giveState(id, asText(value) ?? "");
      else if (lower === "owner" && inside) {
        if (state.owner) this.run(inside, this.country(state.owner), depth + 1);
      } else if ((lower === "add_building_construction" || lower === "set_building_level") && inside) {
        const building = inside.text("type");
        const level = this.number(inside.get("level"), country);
        if (building) state.buildings[building] = lower === "set_building_level" ? level : (state.buildings[building] ?? 0) + level;
      } else if (lower === "add_resource" && inside) {
        const resource = inside.text("type");
        if (resource) state.resources[resource] = (state.resources[resource] ?? 0) + this.number(inside.get("amount"), country);
      } else if (TAG.test(key) && inside) {
        // `NXM = { transfer_state = PREV }`: "the place we came from".
        if (/^(prev|root|this)$/i.test(inside.text("transfer_state") ?? "")) this.giveState(id, key);
        this.run(without(inside, "transfer_state"), this.country(key), depth + 1);
      } else if (lower === "hidden_effect" && inside) this.runForState(id, inside, country, depth + 1);
      // Old World Blues does all it does for the whole world inside state 1.
      else if (FOR_THE_WORLD.has(lower)) this.apply(key, lower, value, country, depth);
      else if (inside) this.skip(inside);
    });
  }

  private number(value: Value | undefined, country: Country): number {
    const text = asText(value) ?? "";
    if (/^constant:/i.test(text)) return asNumber(this.world.constants?.get(text.slice("constant:".length))) ?? 0;
    if (/^global\.ideology_groups\^num$/i.test(text)) return this.defs.ideologies.size;
    const [variables, own] = this.variableAt(text, country);
    return asNumber(value) ?? variables[own] ?? 0;
  }

  /** Whether `number` really knows it, and doesn't just say 0. */
  private isKnown(value: Value | undefined, country: Country): boolean {
    const text = asText(value);
    if (text === undefined) return false;
    const [variables, own] = this.variableAt(text, country);
    return asNumber(text) !== undefined || variables[own] !== undefined || /^constant:|^global\.ideology_groups\^num$/i.test(text);
  }

  /** Whose variable a name means, and its name there: `BEL.x` is Belgium's. */
  private variableAt(name: string, country: Country): [variables: Record<string, number>, own: string] {
    const word = name.replace(/^var:/i, "").replace(/^((root|this)[.:])+/i, "");
    if (/^global\./i.test(word)) return [this.globals, word];
    const [, tag, own] = OF_COUNTRY.exec(word) ?? [];
    return tag ? [this.country(tag).variables, own] : [country.variables, word];
  }

  private get factions(): SaveFaction[] {
    return this.world.save.factions;
  }

  private set factions(factions: SaveFaction[]) {
    this.world.save.factions = factions;
  }

  private tagOf(word: string, country: Country): string | null {
    const lower = word.toLowerCase();
    if (lower === "this") return country.tag;
    if (lower === "root") return this.root?.tag ?? null;
    if (lower === "prev") return this.prev?.tag ?? null;
    return TAG.test(word) ? word : null;
  }

  private leave(tag: string | null): void {
    for (const faction of this.factions) faction.members = faction.members.filter((member) => member !== tag);
    this.factions = this.factions.filter(({ members }) => members.length > 0);
  }

  /** The leader is the first member. */
  private found(leader: string, name: string): void {
    this.leave(leader);
    this.factions.push({ name, members: [leader] });
    for (const { leader: asked, tag } of this.joining) if (asked === leader) this.join(tag, leader);
  }

  private join(tag: string | null, inviter: string): void {
    if (tag === null) return;
    const faction = this.factions.find(({ members }) => members.includes(inviter));
    if (!faction) this.joining.push({ leader: inviter, tag });
    else if (!faction.members.includes(tag)) {
      this.leave(tag);
      faction.members.push(tag);
    }
  }

  /** Subjects belong to the faction of their overlord. */
  bringSubjects(): void {
    for (let depth = 0; depth < 3; depth++) {
      for (const { tag, overlord } of this.countries.values()) {
        if (overlord && !this.factions.some(({ members }) => members.includes(tag)) && this.factions.some(({ members }) => members.includes(overlord))) this.join(tag, overlord);
      }
    }
  }

  ownsLand(tag: string): boolean {
    for (const state of this.states.values()) if (state.owner === tag) return true;
    return false;
  }

  /** Of what is done with a character, the variables it is given. */
  private runForCharacter(token: string, effects: Block, country: Country, depth: number): void {
    this.walk(effects, country, depth, (key, value) => {
      const scripted = asText(value) === "yes" ? this.effects.get(key) : undefined;
      if (scripted) return this.runForCharacter(token, scripted, country, depth + 1);
      if (key.toLowerCase() !== "set_variable" || !(value instanceof Block)) return;
      const name = value.text("var") ?? value.keys[0];
      if (name) this.notes.set(token, { ...this.notes.get(token), [name]: this.number(value.get("value") ?? value.values[0], country) });
    });
  }

  /** Until the game runs, an idea stands in for a dynamic modifier of the same
   * name. Both together would show, and count, twice. */
  dropStandIns(country: Country): void {
    const { ideas, dynamicModifiers, spiritCategories, loc } = this.defs;
    const nameOf = (id: string, block: Block | undefined) => loc.get(block?.text("name")) ?? loc.get(id);
    // One without an icon is never shown, so nothing stands in for it.
    const shown = country.dynamicModifiers.filter(({ key, enabled }) => enabled && dynamicModifiers.get(key)?.get("icon") !== undefined);
    const real = new Set(shown.map(({ key }) => nameOf(key, dynamicModifiers.get(key))));
    country.ideas = country.ideas.filter((id) => {
      const idea = ideas.get(id);
      const name = nameOf(id, idea?.block);
      return !idea || !name || !spiritCategories.has(idea.category) || !real.has(name);
    });
  }

  /** Every country can ask about the variables of the world and, under
   * "country_leader:x", about those of its leader. */
  addShared(country: Country): void {
    Object.assign(country.variables, this.globals);
    const leader = country.parties.find((party) => party.key === country.rulingParty)?.leader;
    if (!leader) return;
    const own = this.notes.get(leader.token?.toLowerCase() ?? "");
    for (const name of new Set([...this.notes.values()].flatMap(Object.keys))) country.variables[`country_leader:${name}`] ??= own?.[name] ?? 0;
  }

  private giveState(id: number, tag: string): void {
    const state = this.states.get(id);
    if (state && TAG.test(tag)) state.owner = tag;
  }

  private subject(tag: string, overlord: string | null, autonomy: string | null): void {
    if (!TAG.test(tag)) return;
    const free = autonomy === "autonomy_free";
    const country = this.country(tag);
    country.overlord = free ? null : overlord;
    country.autonomy = free ? null : autonomy;
  }

  private party(country: Country, key: string) {
    let party = country.parties.find((entry) => entry.key === key);
    if (!party) {
      party = { key, popularity: 0, name: null, longName: null, leader: null };
      country.parties.push(party);
    }
    return party;
  }

  addIdea(country: Country, name: string): void {
    const id = this.defs.ideas.named(name);
    if (!id || country.ideas.includes(id)) return;
    // Older history files hire an advisor by adding them like a spirit.
    if (!this.defs.ideas.has(id) && this.hire(country, id)) return;
    const category = this.defs.ideas.get(id)?.category;
    if (category && this.defs.onePerNation.has(category)) {
      country.ideas = country.ideas.filter((idea) => this.defs.ideas.get(idea)?.category !== category);
    }
    country.ideas.push(id);
  }

  private hire(country: Country, token: string): boolean {
    const traits = this.advisorTraits.get(token);
    if (!traits) return false;
    if (!country.advisors.some((advisor) => advisor.token === token)) country.advisors.push({ token, traits });
    return true;
  }

  /** Laws every country starts with unless its history file says otherwise. */
  addDefaultLaws(country: Country): void {
    for (const idea of this.defs.ideas.values()) {
      if (!this.defs.lawCategories.has(idea.category) || idea.block.text("default") !== "yes") continue;
      const allowed = idea.block.block("allowed");
      if (!allowed || holds(allowed, country, this.world) !== false) this.addIdea(country, idea.id);
    }
  }

  /** Leaders whose time was over before the start date. */
  private readonly stale = new Set<SaveLeader>();
  private readonly advisorTraits = new Map<string, string[]>();

  indexAdvisors(): void {
    for (const [token, character] of this.characters) {
      for (const version of versions(character)) {
        for (const advisor of version.blocks("advisor")) {
          const name = advisor.text("idea_token") ?? token;
          if (!this.advisorTraits.has(name)) this.advisorTraits.set(name, names(advisor.block("traits") ?? new Block()));
        }
      }
    }
  }

  /** The parties a character can lead right now. */
  private rolesOf(token: string, country: Country): CharacterRole[] {
    const character = this.characters.get(token.toLowerCase());
    if (!character) return [];
    const roles: CharacterRole[] = [];
    for (const version of versions(character)) {
      const allowed = version === character ? undefined : version.block("allowed");
      if (allowed && holds(allowed, country, this.world) === false) continue;
      const portraits = version.block("portraits");
      const pictures = ["large", "small"].flatMap((size) => ["civilian", "army", "navy"].map((kind) => portraits?.block(kind)?.text(size)));
      const portrait = pictures.find(Boolean) ?? null;
      for (const role of version.blocks("country_leader")) {
        const ideology = role.text("ideology");
        const party = ideology && this.partyOf.get(ideology);
        if (!party) continue;
        roles.push({
          party,
          expired: this.isExpired(role),
          leader: { token, name: version.text("name") ?? token, portrait, ideology, traits: names(role.block("traits") ?? new Block()) },
        });
      }
      break;
    }
    return roles;
  }

  /** The first leader recruited for a party leads it, until another one is
   * promoted over them. */
  private recruit(country: Country, token: string, promote: boolean, ideology?: string): void {
    for (const { leader, party: key, expired } of this.rolesOf(token, country)) {
      if (promote && ideology && leader.ideology !== ideology && key !== ideology) continue;
      const party = this.party(country, key);
      if (promote || !party.leader || (this.stale.has(party.leader) && !expired)) party.leader = leader;
      if (expired) this.stale.add(leader);
    }
  }

  private createLeader(country: Country, block: Block): void {
    const ideology = block.text("ideology");
    const key = ideology && this.partyOf.get(ideology);
    if (!ideology || !key) return;
    const party = this.party(country, key);
    const expired = this.isExpired(block);
    if (expired && party.leader && !this.stale.has(party.leader)) return;
    party.leader = {
      token: null,
      name: block.text("name") ?? "",
      portrait: block.text("picture") ?? null,
      ideology,
      traits: names(block.block("traits") ?? new Block()),
    };
    if (expired) this.stale.add(party.leader);
  }

  /** Many mods write `expire = "1.1.1.1"` to mean never. */
  private isExpired(role: Block): boolean {
    const expires = dateNumber(role.text("expire"));
    return expires !== null && expires > 1000_0000 && expires <= this.start;
  }

  addTemplate(country: Country, template: Block): void {
    let manpower = 0;
    for (const section of ["regiments", "support"]) {
      for (const [unit] of template.block(section)?.entries() ?? []) manpower += this.unitManpower.get(unit ?? "") ?? 0;
    }
    if (manpower > 0) country.templates.set(template.text("name") ?? "", manpower);
  }

  addOrders(country: Country, orders: Block): void {
    for (const template of orders.blocks("division_template")) this.addTemplate(country, template);
    const visit = (block: Block) => {
      for (const [key, value] of block.entries()) {
        if (!(value instanceof Block)) continue;
        const lower = key?.toLowerCase();
        if (lower === "division") {
          country.divisions++;
          const factor = value.number("start_manpower_factor") ?? 1;
          const size = country.templates.get(value.text("division_template") ?? "") ?? DEFAULT_DIVISION_MANPOWER;
          country.manpower += Math.round(size * (factor > 0 ? factor : 1));
        } else if (lower === "ship") {
          country.warships++;
          if (value.text("pride_of_the_fleet") === "yes") country.prideOfTheFleet = true;
        } else if (lower === "air_wings") {
          for (const base of nested(value)) for (const wing of nested(base)) country.aircraft += wing.number("amount") ?? 0;
        } else if (lower !== "division_template" && lower !== "instant_effect") visit(value);
      }
    };
    visit(orders);
  }
}

/** A character file can hold several versions of one person, each with its
 * own conditions; everyone else has just the one. */
function* versions(character: Block): IterableIterator<Block> {
  const instances = character.blocks("instance");
  if (instances.length === 0) yield character;
  else yield* instances;
}

/** Resource totals: what lies in the ground, more with infrastructure, plus
 * the country's own bonuses. */
function countResources(country: Country, states: Iterable<StateDefinition>, defs: Definitions): Record<string, number> {
  let bonus = 0;
  for (const idea of country.ideas) bonus += asNumber(defs.ideas.get(idea)?.block.block("modifier")?.get("local_resources_factor")) ?? 0;
  const totals: Record<string, number> = {};
  for (const state of states) {
    if (state.owner !== country.tag) continue;
    const factor = 1 + defs.rules.infrastructureResources * (state.buildings.infrastructure ?? 0) + bonus;
    for (const [resource, amount] of Object.entries(state.resources)) totals[resource] = (totals[resource] ?? 0) + amount * factor;
    totals.rubber = (totals.rubber ?? 0) + (state.buildings.synthetic_refinery ?? 0);
  }
  return totals;
}

/** The world as it stands on `date`, before anyone presses play. `states` is
 * brought up to date with every hand-over the mod makes at the start. */
export async function readStartOfGame(
  files: GameFiles,
  defs: Definitions,
  states: Map<number, StateDefinition>,
  date: string,
): Promise<{ save: SaveData; unanswered: string[] }> {
  const historyPaths = files.inLoadOrder(files.list("history/countries", ".txt"));
  const [histories, generalFiles, characterFiles, effectFiles, ideologyFiles, unitFiles, startupFiles, constantFiles, factionFiles] = await Promise.all([
    Promise.all(historyPaths.map((path) => files.parseFile(path))),
    files.parseFolder("history/general"),
    files.parseFolder("common/characters"),
    files.parseFolder("common/scripted_effects"),
    files.parseFolder("common/ideologies"),
    files.parseFolder("common/units", { sub_units: { "*": { manpower: true } } }),
    files.parseFolder("common/on_actions", { on_actions: { on_startup: true } }),
    files.parseFolder("common/script_constants"),
    files.parseFolder("common/factions/templates", { "*": { name: true } }),
  ]);
  const factionNames = new Map<string, string>();
  for (const file of factionFiles) {
    for (const [template, block] of file.entries()) if (template && block instanceof Block) factionNames.set(template, block.text("name") ?? template);
  }
  const partyOf = new Map<string, string>();
  for (const file of ideologyFiles) {
    for (const [party, block] of file.block("ideologies")?.entries() ?? []) {
      if (party === null || !(block instanceof Block)) continue;
      partyOf.set(party, party);
      for (const type of block.block("types")?.keys ?? []) if (type) partyOf.set(type, party);
    }
  }
  const characters = new Map<string, Block>();
  for (const file of characterFiles) {
    for (const group of file.blocks("characters")) {
      for (const [token, block] of group.entries()) if (token !== null && block instanceof Block) characters.set(token.toLowerCase(), block);
    }
  }
  const effects = new Map<string, Block>();
  for (const file of effectFiles) for (const [name, block] of file.entries()) if (name && block instanceof Block) effects.set(name, block);
  const unitManpower = new Map<string, number>();
  for (const file of unitFiles) {
    for (const group of file.blocks("sub_units")) {
      for (const [unit, block] of group.entries()) {
        const manpower = block instanceof Block ? block.number("manpower") : undefined;
        if (unit !== null && manpower !== undefined) unitManpower.set(unit, manpower);
      }
    }
  }

  const save: SaveData = {
    format: "files", version: null, date, player: null, mods: files.mods.map((mod) => mod.name), states: [],
    countries: new Map(), factions: [], landmarks: [], gameRules: {}, globalFlags: new Set(), arrays: new Map(), tension: 0,
  };
  const opening = new Opening(save, defs, states, {
    characters,
    effects,
    unitManpower,
    partyOf,
    ground: await loadGround(files, states),
    constants: constantsIn(constantFiles),
    factionNames,
  });
  save.countries = opening.countries;
  opening.indexAdvisors();

  // The first three letters of a history file's name say whose it is.
  const tagOf = (path: string) => path.slice(path.lastIndexOf("/") + 1).slice(0, 3).toUpperCase();
  for (const path of historyPaths) {
    opening.addDefaultLaws(opening.country(tagOf(path)));
  }
  for (const [index, history] of histories.entries()) if (history) opening.runFile(history, opening.country(tagOf(historyPaths[index])));
  // Nobody in particular: these instructions name the countries they mean.
  const nobody = newCountry("---");
  for (const general of generalFiles) opening.runFile(general, nobody);
  for (const state of states.values()) {
    if (state.history && state.owner) opening.runFile(state.history, opening.country(state.owner), state.id);
  }
  for (const file of startupFiles) {
    for (const actions of file.blocks("on_actions")) {
      for (const startup of actions.blocks("on_startup")) for (const effect of startup.blocks("effect")) opening.runFile(effect, nobody);
    }
  }

  const owners = new Set([...states.values()].map((state) => state.owner));
  for (const tag of owners) if (tag) opening.country(tag);
  for (const [tag, country] of opening.countries) {
    if (!owners.has(tag)) {
      opening.countries.delete(tag);
      continue;
    }
    // As the game has it for a history file that names no ruling party.
    if (country.rulingParty === null && defs.ideologies.has(USUAL_PARTY)) country.rulingParty = USUAL_PARTY;
    for (const name of [...country.orders.land, ...country.orders.navy, ...country.orders.air]) {
      const orders = name ? await files.parseFile(`history/units/${name}.txt`) : null;
      if (orders) opening.addOrders(country, orders);
    }
    country.resources = countResources(country, states.values(), defs);
    opening.dropStandIns(country);
    opening.addShared(country);
  }
  opening.bringSubjects();
  for (const faction of save.factions) faction.members = faction.members.filter((tag) => opening.countries.has(tag));
  save.factions = save.factions.filter(({ members }) => members.length > 0);
  save.states = [...states.values()].map((state) => ({
    id: state.id, owner: state.owner, occupier: null, name: null, category: state.category, buildings: state.buildings,
  }));
  for (const state of states.values()) {
    for (const landmark of state.landmarks) save.landmarks.push({ ...landmark, holder: null });
  }
  save.maybeSet = opening.maybeSet;
  return { save, unanswered: [...opening.unanswered].sort() };
}
