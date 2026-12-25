// The mod's own list of states: which provinces each one has, and who owns
// it when no save says otherwise.
import { asNumber, asText, Block } from "./block.ts";
import type { GameFiles } from "./gameFiles.ts";

export interface StateDefinition {
  id: number;
  /** Localisation key, e.g. STATE_64. */
  name: string;
  provinces: number[];
  /** Mountains, desert and the like that nobody can enter. */
  impassable: boolean;
  /** Owner on the chosen start date. */
  owner: string | null;
  /** The province with the biggest city. */
  mainProvince: number | null;
  /** Value of that city in victory points. */
  victoryPoints: number;
  buildings: Record<string, number>;
  /** "Province building" → level, of ports and forts. */
  inProvinces: Record<string, number>;
  resources: Record<string, number>;
  category: string | null;
  landmarks: { building: string; province: number }[];
  /** The file's day-one instructions, for the ones that come with conditions. */
  history: Block | null;
}

export const DATE = /^(\d+)\.(\d+)\.(\d+)(?:\.(\d+))?/;
/** For a start whose hour isn't given: what is dated that day has happened. */
const END_OF_DAY = 99;

/** Later dates are higher numbers. `hour`: when the text says none. */
export function dateNumber(text: string | null | undefined, hour = 0): number | null {
  const match = DATE.exec(text ?? "");
  return match ? Number(match[1]) * 1e6 + Number(match[2]) * 1e4 + Number(match[3]) * 100 + Number(match[4] ?? hour) : null;
}

/** The start date a world is read for. */
export const startNumber = (date: string | null): number => dateNumber(date, END_OF_DAY) ?? dateNumber("1936.1.1", END_OF_DAY)!;

function applyHistory(state: StateDefinition, history: Block, cities: Map<number, number>): void {
  for (const [key, value] of history.entries()) {
    if (key === "owner" || key === "transfer_state_to") state.owner = asText(value) ?? state.owner;
    else if (key === "buildings" && value instanceof Block) {
      for (const [building, level] of value.entries()) {
        if (level instanceof Block && building !== null && /^\d+$/.test(building)) {
          for (const name of level.keys) {
            if (name?.startsWith("landmark_")) state.landmarks.push({ building: name, province: Number(building) });
            const own = level.number(name ?? "");
            if (own !== undefined) state.inProvinces[`${building} ${name}`] = own;
          }
        }
        const amount = asNumber(level);
        if (building !== null && amount !== undefined) state.buildings[building] = amount;
      }
    } else if (key === "victory_points" && value instanceof Block) {
      const [province, points] = value.items().map(asNumber);
      if (province !== undefined) cities.set(province, points ?? 0);
    }
  }
}

/** What the map files say about each state. */
export interface Ground {
  /** State → continent. */
  continentOf: Map<number, string>;
  /** Those with a beach or a port to build. */
  coastal: Set<number>;
}

export async function loadGround(files: GameFiles, states: ReadonlyMap<number, StateDefinition>): Promise<Ground> {
  const continents = (await files.parseFile("map/continent.txt"))?.block("continents")?.items().map(asText) ?? [];
  const ofProvince = new Map<number, string>();
  const coast = new Set<number>();
  const table = await files.read("map/definition.csv");
  for (const line of table ? new TextDecoder().decode(table).split("\n") : []) {
    const parts = line.split(";");
    const continent = continents[Number(parts[7]) - 1];
    if (continent) ofProvince.set(Number(parts[0]), continent);
    if (parts[4] === "land" && parts[5] === "true") coast.add(Number(parts[0]));
  }
  const ground: Ground = { continentOf: new Map(), coastal: new Set() };
  for (const state of states.values()) {
    const continent = state.provinces.map((province) => ofProvince.get(province)).find(Boolean);
    if (continent) ground.continentOf.set(state.id, continent);
    if (state.provinces.some((province) => coast.has(province))) ground.coastal.add(state.id);
  }
  return ground;
}

/** Every state in the stack, as it stands on `date` (YYYY.M.D, or with the hour). */
export async function loadStates(files: GameFiles, date = "1936.1.1"): Promise<Map<number, StateDefinition>> {
  const states = new Map<number, StateDefinition>();
  const start = startNumber(date);
  for (const file of await files.parseFolder("history/states")) {
    for (const block of file.blocks("state")) {
      const id = block.number("id");
      if (id === undefined || !Number.isInteger(id) || id <= 0 || id > 65535) continue;
      const state: StateDefinition = {
        id,
        name: block.text("name") ?? `STATE_${id}`,
        provinces: (block.block("provinces")?.items() ?? []).map(asNumber).filter((province) => province !== undefined),
        impassable: block.text("impassable") === "yes",
        owner: null,
        mainProvince: null,
        victoryPoints: 0,
        buildings: {},
        inProvinces: {},
        resources: {},
        category: block.text("state_category") ?? null,
        landmarks: [],
        history: block.block("history") ?? null,
      };
      for (const [resource, amount] of block.block("resources")?.entries() ?? []) {
        if (resource !== null) state.resources[resource] = asNumber(amount) ?? 0;
      }
      const history = block.block("history");
      const cities = new Map<number, number>();
      if (history) {
        applyHistory(state, history, cities);
        const later = [...history.entries()]
          .map(([key, value]) => ({ when: key === null ? null : dateNumber(key), value }))
          .filter((entry) => entry.when !== null && entry.when <= start && entry.value instanceof Block)
          .sort((a, b) => a.when! - b.when!);
        for (const entry of later) applyHistory(state, entry.value as Block, cities);
      }
      const ranked = [...cities].filter(([province]) => state.provinces.includes(province)).sort((a, b) => b[1] - a[1]);
      state.mainProvince = ranked[0]?.[0] ?? state.provinces[0] ?? null;
      state.victoryPoints = ranked[0]?.[1] ?? 0;
      states.set(id, state);
    }
  }
  return states;
}
