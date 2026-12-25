// Turns a HOI4 save game into the facts the live map needs: who owns every
// state, and each country's politics, spirits, industry, resources and forces.
import { CUT_OFF, parseBinary, SaveFormatError, type SaveCodes } from "./binaryFormat.ts";
import { asNumber, asText, Block, type Value, type Want } from "./block.ts";
import { parseText } from "./textFormat.ts";

export { SaveFormatError };

export interface SaveState {
  id: number;
  /** Null when nobody owns the state. */
  owner: string | null;
  /** Who holds it right now, when that is not the owner. */
  occupier: string | null;
  /** Set only when the state was renamed during the game. */
  name: string | null;
  category: string | null;
  /** Building → level, e.g. industrial_complex → 6. */
  buildings: Record<string, number>;
}

export interface SaveLeader {
  /** The character's id in the mod files, e.g. GER_hitler. */
  token: string | null;
  /** A localisation key or a plain name. */
  name: string;
  /** Sprite name or texture path of the large portrait. */
  portrait: string | null;
  ideology: string | null;
  traits: string[];
}

export interface SaveParty {
  key: string;
  popularity: number;
  /** Set only when the party was renamed. */
  name: string | null;
  longName: string | null;
  leader: SaveLeader | null;
}

export interface SaveAdvisor {
  token: string;
  traits: string[];
}

export interface SaveDynamicModifier {
  key: string;
  /** Current values, in the order the mod file lists the effects. */
  values: number[];
  enabled: boolean;
}

export interface SaveCountry {
  tag: string;
  /** The country a civil war side or released copy was made from. */
  originalTag: string;
  rulingParty: string | null;
  parties: SaveParty[];
  /** National spirits, laws and designers, as the game lists them. */
  ideas: string[];
  dynamicModifiers: SaveDynamicModifier[];
  /** Base values only: spirits, leader and party support come on top. */
  stability: number;
  warSupport: number;
  cosmeticTag: string | null;
  capital: number | null;
  overlord: string | null;
  autonomy: string | null;
  attacking: boolean;
  defending: boolean;
  divisions: number;
  manpower: number;
  warships: number;
  prideOfTheFleet: boolean;
  aircraft: number;
  /** The game's own totals per resource, every bonus included. */
  resources: Record<string, number>;
  variables: Record<string, number>;
  /** Only when the start was worked out from files. */
  researchSlots?: number;
  /** Country flags set by the mod's events. */
  flags: Set<string>;
  /** The focus tree it has; null when only the mod's own rule tells. */
  focusTree: string | null;
  /** National focuses it has finished. */
  focuses: Set<string>;
  /** The one it is working on, and for how many days. */
  currentFocus: { id: string; days: number } | null;
  advisors: SaveAdvisor[];
}

export interface SaveFaction {
  /** What the players call it, or the template it was made from. */
  name: string;
  members: string[];
}

/** A special building, e.g. landmark_eiffel_tower. */
export interface SaveLandmark {
  building: string;
  province: number;
  /** Set only when someone other than the state's holder has the province. */
  holder: string | null;
}

export interface SaveData {
  /** "files" when it was put together from the mod files, without a save. */
  format: "text" | "binary" | "files";
  version: string | null;
  /** In-game date as YYYY.M.D. */
  date: string | null;
  player: string | null;
  mods: string[];
  states: SaveState[];
  /** Every country in the save that owns at least one state. */
  countries: Map<string, SaveCountry>;
  factions: SaveFaction[];
  landmarks: SaveLandmark[];
  /** Game rule → chosen option. */
  gameRules: Record<string, string>;
  /** Flags the mod's events set for the whole world. */
  globalFlags: Set<string>;
  /** Names of variables and flags that day-one script may have set where it
   * couldn't be followed. Only when the start was worked out from files. */
  maybeSet?: ReadonlySet<string>;
  /** The mod's world-wide lists of countries. Saves write those as numbers
   * that can't be read back, so there it is null. */
  arrays: Map<string, Set<string>> | null;
  /** World tension from 0 to 1. */
  tension: number;
}

