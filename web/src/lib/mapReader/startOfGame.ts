// The opening situation of a mod, worked out from its files alone. It plays
// the mod's own day-one instructions (history files, then the "on startup"
// ones) and hands back the same shape a save game does, so everything after
// this point treats both alike.
//
// A save made on day one is always the better source: it holds the result
// of every instruction, including the kinds this file steps over.
import { asNumber, asText, Block, type Value } from "./block.ts";
import { holds, type World } from "./conditions.ts";
import type { Definitions } from "./definitions.ts";
import type { GameFiles } from "./gameFiles.ts";
import type { SaveCountry, SaveData, SaveLeader } from "./saveData.ts";
import type { StateDefinition } from "./states.ts";

export interface StartDate {
  name: string;
  /** YYYY.M.D */
  date: string;
  isDefault: boolean;
}

/** The start dates the mod's own "new game" screen offers. */
export async function loadStartDates(files: GameFiles, nameOf: (key: string) => string | undefined): Promise<StartDate[]> {
  const dates = new Map<string, StartDate>();
  for (const file of await files.parseFolder("common/bookmarks")) {
    for (const group of file.blocks("bookmarks")) {
      for (const bookmark of group.blocks("bookmark")) {
        const match = /^(\d+\.\d+\.\d+)/.exec(bookmark.text("date") ?? "");
        if (!match || dates.has(match[1])) continue;
        const key = bookmark.text("name") ?? "";
        dates.set(match[1], { name: nameOf(key) || key, date: match[1], isDefault: bookmark.text("default") === "yes" });
      }
    }
  }
  return [...dates.values()];
}

interface CharacterRole {
  /** Meant for an earlier time; leads only when nobody else can. */
  expired: boolean;
  leader: SaveLeader;
  party: string;
}

type Country = SaveCountry & { orders: { land: string[]; navy: string[]; air: string[] }; templates: Map<string, number> };

const TAG = /^[A-Z][A-Z0-9]{2}$/;
const DATE = /^(\d+)\.(\d+)\.(\d+)/;
const DEFAULT_DIVISION_MANPOWER = 10000;
const MAX_DEPTH = 12;

const dateNumber = (text: string | undefined): number | null => {
  const match = DATE.exec(text ?? "");
  return match ? Number(match[1]) * 10000 + Number(match[2]) * 100 + Number(match[3]) : null;
};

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

