// Puts everything together: mod files, state shapes and (when there is one) a
// save become a finished live map in the shape the site already uses.
import { TOO_ALIKE } from "../nationColors.ts";
import { colorDistance, fromHex, hsvToRgb, shade, toHex, type Rgb } from "./colors.ts";
import { asText } from "./block.ts";
import { loadDefinitions, plainName, type Definitions, type Ideology } from "./definitions.ts";
import { codes, type Doubt } from "./doubts.ts";
import type { GameFiles } from "./gameFiles.ts";
import { NationBuilder, type Nation } from "./nations.ts";
import type { SaveCountry, SaveData } from "./saveData.ts";
import { spiritDoubts } from "./spiritSources.ts";
import { loadStartDates, readStartOfGame, type StartDate } from "./startOfGame.ts";
import { loadStates, type StateDefinition } from "./states.ts";
import {
  findNeighbors, findProvinceCenters, MapPictureError, outlineGroups, readProvinceDefinitions, readProvincePicture,
  signedArea, traceBorders, type Area, type MapShape, type Point,
} from "./stateShapes.ts";

export interface MapFeature {
  type: "Feature";
  /** `region`: the part of the mod's world its capital is in. `painted`: the
   * host picked its color, so it is drawn exactly like that. */
  properties: { tag: string; name: string; slot_key: string | null; color: string; painted?: true; region?: string };
  geometry: { type: "MultiPolygon"; coordinates: [number, number][][][] };
}

export interface MapCollection {
  type: "FeatureCollection";
  /** The whole world, sea included: left, bottom, right, top. */
  world_bounds?: [number, number, number, number];
  /** Where to open it, when that isn't the middle. */
  open_at?: [number, number];
  /** The water's color, when the host picked another one. */
  water?: string;
  features: MapFeature[];
}

export interface CustomMap {
  /** Where the facts came from. */
  source: "save" | "files";
  /** In-game date shown on the map. */
  date: string | null;
  mods: string[];
  /** Of the mod's map picture, in pixels. */
  size: { width: number; height: number };
  map: MapCollection;
  nations: Record<string, Nation>;
  ideologies: Record<string, Ideology>;
  /** Resource → its name. */
  resources: Record<string, string>;
  /** State number → its name and owner. Null is empty land. */
  states: Record<string, { name: string; owner: string | null }>;
  /** Tag → the nations it shares a border with. */
  neighbors: Record<string, string[]>;
  /** Tag → the capital's place on the map. */
  capitals: Record<string, Point>;
  doubts: Doubt[];
  /** Every picture the nations use, as paths inside the game files. */
  pictures: string[];
}

/** One mod stack, read once. Any number of saves can be turned into maps
 * from it without reading the mod again. */
export interface MapSource {
  files: GameFiles;
  defs: Definitions;
  startDates: StartDate[];
  shape: MapShape;
  provinceCenters: Map<number, Point>;
  /** Province → the name of the continent it is on. */
  continents: Map<number, string>;
}