const CHARACTER: Want = {
  id: { id: true, type: true },
  token: true,
  name: true,
  portraits: { "*": { large: true } },
  country_leaders: { country_leader: { ideology: true, traits: true } },
  advisors: { advisor: { slot: true, idea_token: true, traits: true } },
};

const WANT: Want = {
  player: true,
  date: true,
  version: true,
  checksum: true,
  mods: true,
  game_rules: true,
  flags: true,
  threat: { "*": { threat: true } },
  provinces: { "*": { controller: true, buildings: { "*": { level: true } } } },
  states: {
    "*": {
      owner: true,
      controller: true,
      name: true,
      state_category: true,
      buildings: { "*": { level: true } },
    },
  },
  character_manager: { historical: { character: CHARACTER }, dynamic: { character: CHARACTER } },
  strategic_air: { "*": { air_wing_pool: { air_wings: { tag: true, count: true } } } },
  faction: { name: true, template: true, members: true },
  countries: {
    "*": {
      politics: {
        ruling_party: true,
        ideas: true,
        parties: {
          "*": {
            popularity: true,
            name: true,
            long_name: true,
            country_leader: { "*": { ideology: true, character: true } },
          },
        },
      },
      dynamic_modifier: true,
      characters: { appointed_advisors: true },
      stability: true,
      war_support: true,
      cosmetic_tag: true,
      original_tag: true,
      capital: true,
      flags: true,
      focus_tree: true,
      focus: { completed: true, current: true, progress: true },
      pride_of_the_fleet: true,
      resources: { produced: true },
      variables: true,
      units: {
        division: { army_manpower: { army_manpower_value: true } },
        fleet: { task_force: { ship: { definition: true } } },
      },
      diplomacy: {
        active_relations: {
          "*": {
            puppet: { autonomy_state: true, first: true, second: true },
            war_relation: { first: true, second: true, first_was_instigator: true },
          },
        },
        autonomy_state: { current_state: true },
      },
    },
  },
};

const HEADER_SIZE = 7;
const CHARACTER_TYPE = 73;
/** How a save writes "nobody" in a tag field. */
const NOBODY = new Set(["", "---", "null", "none"]);

function header(bytes: Uint8Array): string {
  return String.fromCharCode(...bytes.subarray(0, HEADER_SIZE));
}

function tag(value: Value | undefined): string | null {
  const text = asText(value);
  return text === undefined || NOBODY.has(text.toLowerCase()) ? null : text;
}

function text(value: Value | undefined): string | null {
  return asText(value) || null;
}

/** Binary saves count hours; one year is always 365 days in the game. */
function readDate(value: Value | undefined): string | null {
  if (typeof value === "string") {
    const match = /^(\d+)\.(\d+)\.(\d+)/.exec(value);
    if (match) return `${match[1]}.${match[2]}.${match[3]}`;
  }
  const hours = asNumber(value);
  if (hours === undefined) return null;
  const year = Math.floor(hours / 8760) - 5000;
  let day = Math.floor((hours % 8760) / 24);
  const months = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let month = 0;
  while (day >= months[month]) day -= months[month++];
  return `${year}.${month + 1}.${day + 1}`;
}

function readCharacters(root: Block): Map<number, Block> {
  const characters = new Map<number, Block>();
  const manager = root.block("character_manager");
  for (const group of ["historical", "dynamic"]) {
    for (const character of manager?.block(group)?.blocks("character") ?? []) {
      const id = character.block("id");
      const number = id?.number("id");
      if (number !== undefined && id?.number("type") === CHARACTER_TYPE) characters.set(number, character);
    }
  }
  return characters;
}

function readTraits(role: Block | undefined): string[] {
  return (role?.block("traits")?.items() ?? []).map((trait) => asText(trait) ?? "").filter(Boolean);
}

