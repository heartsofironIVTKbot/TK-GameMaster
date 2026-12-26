// What the server accepts when a host saves a finished map.
import { promisify } from "node:util";
import { gunzip, gzip } from "node:zlib";
import { LibraryRequestError, type UploadMeter } from "../modLibrary/libraryRequests.ts";
import type { LibraryStore } from "../modLibrary/libraryStore.ts";
import { packsBehind, PART_SIZE, type LibraryPerson } from "../modLibrary/libraryTypes.ts";
import { MAP_ID } from "./gameMap.ts";
import type { MapCollection } from "../mapReader/customMap.ts";
import { isModeMap } from "../mapEditions/editionTypes.ts";
import { mapAddress, PICTURES_NAME, readContents, readSavedMap, SavedMapError, type ListedMap, type SavedMap } from "./savedMap.ts";
import type { SavedMapStore, StoredFile } from "./savedMapStore.ts";
import { readTreeLine, TREES_NAME } from "./savedTrees.ts";

const unpack = promisify(gunzip);
const pack = promisify(gzip);
const DAY = 24 * 60 * 60 * 1000;
/** Of the free 10 GB, next to the mods' LIBRARY_LIMIT: some 250 maps. */
export const MAPS_LIMIT = 2.5e9;
/** What a host changed on a saved map: a line for each nation. */
export const CHANGE_SIZE = 200e3;
/** The drawing and nations together, compressed and not. */
export const DRAWING_SIZE = 12e6;
const UNPACKED_SIZE = 80e6;
/** One file of focus trees, unpacked: a browser starts another after 8 MB. */
const TREES_SIZE = 24e6;
/** A removed or replaced map stays this long for the games that are played on it. */
const KEEP_REMOVED = 60 * DAY;
/** Of each built-in map: the newest, and what an undo goes back to. */
const KEEP_EDITIONS = 3;
/** The last one taken back says not to make that one again. */
const KEEP_UNDONE = 1;
/** Someone may still look at one that was replaced. */
const OPEN_PAGES = 3 * DAY;

export interface MapUser {
  id: string;
  /** The server they are on now. */
  guildId: string;
  /** Host Management there. */
  isStaff: boolean;
  /** GameMaster's owner, whose the maps of mods' game modes are. */
  isOwner?: boolean;
}

const refuse = (status: number, message: string): never => {
  throw new LibraryRequestError(status, message);
};

/** Pictures or focus trees, before the map itself. Says how large it is now,
 * and of trees where each nation's is. */
export async function acceptPart(
  store: SavedMapStore, person: LibraryPerson, meter: UploadMeter, id: string, name: string, bytes: Uint8Array,
): Promise<{ places: Record<string, string>; size: number }> {
  const isTrees = TREES_NAME.test(name);
  if (!MAP_ID.test(id) || !(isTrees || PICTURES_NAME.test(name))) refuse(404, "No such file");
  if (bytes.length === 0 || bytes.length > PART_SIZE) refuse(413, "This part of the map is empty or too big");
  // A saved map never changes: games are played on it.
  if (await store.find(id)) refuse(409, "This map is saved already");
  if (!meter.add(person.id, bytes.length)) refuse(429, "You have added a lot today. Try again tomorrow.");
  const { places, file } = isTrees ? await packTrees(name, bytes) : { places: {}, file: bytes };
  await checkRoom(store, () => file.length);
  await store.putPart(id, name, file);
  return { places, size: file.length };
}

async function checkRoom(store: SavedMapStore, needed: (stored: readonly StoredFile[]) => number): Promise<void> {
  const stored = await store.stored();
  if (stored.reduce((sum, part) => sum + part.size, 0) + needed(stored) > MAPS_LIMIT) refuse(507, "There is no room for more maps. Remove one you no longer need.");
}

/** From one gzip of many nations to one of each, so that a player only loads
 * the nation they look at. */
async function packTrees(name: string, bytes: Uint8Array): Promise<{ places: Record<string, string>; file: Uint8Array }> {
  const damaged = (): never => refuse(400, "The focus trees were damaged on the way. Try again.");
  const text = await unpack(bytes, { maxOutputLength: TREES_SIZE }).then((plain) => plain.toString("utf8"), damaged);
  const places: Record<string, string> = {};
  const parts: Uint8Array[] = [];
  let size = 0;
  const add = async (value: unknown) => {
    const part = await pack(JSON.stringify(value));
    const place = `${name}:${size}:${part.length}`;
    parts.push(part);
    size += part.length;
    return place;
  };
  for (const line of text.split("\n")) {
    const sent = readTreeLine(line);
    // One nation less is better than a map without any tree.
    if (!sent) console.warn(`[custom-maps] a focus tree was left out: ${line.slice(0, 40)}`);
    else places[sent.tag] = await add({ ...(sent.tree as object), ...(sent.gains !== undefined && { gains: await add(sent.gains) }) });
  }
  if (parts.length === 0) return damaged();
  return { places, file: Buffer.concat(parts) };
}

