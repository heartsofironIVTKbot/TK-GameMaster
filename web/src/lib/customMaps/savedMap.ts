// A finished map as it is stored: what hosts pick from, and the checks on
// everything a browser sends. Players' browsers draw these, so each field is
// rebuilt here and nothing unknown is passed on.
import type { ResourceInfo } from "../../data/resources.ts";
import type { CountryScenarioData, IdeologyInfo, NationalSpirit, NationalSpiritEffect, NationalSpiritTrait } from "../../data/scenarioData.ts";
import type { MapCollection, MapFeature } from "../mapReader/customMap.ts";
import type { Edition } from "../mapEditions/editionTypes.ts";
import { FINGERPRINT, inLoadOrder, printOf, type LibraryMod, type LibraryPerson, type LibraryVersion, type StoredPack } from "../modLibrary/libraryTypes.ts";
import { LONGEST_NAME, nameClashes, plainName } from "./nationNames.ts";
import { MAP_ID, type GameMap } from "./gameMap.ts";
import { ICON_PLACE, TAG, TREE_PLACE, TREES_NAME } from "./savedTrees.ts";

export interface SavedNation {
  tag: string;
  name: string;
  playable: boolean;
  major: boolean;
  /** The game's own name, when the host gave it another one. */
  gameName?: string;
  /** Only when the host picked another one than the game's. */
  color?: string;
  /** And the game's own then. */
  gameColor?: string;
}

export interface MapPart {
  name: string;
  size: number;
}

/** What a map of the first day was made from. A map made from a save has none:
 * the site doesn't keep saves. */
export interface Recipe {
  /** Keys in the mod library, without the game. */
  mods: string[];
  /** Their copies then, as copiesOf gives them. */
  copies: string[];
}

export interface SavedMap {
  id: string;
  name: string;
  /** The in-game date it shows. */
  date: string | null;
  mods: string[];
  nations: SavedNation[];
  /** The water's color, when the host picked another one than the usual. */
  water?: string;
  /** Names and sizes of its picture files. */
  pictures: MapPart[];
  /** The same of its focus trees. Maps from before there were any have none. */
  trees?: MapPart[];
  /** The map whose picture and focus tree files these are, when this one is a
   * changed copy of it. They stay for as long as a copy is there. */
  partsOf?: string;
  /** The library copies whose focus icons its trees show. They stay in the
   * library for as long as the map is there. */
  icons?: StoredPack[];
  addedAt: number;
  addedBy: LibraryPerson;
  /** Taken off the list: no new games, but those that have it keep it. */
  removedAt?: number;
  /** Not a host's own map, but a built-in one made again. It has no drawing. */
  edition?: Edition;
  recipe?: Recipe;
}

/** A saved map as hosts see it. */
export type ListedMap = Pick<SavedMap, "id" | "name" | "date" | "mods" | "nations" | "water" | "addedAt" | "recipe"> & { addedBy: string; removable: boolean };

export interface SavedScenario {
  nations: Record<string, CountryScenarioData>;
  ideologies: Record<string, IdeologyInfo>;
  /** Older maps have none: they show the game's own seven. */
  resources?: Record<string, ResourceInfo>;
  /** Where each capital is: the players' pictures sit there. */
  capitals: Record<string, [number, number]>;
  trees?: SavedTrees;
  /** Of a built-in map: tags of nations that are on it, but no longer in the
   * newest version of its mods. */
  gone?: string[];
}

export interface SavedTrees {
  /** Which moment and mods they show. */
  note: string;
  /** Tag → where its tree is, as in TREE_PLACE. */
  places: Record<string, string>;
}

/** What the live map page loads. */
export interface MapContents {
  map: MapCollection;
  scenario: SavedScenario;
}

export class SavedMapError extends Error {}

