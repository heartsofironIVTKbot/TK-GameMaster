// The map that comes with a mod's game mode: which mods get one, how each
// stands, and what the server accepts as a new one. Someone's browser makes it
// from the mod's first day, like the built-in maps made again (mapEditions).
import { readContents, readSavedMap, type SavedMap, type SavedNation } from "../customMaps/savedMap.ts";
import { checkArrived, openSent, refused } from "../customMaps/savedMapRequests.ts";
import type { SavedMapStore } from "../customMaps/savedMapStore.ts";
import { checkChanges, checkMaker, liveEdition, stateOf, wantedFor, type Leases, type SavedEdition } from "../mapEditions/editions.ts";
import { isModeMap, isSameSources, modeMapId, type MapState, type ModeMapId } from "../mapEditions/editionTypes.ts";
import { MODS_WITH_MODE } from "../mapVersions.ts";
import { LibraryRequestError } from "../modLibrary/libraryRequests.ts";
import type { Sender } from "../modLibrary/libraryReview.ts";
import type { LibraryStore } from "../modLibrary/libraryStore.ts";
import { groupVersions, type LibraryMod, type LibraryVersion } from "../modLibrary/libraryTypes.ts";

const refuse = (status: number, message: string): never => {
  throw new LibraryRequestError(status, message);
};

/** Mods that are a game mode of their own: main mods on Steam, without those
 * of the modes that come with GameMaster. `guildId`: also the new ones this
 * server sent, which still wait for the owner's yes. */
export const modesOwnMods = (versions: readonly LibraryVersion[], guildId?: string): LibraryMod[] =>
  groupVersions(versions, undefined, guildId).filter((mod) => mod.workshopId !== null && !mod.isGame && mod.parent === null && (guildId || mod.live) && !MODS_WITH_MODE.has(mod.key));

/** How the map of a mod's game mode stands, for the Mods page. */
export interface ModeMapState extends Omit<MapState, "map" | "made"> {
  map: ModeMapId;
  /** The mod's name. */
  mod: string;
  made: { at: number; by: string } | null;
  /** The mod itself still waits for the owner's yes. */
  waiting: boolean;
}

export const modeStatesOf = (maps: readonly SavedMap[], versions: readonly LibraryVersion[], leases: Leases, guildId: string): ModeMapState[] =>
  modesOwnMods(versions, guildId).map(({ key, name, live: approved }) => {
    const map = modeMapId(key);
    const { state, live } = stateOf(map, maps, versions, guildId);
    return { map, mod: name, state, made: live && { at: live.addedAt, by: live.addedBy.name }, maker: leases.holder(map), waiting: approved === null };
  });

/** The map each mode is played on now, by its mod's key. */
export const liveModeMaps = (maps: readonly SavedMap[], versions: readonly LibraryVersion[]): Map<string, SavedEdition> =>
  new Map(modesOwnMods(versions).flatMap(({ key }) => {
    const live = liveEdition(modeMapId(key), maps, versions);
    return live ? [[key, live] as const] : [];
  }));

/** Notes on the maps players have now that they may, for good. */
export async function keepAgreed(store: SavedMapStore, live: Iterable<SavedEdition>): Promise<void> {
  for (const saved of live) if (!saved.edition.agreed) await store.relabel({ ...saved, edition: { ...saved.edition, agreed: true } } as SavedEdition);
}

/** For tidying up: those players see, and those of mods that still wait. */
export const modeMapsInUse = (maps: readonly SavedMap[], versions: readonly LibraryVersion[]): string[] => {
  const all = new Set(maps.flatMap(({ edition }) => (edition && isModeMap(edition.map) ? [edition.map] : [])));
  return [...all].flatMap((map) => liveEdition(map, maps, versions)?.id ?? []);
};

/** `body`: { about, map, scenario } as gzipped JSON, after its other parts. */
export async function acceptModeMap(
  store: SavedMapStore, library: Pick<LibraryStore, "versions" | "blocked">, sender: Sender, map: ModeMapId, body: Uint8Array, now = Date.now(),
): Promise<SavedEdition> {
  const versions = await library.versions();
  if (!modesOwnMods(versions, sender.guildId).some(({ key }) => modeMapId(key) === map)) refuse(404, "This mod has no game mode of its own.");
  await checkMaker(store, library, sender, map);
  const sent = await openSent(body);
  const { madeFrom } = (sent.about ?? {}) as { madeFrom?: unknown };
  const wanted = wantedFor(map, versions, sender.guildId);
  if (!wanted || !Array.isArray(madeFrom) || !isSameSources(wanted.madeFrom, madeFrom)) refuse(409, "The mods were updated in the meantime. Start again.");
  return refused(async () => {
    const saved = readSavedMap(sent.about, { id: sender.id, name: sender.name, guildId: sender.guildId }, now);
    const contents = readContents(sent, saved);
    if (!contents.scenario.trees || Object.keys(contents.scenario.trees.places).length === 0) refuse(400, "The focus trees are missing. Try again.");
    const before = liveEdition(map, await store.all(), versions);
    const was = before && !sender.isOwner ? await store.scenario(before.id) : null;
    if (before && was) checkChanges(was, contents.scenario, before.nations.map(({ tag }) => tag));
    const edition: SavedEdition = { ...saved, edition: { map, madeFrom: wanted!.madeFrom, gone: [] } };
    await checkArrived(store, library, edition);
    await store.save(edition, { map: contents.map, nations: contents.scenario });
    return edition;
  });
}

/** What was decided about the nations of the map there is: names, colors, who
 * can be played and who is a major. A new one starts from that. */
export async function choicesOn(store: SavedMapStore, library: Pick<LibraryStore, "versions">, map: ModeMapId): Promise<{ nations: SavedNation[]; water: string | null } | null> {
  const live = liveEdition(map, await store.all(), await library.versions());
  return live && { nations: live.nations, water: live.water ?? null };
}