/** `body`: { about, map, scenario } as gzipped JSON, after its other parts.
 * `library`: where the icons of its focus trees are. */
export async function acceptMap(store: SavedMapStore, library: Pick<LibraryStore, "versions">, person: LibraryPerson, body: Uint8Array, now = Date.now()): Promise<SavedMap> {
  const sent = await openSent(body);
  return refused(async () => {
    const saved = readSavedMap(sent.about, person, now);
    const { map, scenario } = readContents(sent, saved);
    await checkArrived(store, library, saved);
    await store.save(saved, { map, nations: scenario });
    return saved;
  });
}

/** What became of the map that was changed: off the list now, someone else's
 * and still on it, or changed or removed by someone in the meantime. */
export type OlderMap = "replaced" | "stays" | "gone";

/** The map of a mod's game mode, for someone who may change it. */
const isOwnersMode = (saved: SavedMap, person: MapUser) => person.isOwner === true && saved.edition !== undefined && isModeMap(saved.edition.map);

/** A saved map with other names, colors, water or playable nations. Games are
 * played on the one there is, so this is a copy that takes its place on the
 * list, for the same hosts. It is made here: only what changed is sent, and the
 * pictures and focus trees stay where they are. */
export async function changeMap(
  store: SavedMapStore, person: MapUser & LibraryPerson, guildIds: readonly string[], id: string, sent: unknown, newId: string, now = Date.now(),
): Promise<{ saved: SavedMap; older: OlderMap }> {
  const old = await store.find(id);
  const ofMode = old !== null && isOwnersMode(old, person);
  if (!old || (!ofMode && (old.edition || !maySee(old, person, guildIds)))) return refuse(404, "This map is gone.");
  const [drawing, contents] = await Promise.all([store.text(id, "map"), store.text(id, "nations")]);
  if (!drawing || !contents) return refuse(404, "This map is gone.");
  const { name, nations, water } = (sent ?? {}) as Record<string, unknown>;
  const map = JSON.parse(drawing) as MapCollection;
  const replaces = !old.removedAt && (ofMode || mayRemove(old, person));
  const before = new Map(old.nations.map((nation) => [nation.tag, nation]));
  const gameColors = new Map(map.features.map(({ properties: { tag, color } }) => [tag, before.get(tag)?.gameColor ?? color]));
  const saved = await refused(async (): Promise<SavedMap> => {
    const read = readSavedMap(
      { id: newId, name, date: old.date, mods: old.mods, nations, ...(water != null && { water }), pictures: old.pictures, ...(old.recipe && { recipe: old.recipe }) },
      { id: person.id, name: person.name, guildId: replaces ? old.addedBy.guildId : person.guildId }, now,
    );
    return {
      ...read, ...(old.trees && { trees: old.trees, icons: old.icons }), ...(old.edition && { edition: old.edition }), partsOf: old.partsOf ?? old.id,
      nations: read.nations.map(({ tag, name: called, playable, major, color }) => {
        const was = before.get(tag);
        const gameName = was?.gameName ?? was?.name;
        return { tag, name: called, ...(gameName !== called && { gameName }), playable, major, ...(color && { color, gameColor: gameColors.get(tag) }) };
      }),
    };
  });
  const colors = new Map(saved.nations.map((nation) => [nation.tag, nation.color ?? gameColors.get(nation.tag)]));
  const files = await refused(async () => readContents({
    map: { ...map, features: map.features.map((feature) => ({ ...feature, properties: { ...feature.properties, color: colors.get(feature.properties.tag) ?? feature.properties.color } })) },
    scenario: JSON.parse(contents.replaceAll(`${mapAddress(id)}/`, `${mapAddress(newId)}/`)),
  }, saved));
  await checkRoom(store, (stored) => stored.filter((file) => file.id === id && !PICTURES_NAME.test(file.name) && !TREES_NAME.test(file.name)).reduce((sum, file) => sum + file.size, 0));
  await store.save(saved, { map: files.map, nations: files.scenario });
  // Of a mode's maps the newest counts.
  if (ofMode) return { saved, older: "replaced" };
  if (!replaces) return { saved, older: old.removedAt ? "gone" : "stays" };
  // The copy is safe by now: at worst both are on the list.
  const older = await store.relabel({ ...old, removedAt: now }).then((): OlderMap => "replaced", (error: unknown): OlderMap => {
    console.error("[custom-maps] the older map stayed on the list:", error);
    return "stays";
  });
  return { saved, older };
}

export async function openSent(body: Uint8Array): Promise<{ about?: unknown; scenario?: unknown }> {
  if (body.length === 0 || body.length > DRAWING_SIZE) refuse(413, "This map is too big to save");
  try {
    return JSON.parse((await unpack(body, { maxOutputLength: UNPACKED_SIZE })).toString("utf8")) as { about?: unknown; scenario?: unknown };
  } catch {
    return refuse(400, "This map was damaged on the way. Try again.");
  }
}