export const PICTURES_NAME = /^pictures-[0-3]$/;
/** pictures-0:1024:2048 → which file, from where, how many bytes. */
export const PICTURE_PLACE = /^(pictures-[0-3]):(\d{1,8}):(\d{1,7})$/;
export const MAX_NATIONS = 250;
export const MAX_NAME = 60;
/** Fingerprints a browser may name: the game and its mods. */
const MAX_PACKS = 60;

export const mapAddress = (id: string) => `/api/custom-maps/${id}`;
/** The same files, for players: next.config.ts leads there. Cloudflare keeps
 * these, so the server sends each about once and not once per player. */
export const shownAddress = (id: string) => `/maps/saved/${id}`;
/** Of a nation's focus tree, or of what its focuses add up to. */
export const treeAddress = (id: string, place: string) => `${shownAddress(id)}/tree/${place}.json`;
/** As it is written into a map's nations file. */
export const pictureAddress = (id: string, place: string) => `${mapAddress(id)}/picture/${place}`;
/** That one, for a page to show. */
export const shownPicture = (address: string) => address.replace(/^\/api\/custom-maps\//, "/maps/saved/");

const refuse = (message: string): never => {
  throw new SavedMapError(message);
};
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const record = (value: unknown) => (isRecord(value) ? value : refuse("This map's file is damaged."));
const list = (value: unknown, most: number): unknown[] => (Array.isArray(value) && value.length <= most ? value : refuse("This map's file is damaged."));
const text = (value: unknown, most: number) => (typeof value === "string" ? value.slice(0, most) : "");
const number = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);
const numbers = (value: unknown, most: number) =>
  Object.fromEntries(Object.entries(record(value)).slice(0, most).map(([key, entry]) => [key.slice(0, 80), number(entry)]));

function readNations(value: unknown): SavedNation[] {
  const nations = list(value, MAX_NATIONS).map((entry): SavedNation => {
    const { tag, name, gameName, playable, major, color, gameColor } = record(entry);
    if (typeof tag !== "string" || !TAG.test(tag)) return refuse("A nation on this map has a tag that can't be used.");
    if (typeof name !== "string" || name !== name.trim() || !name || name.length > LONGEST_NAME) return refuse(`${tag} needs a name of at most ${LONGEST_NAME} letters.`);
    if (/_coop|^_FILL_|^Filler/.test(name)) return refuse(`${name} is a name GameMaster keeps for itself.`);
    if (plainName(name) !== name) return refuse(`${tag} has signs in its name that can't be used.`);
    const before = text(gameName, LONGEST_NAME);
    return {
      tag, name, ...(before && before !== name && { gameName: before }), playable: playable === true, major: playable === true && major === true,
      ...(color !== undefined && { color: readColor(color), ...(gameColor !== undefined && { gameColor: readColor(gameColor) }) }),
    };
  });
  if (new Set(nations.map((nation) => nation.tag)).size !== nations.length) refuse("Two nations on this map have the same tag.");
  const clash = nameClashes(nations)[0];
  if (clash) refuse(`${clash.name} is too close to another nation's name.`);
  if (!nations.some((nation) => nation.playable)) refuse("Tick at least one playable nation.");
  return nations;
}

/** Says which copies of the game and mods a map is made from. */
export const copiesOf = (versions: readonly Pick<LibraryVersion, "fingerprint" | "print" | "focuses">[]): string[] =>
  versions.flatMap((version) => [printOf(version), version.focuses ? printOf(version.focuses) : ""]);

/** The game and mods to make this map again with. Null when the library has
 * nothing newer than it shows, or lacks one of them. */
export function newerMods({ recipe }: Pick<SavedMap, "recipe">, library: readonly LibraryMod[]): LibraryMod[] | null {
  if (!recipe) return null;
  const game = library.find((mod) => mod.isGame);
  const mods = recipe.mods.flatMap((key) => library.find((mod) => !mod.isGame && mod.key === key) ?? []);
  if (!game || mods.length !== recipe.mods.length) return null;
  const copies = copiesOf([game, ...mods].map((mod) => mod.versions[0]));
  const isSame = copies.length === recipe.copies.length && copies.every((copy, index) => copy === recipe.copies[index]);
  return isSame ? null : [game, ...inLoadOrder(library.filter((mod) => mods.includes(mod)), library)];
}

