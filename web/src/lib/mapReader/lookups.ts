// The parts of a mod only focus trees need: what a scripted effect does, what
// an event or a decision is called, how much an opinion changes. Read once per
// mod stack, next to the definitions the map itself uses.
import { asText, Block, type Want } from "./block.ts";
import { parseGameFile, type GameFiles } from "./gameFiles.ts";
import { Names } from "./names.ts";
import { parseText, writeText } from "./textFormat.ts";

export interface EventInfo {
  /** Localisation keys, each with the conditions it is for: the first that fits counts. */
  titles: readonly { text: string; trigger: Block | undefined }[];
  /** Events nobody sees; the game doesn't mention those. */
  hidden: boolean;
}

export interface Lookups {
  scriptedEffects: Map<string, Block>;
  /** Token (lowercase) → the character's block. */
  characters: Map<string, Block>;
  opinionModifiers: Map<string, Block>;
  events: Map<string, EventInfo>;
  decisions: Map<string, Block>;
  decisionCategories: Map<string, Block>;
  /** Traits of generals and admirals. */
  unitTraits: Map<string, Block>;
  technologies: Map<string, Block>;
  /** `constant:…` numbers, by "group.name". */
  constants: Map<string, string>;
  /** Id → localisation key, for things their own file gives another name:
   * doctrines, factions, research groups, military industrial organizations.
   * A technology without a line of its own is called what it unlocks. */
  names: Map<string, string>;
  /** What a military industrial organization can learn, by the trait's token. */
  companyTraits: Map<string, Block>;
  /** An advisor's id → who it is and what they do. */
  advisors: Names<Advisor>;
  /** Named modifiers a script can put on a relation or a power balance. */
  modifiers: Map<string, Block>;
  powerBalances: Map<string, Block>;
  /** Kinds of modifiers the mod has made up → how their numbers look. */
  ownModifiers: Map<string, Block>;
  /** Kind of building → where it can stand and what it gives. */
  buildings: Map<string, Block>;
  /** Sub-ideology → its ideology. */
  ideologyOf: Map<string, string>;
  stateOfProvince: Map<number, number>;
  /** The number older scripts know a general or admiral by → who that is. */
  oldIds: Map<string, Commander>;
  /** "ger.some_list" → what a country's own file puts in its lists, and from
   * which date on ("" is always). */
  startLists: Map<string, { since: string; item: string }[]>;
  /** Modifiers a country can also have from places nobody can look into:
   * technologies, doctrines, its ideology, its level of autonomy. */
  hiddenModifiers: Set<string>;
  /** An event option scripts point to by its name → what it does. */
  eventOptions: Map<string, Block>;
  /** Resource → which picture it is in the game's strip of them. */
  resourceFrames: Map<string, number>;
  /** Tags that stand for whichever country fits at the time, such as the
   * China of the moment → how the game finds it. */
  tagAliases: Map<string, Block>;
}

export interface Advisor {
  /** The character's token. */
  character: string;
  /** Slot, traits and cost. */
  role: Block;
}

export interface Commander {
  /** The character's token. */
  character: string;
  /** `corps_commander`, `field_marshal` or `navy_leader`. */
  role: string;
}

/** Of an event only what a tooltip can say. */
export const EVENT_WANT: Want = { "*": { id: true, title: true, hidden: true } };

/** The event options a tree or script names, to show what they do. */
export const optionsNamedIn = (file: Uint8Array): string[] =>
  [...new TextDecoder().decode(file).matchAll(/\bevent_option_tooltip\s*=\s*"?([^\s"{}]+)/gi)].map(([, name]) => name);

/** Where such names stand. */
export const NAMES_OPTIONS = ["common/national_focus", "common/scripted_effects"];

const nameOfOption = (option: Block): string => option.text("name") ?? option.block("name")?.text("text") ?? "";

/** An event file cut down to just that and the named `options`, for the mod
 * library: events are a tenth of a big mod and nearly all of it is of no use
 * to a tooltip. */