/** What the checks find wrong, as an answer for whoever sent it. */
export async function refused<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof SavedMapError) return refuse(400, error.message);
    throw error;
  }
}

/** Whether its other parts are here, and which library files its icons are in. */
export async function checkArrived(store: SavedMapStore, library: Pick<LibraryStore, "versions">, saved: SavedMap): Promise<void> {
  if (await store.find(saved.id)) refuse(409, "This map is saved already");
  const sizes = new Map((await store.stored()).filter((file) => file.id === saved.id).map((file) => [file.name, file.size]));
  if ([...saved.pictures, ...(saved.trees ?? [])].some((file) => sizes.get(file.name) !== file.size)) refuse(409, "Not everything has arrived yet. Try again.");
  if (saved.icons?.length) {
    const packs = new Map((await library.versions()).flatMap(packsBehind).map((entry) => [entry.fingerprint, entry.files]));
    saved.icons = saved.icons.map(({ fingerprint }) => ({ fingerprint, files: (packs.get(fingerprint) ?? []).filter((file) => file.name.startsWith("icons-")) }));
  }
}

/** Its own maker, and Host Management of the server it was saved on. */
const mayRemove = (saved: SavedMap, person: MapUser) => saved.addedBy.id === person.id || (person.isStaff && saved.addedBy.guildId === person.guildId);

/** Hosts of the server it was saved on, and its own maker. */
const maySee = (saved: SavedMap, person: MapUser, guildIds: readonly string[]) => guildIds.includes(saved.addedBy.guildId) || saved.addedBy.id === person.id;

/** The maps of mods' game modes, for GameMaster's owner to change. */
export const listedModeMaps = (maps: Iterable<SavedMap>): ListedMap[] =>
  [...maps].map(({ id, name, date, mods, nations, water, addedAt, addedBy }) => ({ id, name, date, mods, nations, ...(water && { water }), addedAt, addedBy: addedBy.name, removable: false }));

/** Maps a host can use: those saved on any server they host on. */
export async function mapsFor(store: SavedMapStore, person: MapUser, guildIds: readonly string[]): Promise<ListedMap[]> {
  return (await store.all())
    .filter((saved) => !saved.edition && !saved.removedAt && maySee(saved, person, guildIds))
    .sort((a, b) => b.addedAt - a.addedAt)
    .map((saved) => ({ ...saved, removable: mayRemove(saved, person) }))
    .map(({ id, name, date, mods, nations, water, addedAt, addedBy, recipe, removable }) => ({
      id, name, date, mods, nations, ...(water && { water }), addedAt, addedBy: addedBy.name, ...(recipe && { recipe }), removable,
    }));
}

/** Off the list. */
export async function retireMap(store: SavedMapStore, person: MapUser, id: string, now = Date.now()): Promise<SavedMap> {
  const saved = await store.find(id);
  if (!saved || saved.removedAt || saved.edition) return refuse(404, "This map is gone already.");
  if (!mayRemove(saved, person)) refuse(403, "Only the host who saved this map or Host Management can remove it.");
  const retired = { ...saved, removedAt: now };
  await store.relabel(retired);
  return retired;
}

/** Drop maps removed long ago, older editions of the built-in ones, and
 * pictures of maps that were never finished. A map stays for as long as a
 * changed copy of it shows its pictures and focus trees. `inUse`: of these maps, those
 * players see now, however old they are. */
export async function tidyMaps(store: SavedMapStore, inUse: (maps: readonly SavedMap[]) => Promise<Iterable<string>>, now = Date.now()): Promise<void> {
  const maps = await store.allNow(now);
  const known = new Set(maps.map((saved) => saved.id));
  const shown = new Set(await inUse(maps));
  const editions = maps.filter((saved) => saved.edition).sort((a, b) => b.addedAt - a.addedAt);
  const isOldEdition = (saved: SavedMap) => {
    const alike = editions.filter((other) => other.edition!.map === saved.edition!.map && !other.removedAt === !saved.removedAt);
    const place = alike.indexOf(saved);
    if (shown.has(saved.id) || place < (saved.removedAt ? KEEP_UNDONE : KEEP_EDITIONS)) return false;
    // Games are played on a mode's map, and keep the one they were scheduled with.
    return now - (saved.removedAt ?? alike[place - 1].addedAt) > (isModeMap(saved.edition!.map) ? KEEP_REMOVED : OPEN_PAGES);
  };
  const old = maps.filter((saved) => (saved.edition ? isOldEdition(saved) : saved.removedAt && now - saved.removedAt > KEEP_REMOVED)).map((saved) => saved.id);
  const left = (await store.stored()).filter((file) => !known.has(file.id) && now - file.putAt > DAY).map((file) => file.id);
  const going = new Set([...old, ...left]);
  const shared = new Set(maps.filter((saved) => !going.has(saved.id)).map((saved) => saved.partsOf));
  for (const id of going) if (!shared.has(id)) await store.remove(id);
}