function readRecipe(value: unknown): Recipe {
  const { mods, copies } = record(value);
  return {
    mods: list(mods, 100).map((key) => text(key, 200)),
    copies: list(copies, 202).map((copy) => (copy === "" || (typeof copy === "string" && FINGERPRINT.test(copy)) ? copy : refuse("Not a valid list of mods."))),
  };
}

/** The map's own facts, without its drawing. `fixed`: its nations, when they
 * are not for the sender to say. */
export function readSavedMap(value: unknown, person: LibraryPerson, now: number, fixed?: SavedNation[]): SavedMap {
  const { id, name, date, mods, nations, water, pictures, trees, packs, recipe } = record(value);
  if (typeof id !== "string" || !MAP_ID.test(id)) return refuse("Not a valid map.");
  if (typeof name !== "string" || !name.trim() || name.trim().length > MAX_NAME) return refuse(`Give the map a name of at most ${MAX_NAME} letters.`);
  const parts = (sent: unknown, most: number, pattern: RegExp) =>
    list(sent, most).map((entry): MapPart => {
      const { name: file, size } = record(entry);
      return typeof file === "string" && pattern.test(file) && number(size) > 0 ? { name: file, size: number(size) } : refuse("Not a valid file list.");
    });
  return {
    id, name: name.trim(), date: typeof date === "string" ? date.slice(0, 40) : null,
    mods: list(mods, 100).map((mod) => text(mod, 200)), nations: fixed ?? readNations(nations), ...(!fixed && water !== undefined && { water: readColor(water) }), pictures: parts(pictures, 4, PICTURES_NAME),
    ...(trees !== undefined && {
      trees: parts(trees, 100, TREES_NAME),
      // Which files they have is for the library to say.
      icons: list(packs, MAX_PACKS).map((pack) => (typeof pack === "string" && FINGERPRINT.test(pack) ? { fingerprint: pack, files: [] } : refuse("Not a valid file list."))),
    }),
    ...(recipe !== undefined && { recipe: readRecipe(recipe) }),
    addedAt: now, addedBy: person,
  };
}

/** Pictures come from the map's own files. Empty: the page draws a stand-in. */
function readPicture(value: unknown, saved: SavedMap): string {
  if (value === "" || value === undefined || value === null) return "";
  const start = pictureAddress(saved.id, "");
  if (typeof value !== "string" || !value.startsWith(start) || !findPicture(saved, value.slice(start.length))) return refuse("A picture on this map isn't one of its own.");
  return value;
}

export interface Piece {
  name: string;
  start: number;
  size: number;
}

function findPiece(files: readonly MapPart[] | undefined, name: string, start: number, size: number): Piece | null {
  const file = files?.find((entry) => entry.name === name);
  return file && size > 0 && start + size <= file.size ? { name, start, size } : null;
}

/** Null: this map has no such picture. */
export function findPicture(saved: SavedMap, place: string): Piece | null {
  const [, name, start, size] = PICTURE_PLACE.exec(place) ?? [];
  return findPiece(saved.pictures, name, Number(start), Number(size));
}

/** One nation's focus tree. */
export function findTree(saved: SavedMap, place: string): Piece | null {
  const [, name, start, size] = TREE_PLACE.exec(place) ?? [];
  return findPiece(saved.trees, name, Number(start), Number(size));
}

/** A focus icon, which is in the mod library. */
export function findIcon(saved: SavedMap, place: string): (Piece & { fingerprint: string }) | null {
  const [, index, name, start, size] = ICON_PLACE.exec(place) ?? [];
  const pack = saved.icons?.[Number(index)];
  const found = findPiece(pack?.files, name, Number(start), Number(size));
  return found && { ...found, fingerprint: pack!.fingerprint };
}

