// The map a game is played on, when it isn't its mode's own. The game carries
// it from the day it is scheduled, so nothing done to the saved map later
// changes a game. The bot reads the same fields (_nation_mode).

export interface GameMap {
  id: string;
  name: string;
  /** Playable nations. A nation's name is also its reservation. */
  nations: string[];
  /** The nations' tags on the map, in the same order. */
  tags: string[];
  /** Names of the majors among them. */
  majors: string[];
  /** The mod's game mode it comes with (modModes). Not there: a host picked it. */
  mode?: string;
}

/** What the live map needs to draw it. */
export interface DrawnMap {
  id: string;
  name: string;
  majorTags: string[];
}

/** A map as the game setup page holds it. */
export interface PickedMap extends DrawnMap {
  /** On the map, but nobody can play them. */
  notPlayable: string[];
}

export const MAP_ID = /^[0-9a-f]{32}$/;
/** Servers whose games can be played on custom maps: TommyKay's and
 * GameMaster's test server. The bot checks this too (CUSTOM_MAPS_GUILD_IDS). */
const OPEN_ON: ReadonlySet<string> = new Set(["341585283881631744", "1434977277115891725"]);

export const canPlayCustomMaps = (guildId: string) => OPEN_ON.has(guildId);

const texts = (value: unknown): string[] => (Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : []);

/** A game's custom_map, as stored. Null: it is played on its mode's map. */
export function readGameMap(raw: unknown): GameMap | null {
  let value = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (typeof value !== "object" || value === null) return null;
  const { id, name, nations, tags, majors, mode } = value as Record<string, unknown>;
  if (typeof id !== "string" || !MAP_ID.test(id) || typeof name !== "string") return null;
  const map = { id, name, nations: texts(nations), tags: texts(tags), majors: texts(majors), ...(typeof mode === "string" && mode && { mode }) };
  return map.nations.length > 0 && map.tags.length === map.nations.length ? map : null;
}

export function drawnMap({ id, name, nations, tags, majors }: GameMap): DrawnMap {
  return { id, name, majorTags: tags.filter((_, index) => majors.includes(nations[index])) };
}

export const pickedMap = (map: GameMap, notPlayable: string[]): PickedMap => ({ ...drawnMap(map), notPlayable });

export interface NationLists {
  majors: string[];
  minors: string[];
}

export function nationLists({ nations, majors }: GameMap): NationLists {
  return { majors: nations.filter((nation) => majors.includes(nation)), minors: nations.filter((nation) => !majors.includes(nation)) };
}

/** The reservation for a nation of this map, by its tag, else by its name.
 * Co-op endings stay. Null: nobody can play that here. */
export function slotOnMap(map: GameMap, tag: string | null | undefined, slot: string): string | null {
  if (slot.startsWith("_FILL_")) return slot;
  const cut = slot.indexOf("_coop");
  const base = cut < 0 ? slot : slot.slice(0, cut);
  const ending = cut < 0 ? "" : slot.slice(cut);
  if (!tag && map.nations.includes(base)) return slot;
  const nation = map.nations[map.tags.indexOf(tag || base.toUpperCase())];
  return nation === undefined ? null : nation + ending;
}
