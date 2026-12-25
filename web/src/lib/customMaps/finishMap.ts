// From the map on a host's screen to one that games can be played on.
import type { CustomMap } from "../mapReader/customMap.ts";
import { toSiteMap } from "../mapReader/siteShape.ts";
import { PART_SIZE } from "../modLibrary/libraryTypes.ts";
import { nameClashes, uniqueNames } from "./nationNames.ts";
import { pictureAddress, type MapContents, type SavedMap, type SavedNation } from "./savedMap.ts";

/** The game's own majors, which players look for first. */
const USUAL_MAJORS = new Set(["ENG", "FRA", "GER", "ITA", "JAP", "SOV", "USA"]);
/** A usual major has to be among this many strongest to still count as one. */
const STRONG = 15;
/** Flags are shown larger than the game draws them. */
const FLAG_WIDTH = 256;
/** Pictures asked for at the same time. */
const AT_ONCE = 24;

/** What the host starts from: every nation on the map is playable. Majors are
 * the usual ones, and the strongest others in place of those that fell. */
export function suggestNations(map: CustomMap): SavedNation[] {
  const drawn = new Set(map.map.features.map((feature) => feature.properties.tag));
  const nations = Object.values(map.nations).filter((nation) => drawn.has(nation.tag));
  const names = uniqueNames(nations);
  const factories = ({ industry }: (typeof nations)[number]) => industry.civilianFactories + industry.militaryFactories + industry.navalDockyards;
  const strongest = [...nations].sort((a, b) => factories(b) - factories(a) || a.tag.localeCompare(b.tag)).map((nation) => nation.tag);
  const usual = strongest.slice(0, STRONG).filter((tag) => USUAL_MAJORS.has(tag));
  const majors = new Set([...new Set([...usual, ...strongest])].slice(0, USUAL_MAJORS.size));
  return nations
    .map(({ tag }) => ({ tag, name: names.get(tag) ?? tag, playable: true, major: majors.has(tag) }))
    .sort((a, b) => Number(b.major) - Number(a.major) || a.name.localeCompare(b.name));
}

/** What the host decided about a nation. A name or color only when it isn't
 * the game's own. */
export type Choice = Pick<SavedNation, "playable" | "major" | "color"> & { name?: string };

export const choiceOf = ({ name, gameName, playable, major, color }: SavedNation): Choice => ({ playable, major, ...(color && { color }), ...(gameName && { name }) });

/** The nations as the game has them, with what the host decided. */
export function withChoices(nations: readonly SavedNation[], chosen: ReadonlyMap<string, Choice>): SavedNation[] {
  let now = nations.map((nation): SavedNation => {
    const choice = chosen.get(nation.tag);
    const renamed = choice?.name && choice.name !== nation.name;
    return { ...nation, ...choice, name: choice?.name ?? nation.name, ...(renamed && { gameName: nation.name }) };
  });
  // An update of the mods can bring a nation that has this name by itself.
  for (;;) {
    const taken = new Set(nameClashes(now).filter((nation) => nation.gameName).map((nation) => nation.tag));
    if (taken.size === 0) return now;
    now = now.map(({ gameName, ...nation }) => (taken.has(nation.tag) ? { ...nation, name: gameName ?? nation.name } : { ...nation, ...(gameName && { gameName }) }));
  }
}

/** For changing the map later: the game's own colors where the host picked others. */
export function withGameColors({ map }: Pick<CustomMap, "map">, nations: readonly SavedNation[]): SavedNation[] {
  const own = new Map(map.features.map(({ properties }) => [properties.tag, properties.color]));
  return nations.map((nation) => (nation.color ? { ...nation, gameColor: own.get(nation.tag) } : nation));
}

export interface PackedPictures {
  files: Map<string, Blob>;
  /** Path in the game files → its place in ours. */
  places: Map<string, string>;
  /** The same for those that were `ready`: other sizes of maybe the same. */
  readyPlaces: Map<string, string>;
}

/** Every picture the map uses, back to back in a few large files. */
export async function packPictures(
  map: CustomMap,
  picture: (path: string, width?: number) => Promise<Blob | null>,
  progress: (done: number, total: number) => void = () => {},
  /** Pictures of its focus trees that are made already. */
  ready: ReadonlyMap<string, Blob> = new Map(),
): Promise<PackedPictures> {
  const flags = new Set(Object.values(map.nations).map((nation) => nation.flag));
  // Neighbors in the library are neighbors by name.
  const paths = [...new Set(map.pictures)].sort();
  const found = new Map<string, Blob>();
  let next = 0;
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      while (next < paths.length) {
        const path = paths[next++];
        const blob = await picture(path, flags.has(path) ? FLAG_WIDTH : undefined).catch(() => null);
        if (blob) found.set(path, blob);
        progress(found.size, paths.length);
      }
    }),
  );
  const files = new Map<string, Blob>();
  const places = new Map<string, string>();
  let parts: Blob[] = [];
  let size = 0;
  const close = () => {
    if (size > 0) files.set(`pictures-${files.size}`, new Blob(parts));
    parts = [];
    size = 0;
  };
  const add = (path: string, blob: Blob | undefined, into: Map<string, string>) => {
    if (!blob || blob.size > PART_SIZE) return;
    if (size + blob.size > PART_SIZE) close();
    into.set(path, `pictures-${files.size}:${size}:${blob.size}`);
    parts.push(blob);
    size += blob.size;
  };
  for (const path of paths) add(path, found.get(path), places);
  const readyPlaces = new Map<string, string>();
  for (const [path, blob] of ready) add(path, blob, readyPlaces);
  close();
  return { files, places, readyPlaces };
}

export type AboutMap = Pick<SavedMap, "id" | "name" | "date" | "mods" | "nations" | "pictures" | "water">;

/** What is sent: the map as the live page loads it, with the host's names and colors. */
export function finishMap(map: CustomMap, about: AboutMap, places: ReadonlyMap<string, string>): MapContents {
  const place = (path: string) => (places.has(path) ? pictureAddress(about.id, places.get(path) as string) : "");
  const site = toSiteMap(map, place, { flag: () => "", portrait: () => "" });
  const chosen = new Map(about.nations.map((nation) => [nation.tag, nation]));
  return {
    map: {
      ...site.map,
      ...(about.water && { water: about.water }),
      features: site.map.features.map((feature) => {
        const nation = chosen.get(feature.properties.tag);
        if (!nation) return feature;
        const { name, color } = nation;
        return { ...feature, properties: { ...feature.properties, name, slot_key: name, ...(color && { color, painted: true as const }) } };
      }),
    },
    scenario: { ...site.scenario, capitals: site.capitals },
  };
}