function readEffects(value: unknown): NationalSpiritEffect[] {
  return list(value ?? [], 200).map((entry) => {
    const { key, label, value: amount, percent, kind, yellow, decimals } = record(entry);
    const effect: NationalSpiritEffect = { key: text(key, 120), label: text(label, 200), value: typeof amount === "string" ? amount.slice(0, 80) : number(amount) };
    if (percent === true || percent === "direct") effect.percent = percent;
    if (kind === "good" || kind === "bad" || kind === "neutral") effect.kind = kind;
    if (yellow === true) effect.yellow = true;
    if (typeof decimals === "number" && decimals >= 0 && decimals <= 6) effect.decimals = Math.floor(decimals);
    return effect;
  });
}

function readSpirit(value: unknown, saved: SavedMap): NationalSpirit {
  const { id, name, description, iconUrl, effects, traits } = record(value);
  const spirit: NationalSpirit = { id: text(id, 120), name: text(name, 200), description: text(description, 4000) };
  const icon = readPicture(iconUrl, saved);
  if (icon) spirit.iconUrl = icon;
  if (effects) spirit.effects = readEffects(effects);
  if (traits) {
    spirit.traits = list(traits, 40).map((entry): NationalSpiritTrait => {
      const trait = record(entry);
      return { id: text(trait.id, 120), name: text(trait.name, 200), effects: readEffects(trait.effects) };
    });
  }
  return spirit;
}

export function readScenario(value: unknown, saved: SavedMap): SavedScenario {
  const { nations, ideologies, resources: kinds, capitals, trees } = record(value);
  const places = record(capitals);
  const known = record(nations);
  return {
    nations: Object.fromEntries(
      saved.nations.map(({ tag, name }): [string, CountryScenarioData] => {
        const nation = record(known[tag]);
        const [leader, ideology, industry, resources, forces] = [nation.leader, nation.ideology, nation.industry, nation.resources, nation.armedForces].map(record);
        return [tag, {
          name, tag, flagUrl: readPicture(nation.flagUrl, saved),
          leader: { name: text(leader.name, 200), portraitUrl: readPicture(leader.portraitUrl, saved) },
          ideology: { name: text(ideology.name, 120), rulingPartyShare: number(ideology.rulingPartyShare), breakdown: numbers(ideology.breakdown, 40) },
          stability: number(nation.stability), warSupport: number(nation.warSupport),
          nationalSpirits: list(nation.nationalSpirits, 200).map((spirit) => readSpirit(spirit, saved)),
          industry: {
            civilianFactories: number(industry.civilianFactories), militaryFactories: number(industry.militaryFactories), navalDockyards: number(industry.navalDockyards),
          },
          resources: numbers(resources, 40),
          armedForces: {
            divisions: number(forces.divisions), fieldManpower: number(forces.fieldManpower),
            totalWarships: number(forces.totalWarships), totalAircraft: number(forces.totalAircraft),
          },
        }];
      }),
    ),
    ideologies: Object.fromEntries(
      Object.entries(record(ideologies)).slice(0, 40).map(([key, entry]): [string, IdeologyInfo] => {
        const { name, color, family } = record(entry);
        return [key.slice(0, 80), {
          name: text(name, 120), color: readColor(color),
          family: family === "democratic" || family === "fascism" || family === "communism" ? family : "nonAligned",
        }];
      }),
    ),
    ...(kinds !== undefined && {
      resources: Object.fromEntries(
        Object.entries(record(kinds)).slice(0, 40).map(([key, entry]): [string, ResourceInfo] => {
          const { name, color } = record(entry);
          return [key.slice(0, 80), { name: text(name, 60), color: readColor(color) }];
        }),
      ),
    }),
    capitals: Object.fromEntries(saved.nations.filter(({ tag }) => places[tag]).map(({ tag }) => [tag, readPoint(places[tag])])),
    ...(trees !== undefined && { trees: readTrees(trees, saved) }),
  };
}