export function trimEvents(file: Uint8Array, options: ReadonlySet<string> = new Set()): Uint8Array {
  const events = parseText(file, EVENT_WANT);
  const ids = eventsOf(options);
  if (events.values.some((event) => event instanceof Block && ids.has(event.text("id") ?? ""))) {
    const whole = parseGameFile(file, { "*": { option: true } });
    for (const [index, event] of events.values.entries()) {
      const same = whole.values[index];
      if (!(event instanceof Block) || !(same instanceof Block)) continue;
      for (const option of same.blocks("option")) if (options.has(nameOfOption(option))) event.push("option", option);
    }
  }
  return new TextEncoder().encode(writeText(events));
}

/** Option some.1.a belongs to event some.1. */
const eventsOf = (options: ReadonlySet<string>): Set<string> => new Set([...options].map((name) => name.replace(/\.[^.]*$/, "")));

function* named(files: readonly Block[]): IterableIterator<[string, Block]> {
  for (const file of files) for (const [key, value] of file.entries()) if (key !== null && value instanceof Block) yield [key, value];
}

const inside = (files: readonly Block[], group: string): [string, Block][] => [...named(files.flatMap((file) => file.blocks(group)))];

/** Folders whose entries say `name = SOME_KEY`. */
const NAMED_FOLDERS = [
  "common/collections", "common/doctrines", "common/factions/goals", "common/factions/templates",
  "common/military_industrial_organization/organizations", "common/operation_tokens", "common/special_projects/projects",
];

async function loadNames(files: GameFiles): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  const want: Want = { "*": { name: true } };
  for (const folder of NAMED_FOLDERS) {
    for (const bytes of await files.readAll(files.inLoadOrder(files.list(folder, ".txt", true)))) {
      for (const [id, block] of named([parseGameFile(bytes, want)])) if (block.text("name")) names.set(id, block.text("name")!);
    }
  }
  for (const [rule, block] of named(await files.parseFolder("common/game_rules"))) {
    names.set(rule, block.text("name") ?? rule);
    for (const option of [...block.blocks("option"), ...block.blocks("default")]) names.set(`${rule}.${option.text("name")}`, option.text("text") ?? "");
  }
  for (const file of await files.parseFolder("common/technology_sharing", { technology_sharing_group: { id: true, name: true } })) {
    for (const group of file.blocks("technology_sharing_group")) names.set(group.text("id") ?? "", group.text("name") ?? "");
  }
  return names;
}

async function loadCompanyTraits(files: GameFiles): Promise<Map<string, Block>> {
  const trait: Want = { token: true, name: true, equipment_bonus: true, production_bonus: true, organization_modifier: true };
  const companies = await files.parseFolder("common/military_industrial_organization/organizations", { "*": { trait, add_trait: trait, override_trait: trait } });
  const found = new Map<string, Block>();
  for (const [, company] of named(companies)) {
    for (const kind of ["trait", "add_trait"]) for (const block of company.blocks(kind)) found.set(block.text("token") ?? "", block);
  }
  // Those of one company only say what is different there, often no more than
  // the place in its tree.
  for (const [, company] of named(companies)) {
    for (const block of company.blocks("override_trait")) {
      const token = block.text("token") ?? "";
      if (!found.has(token)) found.set(token, block);
    }
  }
  return found;
}

/** One person can have several versions, each with its own name and roles. */
export const versionsOf = (character: Block): Block[] => [character, ...character.blocks("instance")];

function advisorsIn(characters: readonly [string, Block][]): Names<Advisor> {
  const advisors = new Names<Advisor>();
  for (const [character, block] of characters) {
    for (const version of versionsOf(block)) {
      for (const role of version.blocks("advisor")) advisors.set(role.text("idea_token") ?? character, { character, role });
    }
  }
  return advisors;
}

function oldIdsIn(characters: readonly [string, Block][]): Map<string, Commander> {
  const ids = new Map<string, Commander>();
  const twice = new Set<string>();
  for (const [character, block] of characters) {
    for (const version of versionsOf(block)) {
      for (const [role, about] of version.entries()) {
        const id = role !== null && about instanceof Block ? about.text("legacy_id") : undefined;
        if (!id || !/^\d+$/.test(id)) continue;
        if (ids.has(id) && ids.get(id)!.character !== character) twice.add(id);
        ids.set(id, { character, role: role! });
      }
    }
  }
  // Two people with one number: nobody can tell who is meant.
  for (const id of twice) ids.delete(id);
  return ids;
}