/** The advisors and officers a country has hired. One person can hold
 * several roles, so the slot decides which traits count. */
function readAdvisors(country: Block, characters: Map<number, Block>): SaveAdvisor[] {
  const hired: SaveAdvisor[] = [];
  for (const seat of country.block("characters")?.block("appointed_advisors")?.items() ?? []) {
    if (!(seat instanceof Block)) continue;
    const character = characters.get(seat.block("character")?.number("id") ?? -1);
    const roles = character?.block("advisors")?.blocks("advisor") ?? [];
    const role = roles.find((entry) => entry.text("slot") === seat.text("slot")) ?? roles[0];
    if (role) hired.push({ token: role.text("idea_token") ?? character?.text("token") ?? "", traits: readTraits(role) });
  }
  return hired;
}

function readLeader(slot: Block, characters: Map<number, Block>): SaveLeader | null {
  const id = slot.block("character")?.number("id");
  const character = id === undefined ? undefined : characters.get(id);
  const name = character?.text("name") ?? character?.text("token");
  if (!character || !name) return null;
  const ideology = text(slot.get("ideology"));
  // Portraits come as several civilian/army entries, each with one size;
  // the civilian one is what the politics screen shows.
  let portrait: string | null = null;
  const portraits = character.block("portraits");
  for (const kind of ["civilian", "army", "navy"]) {
    for (const entry of portraits?.blocks(kind) ?? []) portrait ??= text(entry.get("large"));
  }
  const roles = character.block("country_leaders")?.blocks("country_leader") ?? [];
  const role = roles.find((entry) => entry.text("ideology") === ideology) ?? roles[0];
  return { token: text(character.get("token")), name, portrait, ideology, traits: readTraits(role) };
}

function readParties(politics: Block | undefined, characters: Map<number, Block>): SaveParty[] {
  const parties: SaveParty[] = [];
  for (const [key, party] of politics?.block("parties")?.entries() ?? []) {
    if (key === null || !(party instanceof Block)) continue;
    // The first leader in a party's list is the one in charge.
    const slot = party.block("country_leader")?.items().find((item) => item instanceof Block);
    parties.push({
      key,
      popularity: party.number("popularity") ?? 0,
      name: text(party.get("name")),
      longName: text(party.get("long_name")),
      leader: slot ? readLeader(slot, characters) : null,
    });
  }
  return parties;
}

function sumNumbers(block: Block | undefined): Record<string, number> {
  const numbers: Record<string, number> = {};
  for (const [key, value] of block?.entries() ?? []) {
    const amount = asNumber(value);
    if (key !== null && amount !== undefined) numbers[key] = (numbers[key] ?? 0) + amount;
  }
  return numbers;
}

function readForces(units: Block | undefined) {
  let divisions = 0;
  let manpower = 0;
  let warships = 0;
  for (const division of units?.blocks("division") ?? []) {
    divisions++;
    const shares = division.block("army_manpower")?.block("army_manpower_value")?.blocks("value") ?? [];
    for (const share of shares) manpower += share.number("value") ?? 0;
  }
  for (const fleet of units?.blocks("fleet") ?? []) {
    for (const force of fleet.blocks("task_force")) warships += force.blocks("ship").length;
  }
  return { divisions, manpower: Math.round(manpower), warships };
}

/** One finished together with other countries is written `{ GRE RFT_EC_charter }`. */
function completedFocuses(focus: Block | undefined): string[] {
  return (focus?.all("completed") ?? []).map((entry) => asText(entry instanceof Block ? entry.items().at(-1) : entry) ?? "").filter(Boolean);
}