function readTrees(value: unknown, saved: SavedMap): SavedTrees {
  const { note, places } = record(value);
  const known = record(places);
  return {
    note: text(note, 200),
    places: Object.fromEntries(
      saved.nations.flatMap(({ tag }) => {
        const place = known[tag];
        if (place === undefined) return [];
        return typeof place === "string" && findTree(saved, place) ? [[tag, place]] : refuse("A focus tree on this map isn't one of its own.");
      }),
    ),
  };
}

const readColor = (value: unknown) => (typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value : refuse("A color on this map can't be used."));

function readPoint(value: unknown): [number, number] {
  const [x, y] = list(value, 2);
  return typeof x === "number" && typeof y === "number" && Math.abs(x) < 1e5 && Math.abs(y) < 1e5 ? [x, y] : refuse("This map's drawing is damaged.");
}

function readWorld(value: unknown): [number, number, number, number] {
  const corners = list(value, 4);
  const [left, bottom, right, top] = [...readPoint(corners.slice(0, 2)), ...readPoint(corners.slice(2))];
  return left < right && bottom < top ? [left, bottom, right, top] : refuse("This map's drawing is damaged.");
}

function readMap(value: unknown, saved: SavedMap): MapCollection {
  const names = new Map(saved.nations.map(({ tag, name }) => [tag, name]));
  const painted = new Set(saved.nations.filter((nation) => nation.color).map((nation) => nation.tag));
  const { features: shapes, world_bounds: world, open_at: middle } = record(value);
  const features = list(shapes, MAX_NATIONS + 1).map((entry): MapFeature => {
    const { properties, geometry } = record(entry);
    const { tag, slot_key: slot, color, region } = record(properties);
    if (typeof tag !== "string") return refuse("This map's drawing is damaged.");
    // Empty land has no reservation. Everything else is one of the nations.
    const name = slot === null ? "Void" : (names.get(tag) ?? refuse(`${tag} is drawn, but it isn't on the list.`));
    return {
      type: "Feature",
      properties: {
        tag: tag.slice(0, 8), name, slot_key: slot === null ? null : name, color: readColor(color),
        ...(slot !== null && painted.has(tag) && { painted: true as const }),
        ...(typeof region === "string" && region.trim() && { region: region.trim().slice(0, 40) }),
      },
      geometry: {
        type: "MultiPolygon",
        coordinates: list(record(geometry).coordinates, 20_000).map((polygon) => list(polygon, 5_000).map((ring) => list(ring, 200_000).map(readPoint))),
      },
    };
  });
  const drawn = new Set(features.map((feature) => feature.properties.tag));
  const missing = saved.nations.find((nation) => !drawn.has(nation.tag));
  if (missing) refuse(`${missing.name} isn't drawn on this map.`);
  return {
    type: "FeatureCollection",
    ...(world !== undefined && { world_bounds: readWorld(world) }),
    ...(middle !== undefined && { open_at: readPoint(middle) }),
    ...(saved.water && { water: saved.water }),
    features,
  };
}

export function readContents(value: unknown, saved: SavedMap): MapContents {
  const { map, scenario } = record(value);
  return { map: readMap(map, saved), scenario: readScenario(scenario, saved) };
}

/** What a game scheduled on this map carries, and the nations nobody plays. */
export function forGame({ id, name, nations }: Pick<SavedMap, "id" | "name" | "nations">): { map: GameMap; notPlayable: string[] } {
  const playable = nations.filter((nation) => nation.playable);
  return {
    map: {
      id, name, nations: playable.map((nation) => nation.name), tags: playable.map((nation) => nation.tag),
      majors: playable.filter((nation) => nation.major).map((nation) => nation.name),
    },
    notPlayable: nations.filter((nation) => !nation.playable).map((nation) => nation.name),
  };
}