async function loadProvinces(files: GameFiles): Promise<Map<number, number>> {
  const states = new Map<number, number>();
  for (const file of await files.parseFolder("history/states", { state: { id: true, provinces: true } })) {
    const state = file.block("state");
    for (const province of state?.block("provinces")?.items() ?? []) states.set(Number(asText(province)), state?.number("id") ?? 0);
  }
  return states;
}

async function loadHiddenModifiers(files: GameFiles, parsed: readonly Block[]): Promise<Set<string>> {
  const found = new Set<string>();
  const collect = (block: Block) => {
    for (const [key, value] of block.entries()) {
      // Modifiers of a difficulty level count for whoever has chosen it.
      if (key?.startsWith("diff_")) continue;
      if (value instanceof Block) collect(value);
      else if (key !== null) found.add(key);
    }
  };
  parsed.forEach(collect);
  for (const folder of ["ideologies", "autonomous_states"]) (await files.parseFolder(`common/${folder}`)).forEach(collect);
  const doctrines = files.list("common/doctrines", ".txt", true);
  for (const bytes of await files.readAll(doctrines)) collect(parseGameFile(bytes));
  return found;
}

/** `event_option_tooltip = some.1.a` shows what that option of event some.1
 * does. Only files with such events are read whole: events are huge. */
async function loadEventOptions(files: GameFiles, events: readonly Block[]): Promise<Map<string, Block>> {
  const wanted = new Set<string>();
  for (const folder of NAMES_OPTIONS) {
    for (const bytes of await files.readAll(files.list(folder, ".txt"))) for (const name of optionsNamedIn(bytes)) wanted.add(name);
  }
  const found = new Map<string, Block>();
  const settled = new Set<string>();
  const ids = eventsOf(wanted);
  // In the same order as `events`, which only has what a title needs.
  const paths = files.inLoadOrder(files.list("events", ".txt"));
  const useful = paths.filter((_path, index) => events[index]?.values.some((event) => event instanceof Block && ids.has(event.text("id") ?? "")));
  for (const bytes of await files.readAll(useful)) {
    for (const event of parseGameFile(bytes, { "*": { id: true, option: true } }).values) {
      if (!(event instanceof Block)) continue;
      for (const option of event.blocks("option")) {
        const name = nameOfOption(option);
        // Other events may use the same words for a choice of their own.
        const isIts = name.replace(/\.[^.]*$/, "") === event.text("id");
        if (wanted.has(name) && (isIts || !settled.has(name))) found.set(name, option);
        if (isIts) settled.add(name);
      }
    }
  }
  return found;
}

/** `add_to_array = { some_list = GER.id }` in history/countries. */
async function loadStartLists(files: GameFiles): Promise<Lookups["startLists"]> {
  const lists: Lookups["startLists"] = new Map();
  const paths = files.inLoadOrder(files.list("history/countries", ".txt"));
  const contents = await files.readAll(paths);
  for (const [index, bytes] of contents.entries()) {
    // The first three letters of a history file's name say whose it is.
    const tag = paths[index].slice(paths[index].lastIndexOf("/") + 1).slice(0, 3);
    const file = parseGameFile(bytes, { add_to_array: true, "*": { add_to_array: true } });
    const dated = [...file.entries()].filter(([key]) => key !== null && /^\d+(\.\d+)+$/.test(key));
    for (const [since, block] of [["", file] as const, ...dated]) {
      if (!(block instanceof Block)) continue;
      for (const change of block.blocks("add_to_array")) {
        const array = change.text("array");
        const item = array === undefined ? asText(change.values[0]) : change.text("value");
        const key = `${tag}.${array ?? change.keys[0]}`.toLowerCase();
        if (item !== undefined) lists.set(key, [...(lists.get(key) ?? []), { since: since ?? "", item }]);
      }
    }
  }
  return lists;
}