function readCountry(
  key: string,
  country: Block,
  characters: Map<number, Block>,
): SaveCountry {
  const politics = country.block("politics");
  const ideas = (politics?.block("ideas")?.items() ?? []).map((idea) => asText(idea) ?? "").filter(Boolean);
  const focus = country.block("focus");
  const current = text(focus?.get("current"));
  const dynamicModifiers: SaveDynamicModifier[] = [];
  for (const entry of country.block("dynamic_modifier")?.blocks("modifier") ?? []) {
    const name = text(entry.get("modifier"));
    if (name === null) continue;
    dynamicModifiers.push({
      key: name,
      values: (entry.block("value")?.items() ?? []).map((value) => asNumber(value) ?? 0),
      enabled: asText(entry.get("enabled")) !== "no",
    });
  }
  return {
    tag: key,
    rulingParty: text(politics?.get("ruling_party")),
    parties: readParties(politics, characters),
    ideas,
    dynamicModifiers,
    stability: country.number("stability") ?? 0,
    warSupport: country.number("war_support") ?? 0,
    cosmeticTag: tag(country.get("cosmetic_tag")),
    originalTag: tag(country.get("original_tag")) ?? key,
    capital: country.number("capital") ?? null,
    overlord: null,
    attacking: false,
    defending: false,
    autonomy: text(country.block("diplomacy")?.block("autonomy_state")?.get("current_state")),
    ...readForces(country.block("units")),
    prideOfTheFleet: country.block("pride_of_the_fleet") !== undefined,
    aircraft: 0,
    resources: sumNumbers(country.block("resources")?.block("produced")),
    variables: sumNumbers(country.block("variables")),
    flags: new Set(country.block("flags")?.keys.filter((flag) => flag !== null)),
    focusTree: text(country.get("focus_tree")),
    focuses: new Set(completedFocuses(focus)),
    currentFocus: current ? { id: current, days: focus?.number("progress") ?? 0 } : null,
    advisors: readAdvisors(country, characters),
  };
}

function readStates(root: Block): SaveState[] {
  const states: SaveState[] = [];
  for (const [key, state] of root.block("states")?.entries() ?? []) {
    if (key === null || !(state instanceof Block)) continue;
    const id = Number(key);
    if (!Number.isInteger(id)) continue;
    const buildings: Record<string, number> = {};
    for (const [building, value] of state.block("buildings")?.entries() ?? []) {
      const level = value instanceof Block ? value.number("level") : undefined;
      if (building !== null && level !== undefined) buildings[building] = (buildings[building] ?? 0) + level;
    }
    const owner = tag(state.get("owner"));
    const controller = tag(state.get("controller"));
    states.push({
      id,
      owner,
      occupier: controller !== owner ? controller : null,
      name: text(state.get("name")),
      category: text(state.get("state_category")),
      buildings,
    });
  }
  return states;
}

function readLandmarks(root: Block): SaveLandmark[] {
  const landmarks: SaveLandmark[] = [];
  for (const [key, province] of root.block("provinces")?.entries() ?? []) {
    if (!(province instanceof Block)) continue;
    for (const building of province.block("buildings")?.keys ?? []) {
      if (!building?.startsWith("landmark_")) continue;
      landmarks.push({ building, province: Number(key), holder: tag(province.get("controller")) });
    }
  }
  return landmarks;
}

/** Quick look at a file before the slow part, so a wrong file fails at once. */
export function isSaveGame(bytes: Uint8Array): boolean {
  return /^HOI4(bin|txt)$/.test(header(bytes));
}

/** Whether reading this file takes the list of codes. */
export function needsCodes(bytes: Uint8Array): boolean {
  return header(bytes) === "HOI4bin";
}