function newCountry(tag: string): Country {
  return {
    tag, originalTag: tag, rulingParty: null, parties: [], ideas: [], dynamicModifiers: [], stability: 0.5, warSupport: 0.5,
    cosmeticTag: null, capital: null, overlord: null, autonomy: null, attacking: false, defending: false, divisions: 0,
    manpower: 0, warships: 0, prideOfTheFleet: false, aircraft: 0, resources: {}, variables: {}, flags: new Set(),
    focuses: new Set(), advisors: [], orders: { land: [], navy: [], air: [] }, templates: new Map(),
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

  constructor(
    save: SaveData,
    defs: Definitions,
    states: Map<number, StateDefinition>,
    sources: {
      characters: Map<string, Block>;
      effects: Map<string, Block>;
      unitManpower: Map<string, number>;
      partyOf: Map<string, string>;
      continentOf: Map<number, string>;
    },
  ) {
    this.world = { save, defs, continentOf: sources.continentOf };
    this.defs = defs;
    this.states = states;
    this.characters = sources.characters;
    this.effects = sources.effects;
    this.unitManpower = sources.unitManpower;
    this.partyOf = sources.partyOf;
    this.start = dateNumber(save.date ?? "") ?? 19360101;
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
    if (!limit || this.isTrue(limit, country)) {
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

  private isTrue(limit: Block, country: Country): boolean {
    const answer = holds(limit, country, this.world);
    if (answer === null) for (const key of limit.keys) if (key) this.unanswered.add(key);
    return answer === true;
  }

  private apply(key: string, lower: string, value: Value, country: Country, depth: number): void {
    const inside = value instanceof Block ? value : null;
    const text = asText(value) ?? "";
    switch (lower) {
      case "hidden_effect":
      case "root":
      case "this":
      case "from":
      case "prev":
        if (inside) this.run(inside, country, depth + 1);
        return;
      case "capital": country.capital = asNumber(value) ?? country.capital; return;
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
        for (const [party, share] of inside?.entries() ?? []) {
          if (party !== null) this.party(country, party).popularity = this.number(share, country);
        }
        return;
      case "add_popularity": {
        const party = inside?.text("ideology");
        if (inside && party) this.party(country, party).popularity += this.number(inside.get("popularity"), country) * 100;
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
        const gone = new Set(names(value));
        country.ideas = country.ideas.filter((idea) => !gone.has(idea));
        return;
      }
      case "swap_ideas":
        country.ideas = country.ideas.filter((idea) => idea !== inside?.text("remove_idea"));
        this.addIdea(country, inside?.text("add_idea") ?? "");
        return;
      case "activate_advisor": this.hire(country, text); return;
      case "add_dynamic_modifier": {
        const modifier = inside?.text("modifier");
        if (modifier && !inside?.get("scope") && !country.dynamicModifiers.some((entry) => entry.key === modifier)) {
          country.dynamicModifiers.push({ key: modifier, values: [], enabled: true });
        }
        return;
      }
      case "remove_dynamic_modifier":
        country.dynamicModifiers = country.dynamicModifiers.filter((entry) => entry.key !== (inside?.text("modifier") ?? text));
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
      case "multiply_variable": {
        if (!inside) return;
        const name = inside.text("var") ?? inside.keys[0];
        const amount = this.number(inside.get("value") ?? inside.values[0], country);
        if (!name) return;
        const before = country.variables[name] ?? 0;
        country.variables[name] =
          lower === "set_variable" ? amount
          : lower === "add_to_variable" ? before + amount
          : lower === "subtract_from_variable" ? before - amount
          : before * amount;
        return;
      }
      case "set_country_flag": country.flags.add(inside?.text("flag") ?? text); return;
      case "clr_country_flag": country.flags.delete(text); return;
      case "complete_national_focus": country.focuses.add(text); return;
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
        if (!inside) return;
        for (const other of [...this.countries.values()]) {
          if (lower === "every_other_country" && other === country) continue;
          if (!this.ownsLand(other.tag)) continue;
          const limit = inside.block("limit");
          if (!limit || this.isTrue(limit, other)) this.run(without(inside, "limit"), other, depth + 1);
        }
        return;
    }
    if (!inside) {
      const scripted = text === "yes" ? this.effects.get(key) : undefined;
      if (scripted) this.run(scripted, country, depth + 1);
      return;
    }
    if (TAG.test(key)) {
      this.run(inside, this.country(key), depth + 1);
    } else if (/^\d+$/.test(key)) {
      this.runForState(Number(key), inside, country, depth + 1);
    } else if (this.characters.has(key.toLowerCase())) {
      const traits = inside.block("add_country_leader_trait") ?? inside.all("add_country_leader_trait");
      const added = traits instanceof Block ? [traits.text("trait") ?? ""] : traits.map((trait) => asText(trait) ?? "");
      const leader = country.parties.find((party) => party.leader?.token === key)?.leader;
      if (leader) leader.traits.push(...added.filter(Boolean));
    }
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
      }
    });
  }

  private number(value: Value | undefined, country: Country): number {
    const text = asText(value) ?? "";
    return asNumber(value) ?? country.variables[text] ?? 0;
  }

  ownsLand(tag: string): boolean {
    for (const state of this.states.values()) if (state.owner === tag) return true;
    return false;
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

  addIdea(country: Country, id: string): void {
    if (!id || country.ideas.includes(id)) return;
    // Older history files hire an advisor by adding them like a spirit.
    if (!this.defs.ideas.has(id) && this.hire(country, id)) return;
    const category = this.defs.ideas.get(id)?.category;
    if (category && this.defs.lawCategories.has(category)) {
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

/** State → continent, from the map files. */
async function loadContinents(files: GameFiles, states: ReadonlyMap<number, StateDefinition>): Promise<Map<number, string>> {
  const continents = (await files.parseFile("map/continent.txt"))?.block("continents")?.items().map(asText) ?? [];
  const ofProvince = new Map<number, string>();
  const table = await files.read("map/definition.csv");
  for (const line of table ? new TextDecoder().decode(table).split("\n") : []) {
    const parts = line.split(";");
    const continent = continents[Number(parts[7]) - 1];
    if (continent) ofProvince.set(Number(parts[0]), continent);
  }
  const ofState = new Map<number, string>();
  for (const state of states.values()) {
    const continent = state.provinces.map((province) => ofProvince.get(province)).find(Boolean);
    if (continent) ofState.set(state.id, continent);
  }
  return ofState;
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
  const [histories, characterFiles, effectFiles, ideologyFiles, unitFiles, startupFiles] = await Promise.all([
    Promise.all(historyPaths.map((path) => files.parseFile(path))),
    files.parseFolder("common/characters"),
    files.parseFolder("common/scripted_effects"),
    files.parseFolder("common/ideologies"),
    files.parseFolder("common/units", { sub_units: { "*": { manpower: true } } }),
    files.parseFolder("common/on_actions", { on_actions: { on_startup: true } }),
  ]);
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
    countries: new Map(), factions: [], landmarks: [], gameRules: {}, tension: 0,
  };
  const opening = new Opening(save, defs, states, {
    characters,
    effects,
    unitManpower,
    partyOf,
    continentOf: await loadContinents(files, states),
  });
  save.countries = opening.countries;
  opening.indexAdvisors();

  // The first three letters of a history file's name say whose it is.
  const tagOf = (path: string) => path.slice(path.lastIndexOf("/") + 1).slice(0, 3).toUpperCase();
  for (const path of historyPaths) {
    opening.addDefaultLaws(opening.country(tagOf(path)));
  }
  for (const [index, history] of histories.entries()) if (history) opening.run(history, opening.country(tagOf(historyPaths[index])));
  for (const state of states.values()) {
    if (state.history && state.owner) opening.runForState(state.id, state.history, opening.country(state.owner));
  }
  // Nobody in particular: startup instructions name the country they mean.
  const nobody = newCountry("---");
  for (const file of startupFiles) {
    for (const actions of file.blocks("on_actions")) {
      for (const startup of actions.blocks("on_startup")) for (const effect of startup.blocks("effect")) opening.run(effect, nobody);
    }
  }

  const owners = new Set([...states.values()].map((state) => state.owner));
  for (const tag of owners) if (tag) opening.country(tag);
  for (const [tag, country] of opening.countries) {
    if (!owners.has(tag)) {
      opening.countries.delete(tag);
      continue;
    }
    for (const name of [...country.orders.land, ...country.orders.navy, ...country.orders.air]) {
      const orders = name ? await files.parseFile(`history/units/${name}.txt`) : null;
      if (orders) opening.addOrders(country, orders);
    }
    country.resources = countResources(country, states.values(), defs);
  }
  save.states = [...states.values()].map((state) => ({
    id: state.id, owner: state.owner, occupier: null, name: null, category: state.category, buildings: state.buildings,
  }));
  for (const state of states.values()) {
    for (const landmark of state.landmarks) save.landmarks.push({ ...landmark, holder: null });
  }
  return { save, unanswered: [...opening.unanswered].sort() };
}