/** The mod's constants (common/script_constants) by their whole name, "economy.tax.low". */
export function constantsIn(files: readonly Block[]): Map<string, string> {
  const found = new Map<string, string>();
  const collect = (block: Block, path: string) => {
    for (const [key, value] of block.entries()) {
      if (key === null) continue;
      const name = path ? `${path}.${key}` : key;
      if (value instanceof Block) {
        collect(value, name);
        // A list, such as the countries that are China.
        if (value.items().length > 0) found.set(name, value.items().map(asText).join(" "));
      } else found.set(name, asText(value) ?? "");
    }
  };
  for (const file of files) collect(file, "");
  return found;
}

export async function loadLookups(files: GameFiles): Promise<Lookups> {
  const [
    effects, characters, opinions, events, decisions, categories, unitTraits, technologies, constants, modifiers, powerBalances, ideologies,
    names, companyTraits, stateOfProvince, buildings, resources, ownModifiers, startLists, aliases,
  ] = await Promise.all([
    files.parseFolder("common/scripted_effects"),
    files.parseFolder("common/characters"),
    files.parseFolder("common/opinion_modifiers"),
    files.parseFolder("events", EVENT_WANT),
    files.parseFolder("common/decisions"),
    files.parseFolder("common/decisions/categories"),
    files.parseFolder("common/unit_leader"),
    files.parseFolder("common/technologies"),
    files.parseFolder("common/script_constants"),
    files.parseFolder("common/modifiers"),
    files.parseFolder("common/bop"),
    files.parseFolder("common/ideologies", { ideologies: { "*": { types: { "*": { color: true } } } } }),
    loadNames(files),
    loadCompanyTraits(files),
    loadProvinces(files),
    files.parseFolder("common/buildings", { buildings: { "*": { icon_frame: true, special_icon: true, tags: true, level_cap: true, state_modifiers: true, country_modifiers: true } } }),
    files.parseFolder("common/resources"),
    files.parseFolder("common/modifier_definitions"),
    loadStartLists(files),
    files.parseFolder("common/country_tag_aliases"),
  ]);
  const people = inside(characters, "characters");
  for (const [id, technology] of inside(technologies, "technologies")) {
    const unlocked = asText(technology.block("enable_equipments")?.items()[0]);
    if (unlocked && !names.has(id)) names.set(id, unlocked);
  }
  const ideologyOf = new Map<string, string>();
  for (const [ideology, block] of inside(ideologies, "ideologies")) for (const [type] of named(block.blocks("types"))) ideologyOf.set(type, ideology);
  const eventInfo = new Names<EventInfo>();
  for (const [, event] of named(events)) {
    const id = event.text("id");
    if (!id) continue;
    // `title = X`, or several blocks that pick a wording.
    const titles = event.all("title").map((title) => ({
      text: (title instanceof Block ? title.text("text") : asText(title)) ?? "", trigger: title instanceof Block ? title.block("trigger") : undefined,
    }));
    eventInfo.set(id, { titles: titles.filter(({ text }) => text !== ""), hidden: event.text("hidden") === "yes" });
  }
  const decisionList = new Names<Block>();
  for (const [, category] of named(decisions)) for (const [id, decision] of named([category])) decisionList.set(id, decision);
  return {
    scriptedEffects: new Names(named(effects)),
    characters: new Map(people.map(([token, block]) => [token.toLowerCase(), block])),
    opinionModifiers: new Map(inside(opinions, "opinion_modifiers")),
    events: eventInfo,
    decisions: decisionList,
    decisionCategories: new Map(named(categories)),
    unitTraits: new Map(inside(unitTraits, "leader_traits")),
    technologies: new Map(inside(technologies, "technologies")),
    constants: constantsIn(constants),
    names,
    companyTraits,
    advisors: advisorsIn(people),
    oldIds: oldIdsIn(people),
    modifiers: new Map(named(modifiers)),
    powerBalances: new Map(named(powerBalances)),
    ownModifiers: new Map(named(ownModifiers)),
    buildings: new Map(inside(buildings, "buildings")),
    resourceFrames: new Map(inside(resources, "resources").map(([id, resource]) => [id, resource.number("icon_frame") ?? 0])),
    ideologyOf,
    stateOfProvince,
    startLists,
    tagAliases: new Map(named(aliases)),
    hiddenModifiers: await loadHiddenModifiers(files, [...technologies, ...modifiers]),
    eventOptions: await loadEventOptions(files, events),
  };
}