export function readSave(bytes: Uint8Array, codes: SaveCodes | null = null): SaveData {
  const start = header(bytes);
  if (!isSaveGame(bytes)) {
    throw new SaveFormatError(
      start.startsWith("PK")
        ? "This save is zipped. Unzip it and pick the .hoi4 file inside."
        : "This is not a Hearts of Iron IV save game.",
    );
  }
  const format = start === "HOI4txt" ? "text" : "binary";
  if (format === "binary" && !codes) throw new SaveFormatError("Normal saves can't be read right now. Try again later.");
  const root = format === "text" ? parseText(bytes, WANT, HEADER_SIZE) : parseBinary(bytes, codes ?? {}, WANT, HEADER_SIZE);

  // The game writes the checksum last, so without it part of the file is gone.
  const complete = root.get("checksum") !== undefined;
  if (!complete && format === "text") throw new SaveFormatError(CUT_OFF);
  const states = readStates(root);
  const countryBlocks = root.block("countries");
  if (states.length === 0 || !countryBlocks) {
    throw new SaveFormatError(
      format === "binary"
        ? "This save comes from a game version the reader does not know yet."
        : "This save has no states or countries in it.",
    );
  }
  if (!complete) throw new SaveFormatError(CUT_OFF);

  const characters = readCharacters(root);
  const owners = new Set(states.map((state) => state.owner));
  const countries = new Map<string, SaveCountry>();
  const overlords = new Map<string, { overlord: string; autonomy: string | null }>();
  const attackers = new Set<string>();
  const defenders = new Set<string>();
  for (const [key, country] of countryBlocks.entries()) {
    if (key === null || !(country instanceof Block)) continue;
    for (const [, relation] of country.block("diplomacy")?.block("active_relations")?.entries() ?? []) {
      const puppet = relation instanceof Block ? relation.block("puppet") : undefined;
      const overlord = tag(puppet?.get("first"));
      const subject = tag(puppet?.get("second"));
      if (overlord && subject) overlords.set(subject, { overlord, autonomy: text(puppet?.get("autonomy_state")) });
      const war = relation instanceof Block ? relation.block("war_relation") : undefined;
      if (war) {
        const sides = [tag(war.get("first")), tag(war.get("second"))];
        if (asText(war.get("first_was_instigator")) === "no") sides.reverse();
        if (sides[0]) attackers.add(sides[0]);
        if (sides[1]) defenders.add(sides[1]);
      }
    }
    if (owners.has(key)) countries.set(key, readCountry(key, country, characters));
  }
  for (const [subject, { overlord, autonomy }] of overlords) {
    const country = countries.get(subject);
    if (!country) continue;
    country.overlord = overlord;
    country.autonomy ??= autonomy;
  }
  for (const country of countries.values()) {
    country.attacking = attackers.has(country.tag);
    country.defending = defenders.has(country.tag);
  }
  for (const [, pool] of root.block("strategic_air")?.entries() ?? []) {
    if (!(pool instanceof Block)) continue;
    for (const group of pool.blocks("air_wing_pool")) {
      for (const wing of group.blocks("air_wings")) {
        const country = countries.get(wing.text("tag") ?? "");
        if (country) country.aircraft += wing.number("count") ?? 0;
      }
    }
  }

  let tension = 0;
  for (const entry of root.block("threat")?.blocks("threat") ?? []) tension += entry.number("threat") ?? 0;

  const factions: SaveFaction[] = root.blocks("faction").map((faction) => ({
    name: faction.text("name") ?? faction.text("template") ?? "",
    members: (faction.block("members")?.items() ?? []).map((member) => asText(member) ?? "").filter(Boolean),
  }));
  return {
    format,
    version: text(root.get("version")),
    date: readDate(root.get("date")),
    player: tag(root.get("player")),
    mods: (root.block("mods")?.items() ?? []).map((mod) => asText(mod) ?? "").filter(Boolean),
    states,
    countries,
    factions,
    landmarks: readLandmarks(root),
    gameRules: Object.fromEntries(
      [...(root.block("game_rules")?.entries() ?? [])].map(([rule, option]) => [rule ?? "", asText(option) ?? ""]),
    ),
    globalFlags: new Set(root.block("flags")?.keys.filter((flag) => flag !== null)),
    arrays: null,
    tension: Math.max(0, Math.min(1, tension / 100)),
  };
}