export const VOID_TAG = "VOID";
const VOID_NAME = "Void";
const VOID_COLOR = "#4b5563";
const SUBJECT_SHADE = 0.18;
const SHADES = [0.14, -0.14, 0.26, -0.26, 0.38, -0.38, 0.5, -0.5];
const EMPTY_LAND_NAME = /\b(neutral zone|no man'?s land|wasteland|unclaimed|uninhabited|uncolonized|void|empty)\b/i;

export type Progress = (step: string, done: number, total: number) => void;

export async function openMapSource(files: GameFiles, progress: Progress = () => {}): Promise<MapSource> {
  progress("Reading the mod files", 0, 3);
  const defs = await loadDefinitions(files);
  const startDates = await loadStartDates(files, (key) => defs.loc.get(key));
  const states = await loadStates(files);
  progress("Reading the map picture", 1, 3);
  const [table, picture, continentFiles] = await Promise.all([
    files.read("map/definition.csv"), files.read("map/provinces.bmp"), files.parseFile("map/continent.txt"),
  ]);
  if (!table || !picture || states.size === 0) {
    throw new MapPictureError('No map found in these folders. The game folder is the one called "Hearts of Iron IV" that holds hoi4.exe.');
  }
  const provinces = readProvinceDefinitions(new TextDecoder().decode(table));
  const image = readProvincePicture(picture, provinces);
  const continentNames = (continentFiles?.block("continents")?.items() ?? []).map((item) => {
    const key = asText(item) ?? "";
    return defs.loc.get(key) || plainName(key);
  });
  const continents = new Map<number, string>();
  for (const { id, land, continent } of provinces.values()) {
    const name = continentNames[continent - 1];
    // Some mods keep one called "None" for land nobody uses.
    if (land && name && name !== "None") continents.set(id, name);
  }
  progress("Drawing the states", 2, 3);
  const land = new Set([...provinces.values()].filter((province) => province.land).map((province) => province.id));
  const stateOf = new Uint16Array(65536);
  for (const state of states.values()) for (const province of state.provinces) if (land.has(province)) stateOf[province] = state.id;
  const shape = traceBorders(image, stateOf);
  const towns = new Set([...states.values()].map((state) => state.mainProvince).filter((province) => province !== null));
  const provinceCenters = findProvinceCenters(image, towns);
  progress("Ready", 3, 3);
  return { files, defs, startDates, shape, provinceCenters, continents };
}

/** The start date meant: the one asked for, or the mod's usual one. */
export const startOf = ({ startDates }: MapSource, date?: string): string =>
  date ?? (startDates.find((entry) => entry.isDefault) ?? startDates[0])?.date ?? "1936.1.1";

/** `save` null means: use the mod's own opening situation on `date`. */
export async function buildCustomMap(source: MapSource, save: SaveData | null, date?: string): Promise<CustomMap> {
  const { files, defs, shape } = source;
  const doubts: Doubt[] = [];
  const start = startOf(source, date);
  const states = await loadStates(files, save?.date ?? start);
  const data = save ?? (await readStartOfGame(files, defs, states, start)).save;
  if (save) doubts.push(...compareWithMods(save, files, states));
  else doubts.push({ kind: "no-save", tag: null });
  doubts.push(...checkStates(states));

  const landmarks = landmarksByCountry(data, states);
  const builder = new NationBuilder(data, defs, landmarks);
  const nations: Record<string, Nation> = {};
  const tags = [...data.countries.keys()].sort();
  for (const tag of tags) nations[tag] = builder.build(data.countries.get(tag)!);
  doubts.push(...builder.doubts, ...(await spiritDoubts(files, builder.nameless, builder.leftOut, tags.length)));
  makeNamesUnique(Object.values(nations), doubts);

  // Group numbers: 1 is empty land, nations follow in alphabetical order.
  const groupOfTag = new Map(tags.map((tag, index) => [tag, index + 2]));
  const groupOf = new Uint16Array(65536);
  for (const id of states.keys()) groupOf[id] = 1;
  const occupied: number[] = [];
  for (const state of data.states) {
    groupOf[state.id] = state.owner ? (groupOfTag.get(state.owner) ?? 1) : 1;
    if (state.occupier) occupied.push(state.id);
  }
  if (occupied.length > 0) doubts.push({ kind: "occupied", tag: null, amount: occupied.length, details: [`States: ${codes(occupied)}.`] });

  const homes = statesFromCapital(nations, data, states);
  const areas = outlineGroups(shape, groupOf);
  const bordering = findNeighbors(shape, groupOf);
  const colors = chooseColors(tags, data, defs, areas, groupOfTag, bordering, doubts);
  const features: MapFeature[] = [];
  for (const tag of tags) {
    const area = areas.get(groupOfTag.get(tag)!);
    if (!area) {
      const own = data.states.filter((state) => state.owner === tag).map((state) => state.id);
      doubts.push({ kind: "no-land", tag, details: [`\`${tag}\` owns ${codes(own)}, and no land in \`history/states\` goes with that.`] });
      continue;
    }
    const nation = nations[tag];
    const drawn = feature(tag, nation.name, nation.name, colors.get(tag)!, area, shape.height);
    const region = homes.get(tag)!.map((id) => source.continents.get(states.get(id)?.mainProvince ?? -1)).find(Boolean);
    if (region) drawn.properties.region = region;
    features.push(drawn);
    if (looksEmpty(nation, data.countries.get(tag)!)) {
      doubts.push({ kind: "empty-land", tag });
    }
  }
  const empty = areas.get(1);
  if (empty) features.push(feature(VOID_TAG, VOID_NAME, null, VOID_COLOR, empty, shape.height));

  const pictures = new Set<string>();
  for (const nation of Object.values(nations)) {
    for (const picture of [nation.flag, nation.portrait, ...nation.spirits.map((spirit) => spirit.icon)]) if (picture) pictures.add(picture);
  }
  return {
    source: save ? "save" : "files",
    date: data.date,
    mods: files.mods.map((mod) => mod.name),
    size: { width: shape.width, height: shape.height },
    map: { type: "FeatureCollection", features },
    nations,
    ideologies: Object.fromEntries(defs.ideologies),
    resources: Object.fromEntries(defs.resources),
    states: Object.fromEntries(
      data.states.map(({ id, owner }) => [id, { name: stateName(states.get(id), id, defs), owner: owner && nations[owner] ? owner : null }]),
    ),
    // Group 1 is empty land.
    neighbors: Object.fromEntries(tags.map((tag) => [tag, [...(bordering.get(groupOfTag.get(tag)!) ?? [])].flatMap((group) => tags[group - 2] ?? []).sort()])),
    capitals: placeCapitals(homes, states, source),
    doubts,
    pictures: [...pictures].sort(),
  };
}

function stateName(state: StateDefinition | undefined, id: number, defs: Definitions): string {
  return (state && defs.loc.get(state.name)) || `State ${id}`;
}

/** A save only makes sense with the mods it was played with. */
function compareWithMods(save: SaveData, files: GameFiles, states: ReadonlyMap<number, StateDefinition>): Doubt[] {
  const doubts: Doubt[] = [];
  const given = new Set(files.mods.map((mod) => mod.name.trim().toLowerCase()));
  const missing = save.mods.filter((name) => !given.has(name.trim().toLowerCase()));
  const played = new Set(save.mods.map((name) => name.trim().toLowerCase()));
  const extra = files.mods.filter((mod) => !played.has(mod.name.trim().toLowerCase())).map((mod) => mod.name);
  const compared = "Mods are compared by the `name` in `descriptor.mod` and the ones listed in the save.";
  if (missing.length > 0) doubts.push({ kind: "missing-mods", tag: null, lines: missing, details: [compared] });
  if (extra.length > 0) doubts.push({ kind: "extra-mods", tag: null, lines: extra, details: [compared] });
  const inSave = new Set(save.states.map((state) => state.id));
  const unknown = save.states.filter((state) => !states.has(state.id)).map((state) => state.id);
  const absent = [...states.keys()].filter((id) => !inSave.has(id));
  if (unknown.length + absent.length > 0) {
    doubts.push({
      kind: "mod-changed", tag: null, amount: unknown.length + absent.length,
      details: [
        ...(unknown.length > 0 ? [`States in the save, but not in \`history/states\`: ${codes(unknown)}.`] : []),
        ...(absent.length > 0 ? [`States in \`history/states\`, but not in the save: ${codes(absent)}.`] : []),
      ],
    });
  }
  return doubts;
}

/** Mistakes in the mod itself that show up on the map. */
function checkStates(states: ReadonlyMap<number, StateDefinition>): Doubt[] {
  const seen = new Map<number, number>();
  const clashes = new Set<number>();
  for (const state of states.values()) {
    for (const province of state.provinces) {
      const other = seen.get(province);
      if (other !== undefined && other !== state.id) clashes.add(state.id).add(other);
      seen.set(province, state.id);
    }
  }
  if (clashes.size === 0) return [];
  return [{ kind: "same-land", tag: null, amount: clashes.size, details: [`States in \`history/states\` that share provinces: ${codes([...clashes])}.`] }];
}

function landmarksByCountry(save: SaveData, states: ReadonlyMap<number, StateDefinition>): Map<string, string[]> {
  const stateOfProvince = new Map<number, number>();
  for (const state of states.values()) for (const province of state.provinces) stateOfProvince.set(province, state.id);
  const holders = new Map(save.states.map((state) => [state.id, state.occupier ?? state.owner]));
  const byCountry = new Map<string, string[]>();
  for (const landmark of save.landmarks) {
    const holder = landmark.holder ?? holders.get(stateOfProvince.get(landmark.province) ?? -1);
    if (!holder) continue;
    const list = byCountry.get(holder);
    if (list) list.push(landmark.building);
    else byCountry.set(holder, [landmark.building]);
  }
  return byCountry;
}

/** Reservations go by nation name, so no two nations may share one. */
function makeNamesUnique(nations: Nation[], doubts: Doubt[]): void {
  const byName = new Map<string, Nation[]>();
  for (const nation of nations) {
    const key = nation.name.toLowerCase();
    byName.set(key, [...(byName.get(key) ?? []), nation]);
  }
  for (const group of byName.values()) {
    if (group.length < 2) continue;
    const name = group[0].name;
    for (const nation of group) nation.name = `${name} (${nation.tag})`;
    for (const { tag } of group) doubts.push({ kind: "same-name", tag, details: [`${codes(group.map((nation) => nation.tag))} are all called "${name}".`] });
  }
}

function looksEmpty(nation: Nation, country: SaveCountry): boolean {
  const { industry, armedForces } = nation;
  const idle = industry.civilianFactories + industry.militaryFactories + industry.navalDockyards + armedForces.divisions === 0;
  return (idle && (!nation.leaderName || nation.name === nation.tag)) || (EMPTY_LAND_NAME.test(nation.name) && country.divisions === 0);
}

/** The game's own color for every nation. Only when neighbors would look the
 * same is one of them made a little lighter or darker. */
function chooseColors(
  tags: readonly string[],
  save: SaveData,
  defs: Definitions,
  areas: ReadonlyMap<number, Area>,
  groupOfTag: ReadonlyMap<string, number>,
  neighbors: ReadonlyMap<number, ReadonlySet<number>>,
  doubts: Doubt[],
): Map<string, string> {
  const own = (country: SaveCountry): Rgb => {
    for (const tag of [country.cosmeticTag, country.tag, country.originalTag]) {
      const color = tag === null ? undefined : defs.colors.byTag.get(tag);
      if (color) return color;
    }
    // Asked once more for every puppet that wears its overlord's color.
    if (!doubts.some(({ kind, tag }) => kind === "no-colour" && tag === country.tag)) doubts.push({ kind: "no-colour", tag: country.tag, details: [`\`${country.tag}\`: no colour in \`common/countries\`.`] });
    // The code's letters pick the color, so it stays the same every time.
    const seed = [...country.tag].reduce((sum, letter) => sum * 31 + letter.charCodeAt(0), 7);
    return hsvToRgb(((seed * 0.381966) % 1 + 1) % 1, 0.5, 0.65);
  };
  const wanted = (tag: string, depth = 0): Rgb => {
    const country = save.countries.get(tag)!;
    const { overlord, autonomy } = country;
    if (overlord && autonomy && depth < 4 && save.countries.has(overlord) && defs.puppetTypes.get(autonomy)?.usesOverlordColor) {
      return shade(wanted(overlord, depth + 1), SUBJECT_SHADE);
    }
    return own(country);
  };
  const size = (tag: string) =>
    (areas.get(groupOfTag.get(tag)!)?.polygons ?? []).reduce((total, polygon) => total + Math.abs(signedArea(polygon[0])), 0);
  const sizes = new Map(tags.map((tag) => [tag, size(tag)]));
  const tagOfGroup = new Map([...groupOfTag].map(([tag, group]) => [group, tag]));
  const chosen = new Map<string, Rgb>();
  // Free nations first, then the largest first: they keep their true color.
  const isSubject = (tag: string) => (save.countries.get(tag)?.overlord ? 1 : 0);
  for (const tag of [...tags].sort((a, b) => isSubject(a) - isSubject(b) || sizes.get(b)! - sizes.get(a)!)) {
    const around: Rgb[] = [];
    for (const group of neighbors.get(groupOfTag.get(tag)!) ?? []) {
      const color = chosen.get(tagOfGroup.get(group) ?? "");
      if (color) around.push(color);
    }
    const closest = (color: Rgb) => Math.min(Infinity, ...around.map((other) => colorDistance(color, other)));
    const base = wanted(tag);
    let best = base;
    if (closest(base) < TOO_ALIKE) {
      for (const amount of SHADES) {
        const option = shade(base, amount);
        if (closest(option) > closest(best)) best = option;
        if (closest(best) >= TOO_ALIKE) break;
      }
    }
    chosen.set(tag, best);
  }
  return new Map([...chosen].map(([tag, color]) => [tag, toHex(fromHex(toHex(color)))]));
}

function feature(tag: string, name: string, slotKey: string | null, color: string, area: Area, height: number): MapFeature {
  return {
    type: "Feature",
    properties: { tag, name, slot_key: slotKey, color },
    geometry: {
      type: "MultiPolygon",
      // The site's maps count upwards from the bottom, pictures downwards.
      coordinates: area.polygons.map((polygon) => polygon.map((ring) => ring.map(([x, y]): [number, number] => [x, height - y]))),
    },
  };
}

/** Each nation's states: the capital, then the most important first. A capital
 * lost to someone else is left out. */
function statesFromCapital(
  nations: Readonly<Record<string, Nation>>,
  save: SaveData,
  states: ReadonlyMap<number, StateDefinition>,
): Map<string, number[]> {
  const owned = new Map(Object.keys(nations).map((tag): [string, number[]] => [tag, []]));
  for (const state of save.states) if (state.owner) owned.get(state.owner)?.push(state.id);
  const worth = (id: number, capital: number | null) => (id === capital ? Infinity : (states.get(id)?.victoryPoints ?? 0));
  for (const [tag, mine] of owned) {
    const { capital } = nations[tag];
    mine.sort((a, b) => (a === b ? 0 : worth(b, capital) - worth(a, capital)));
  }
  return owned;
}

function placeCapitals(
  homes: ReadonlyMap<string, readonly number[]>,
  states: ReadonlyMap<number, StateDefinition>,
  source: MapSource,
): Record<string, Point> {
  const capitals: Record<string, Point> = {};
  for (const [tag, home] of homes) {
    const point = home.map((id) => source.provinceCenters.get(states.get(id)?.mainProvince ?? -1)).find((found) => found !== undefined);
    if (point) capitals[tag] = [point[0], source.shape.height - point[1]];
  }
  return capitals;
}
