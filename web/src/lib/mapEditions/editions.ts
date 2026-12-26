// Which edition of each built-in map players get, and what the server accepts
// as a new one. Players' browsers show these, so everything is checked as with
// a host's own map; whatever an edition lacks comes from the map as it came
// with the site. modeMaps.ts does the same for the maps of mods' own game modes.
import type { CountryScenarioData } from "../../data/scenarioData.ts";
import { readSavedMap, readScenario, type SavedMap, type SavedScenario } from "../customMaps/savedMap.ts";
import { checkArrived, openSent, refused } from "../customMaps/savedMapRequests.ts";
import type { SavedMapStore } from "../customMaps/savedMapStore.ts";
import type { MapWithTrees } from "../mapVersions.ts";
import { isBlocked, LibraryRequestError } from "../modLibrary/libraryRequests.ts";
import type { Sender } from "../modLibrary/libraryReview.ts";
import type { LibraryStore } from "../modLibrary/libraryStore.ts";
import { isEveryones, liveCopy, ownCopy, printOf, type LibraryVersion } from "../modLibrary/libraryTypes.ts";
import { BUILT_IN, isModeMap, isSameSources, sourcesOf, type Edition, type MadeMapId, type MapState } from "./editionTypes.ts";

export type SavedEdition = SavedMap & { edition: Edition };

/** A map as it came with the site. */
export interface ShippedMap {
  nations: Record<string, CountryScenarioData>;
  capitals?: Record<string, [number, number]>;
}

/** Longer than a slow PC takes for one map. */
const LEASE = 10 * 60 * 1000;
/** Shares of a map's nations. More than this at once is the owner's to send. */
const NEW_LEADERS = 0.4;
const LOST = 0.1;
/** A few are never many, however small the map. */
const FEW = 2;

const refuse = (status: number, message: string): never => {
  throw new LibraryRequestError(status, message);
};

/** Every edition of a map there is, the newest first. */
export const editionsOf = (maps: readonly SavedMap[], map: MadeMapId): SavedEdition[] =>
  maps.filter((saved): saved is SavedEdition => saved.edition?.map === map).sort((a, b) => b.addedAt - a.addedAt);

/** `guildId`: a new mod's mode can have its map while it waits for the owner's
 * yes. Only the server that sent the mod can make it then. */
export const wantedFor = (map: MadeMapId, versions: readonly LibraryVersion[], guildId?: string) =>
  sourcesOf(map, (key) => liveCopy(versions, key) ?? (guildId && isModeMap(map) ? ownCopy(versions, key, guildId) : null));

/** What a copy holds and held, also after its files went to make room. */
const printsOf = ({ focuses, earlier = [], ...pack }: LibraryVersion) => [pack, ...(focuses ? [focuses] : []), ...earlier].map(printOf);

/** The one made from what the library has now, or else the last one. Null: the
 * map as it came with the site. An update that was taken back takes the
 * editions made with it along, and a mode's map made while its mod waited for
 * a yes counts from then on. */
export function liveEdition(map: MadeMapId, maps: readonly SavedMap[], versions: readonly LibraryVersion[]): SavedEdition | null {
  const good = new Set(versions.filter(isEveryones).flatMap(printsOf));
  const bad = new Set(versions.filter((version) => version.declinedAt).flatMap(printsOf).filter((print) => !good.has(print)));
  const usable = editionsOf(maps, map).filter(({ removedAt, edition }) => !removedAt && !edition.madeFrom.some((print) => bad.has(print)) && (!isModeMap(map) || edition.agreed || edition.madeFrom.slice(1).every((print) => good.has(print))));
  const wanted = wantedFor(map, versions);
  return usable.find(({ edition }) => wanted && isSameSources(edition.madeFrom, wanted.madeFrom)) ?? usable[0] ?? null;
}

/** Map → the id of its edition; not there: as it came with the site. */
export const liveIds = (maps: readonly SavedMap[], versions: readonly LibraryVersion[]): Partial<Record<MapWithTrees, string>> =>
  Object.fromEntries(BUILT_IN.flatMap((map) => {
    const live = liveEdition(map, maps, versions);
    return live ? [[map, live.id]] : [];
  }));

/** One person at a time makes a map: each has to read its mods from the
 * storage, which only sends so much a day. GameMaster's owner needn't wait:
 * some maps only they can send. */
export class Leases {
  private readonly held = new Map<MadeMapId, { id: string; name: string; until: number }>();

  /** Who else is at it; null: it is this person's now. */
  take(map: MadeMapId, person: { id: string; name: string; isOwner?: boolean }, now = Date.now()): string | null {
    const other = this.held.get(map);
    if (other && other.id !== person.id && !person.isOwner && other.until > now) return other.name;
    this.held.set(map, { id: person.id, name: person.name, until: now + LEASE });
    return null;
  }

  holder(map: MadeMapId, now = Date.now()): string | null {
    const held = this.held.get(map);
    return held && held.until > now ? held.name : null;
  }

  /** This person is done with it, or was refused. */
  drop(map: MadeMapId, { id }: { id: string }): void {
    if (this.held.get(map)?.id === id) this.held.delete(map);
  }
}

export function stateOf(map: MadeMapId, maps: readonly SavedMap[], versions: readonly LibraryVersion[], guildId?: string): { state: MapState["state"]; live: SavedEdition | null } {
  const wanted = wantedFor(map, versions, guildId);
  const isWanted = ({ edition }: SavedEdition) => wanted !== null && isSameSources(edition.madeFrom, wanted.madeFrom);
  const made = editionsOf(maps, map).filter(isWanted);
  const ready = made.find((saved) => !saved.removedAt);
  return { state: !wanted ? "lacking" : ready ? "current" : made.length > 0 ? "kept" : "old", live: liveEdition(map, maps, versions) ?? ready ?? null };
}

export const statesOf = (maps: readonly SavedMap[], versions: readonly LibraryVersion[], leases: Leases): MapState[] =>
  BUILT_IN.map((map) => {
    const { state, live } = stateOf(map, maps, versions);
    return { map, state, made: live && { at: live.addedAt, by: live.addedBy.name, gone: live.edition.gone }, maker: leases.holder(map) };
  });

/** Whether this person can update this map now. The page only offers what it
 * can, but it may have been open for a while. */
export async function checkMaker(store: SavedMapStore, library: Pick<LibraryStore, "versions" | "blocked">, sender: Sender, map: MadeMapId): Promise<void> {
  if (sender.doubt) refuse(403, `${sender.doubt} A host of another server or GameMaster's owner can update this map.`);
  if (await isBlocked(library, sender)) refuse(403, "You can't update maps any more. Ask the GameMaster team if that is a mistake.");
  const { state } = stateOf(map, await store.all(), await library.versions(), sender.guildId);
  if (state === "lacking") refuse(409, "The library doesn't have all mods of this map yet.");
  if (state === "current") refuse(409, "This map is up to date already. Reload this page.");
  if (state === "kept" && !sender.isOwner) refuse(403, "GameMaster's owner took this update of the map back.");
}

/** What is known about a map from before anyone sends anything. */
export interface MapFacts {
  /** What it is called. */
  label: string;
  /** Tag → name of the nations on it. */
  names: Readonly<Record<string, string>>;
  shipped: ShippedMap;
}

/** `body`: { about, scenario } as gzipped JSON, after its other parts. */
export async function acceptEdition(
  store: SavedMapStore, library: Pick<LibraryStore, "versions" | "blocked">, sender: Sender, map: MapWithTrees, { label, names, shipped }: MapFacts, body: Uint8Array, now = Date.now(),
): Promise<SavedEdition> {
  await checkMaker(store, library, sender, map);
  const sent = await openSent(body);
  const versions = await library.versions();
  const { madeFrom } = (sent.about ?? {}) as { madeFrom?: unknown };
  const wanted = wantedFor(map, versions);
  if (!wanted || !Array.isArray(madeFrom) || !isSameSources(wanted.madeFrom, madeFrom)) refuse(409, "The mods were updated in the meantime. Start again.");
  const known = (sent.scenario as { nations?: Record<string, unknown> } | undefined)?.nations ?? {};
  const has = (tag: string) => Object.hasOwn(known, tag);
  const nations = Object.entries(names).filter(([tag]) => has(tag) || shipped.nations[tag]).map(([tag, name]) => ({ tag, name, playable: true, major: false }));
  return refused(async () => {
    const saved = readSavedMap({ ...(sent.about as object), name: label }, { id: sender.id, name: sender.name, guildId: sender.guildId }, now, nations);
    const read = readScenario(sent.scenario, { ...saved, nations: nations.filter(({ tag }) => has(tag)) });
    if (!read.trees || Object.keys(read.trees.places).length === 0) refuse(400, "The focus trees are missing. Try again.");
    if (!sender.isOwner) {
      const live = liveEdition(map, await store.all(), versions);
      const gone = new Set(live?.edition.gone);
      checkChanges((live && (await store.scenario(live.id))) ?? shipped, read, nations.filter(({ name }) => !gone.has(name)).map(({ tag }) => tag));
    }
    const gone = nations.filter(({ tag }) => !has(tag));
    const edition: SavedEdition = { ...saved, edition: { map, madeFrom: wanted!.madeFrom, gone: gone.map(({ name }) => name) } };
    await checkArrived(store, library, edition);
    await store.save(edition, { nations: { ...read, capitals: shipped.capitals, nations: withShipped(read, nations, shipped), ...(gone.length > 0 && { gone: gone.map(({ tag }) => tag) }) } });
    return edition;
  });
}

/** A nation always has a panel, and a leader when it had one: some mods only
 * name one once the game runs. */
function withShipped(read: SavedScenario, nations: readonly { tag: string; name: string }[], shipped: ShippedMap): Record<string, CountryScenarioData> {
  return Object.fromEntries(nations.map(({ tag, name }) => {
    const [made, before] = [read.nations[tag], shipped.nations[tag]];
    if (!made) return [tag, { ...before, name }];
    return [tag, made.leader.name || !before?.leader.name ? made : { ...made, leader: before.leader }];
  }));
}

/** `tags`: the nations its mods had until now. */
export function checkChanges(before: Pick<ShippedMap, "nations">, after: SavedScenario, tags: readonly string[]): void {
  const lost = tags.filter((tag) => !after.nations[tag]);
  const led = tags.filter((tag) => after.nations[tag]?.leader.name && before.nations[tag] && after.nations[tag].leader.name !== before.nations[tag].leader.name);
  const isMany = (some: readonly string[], share: number) => some.length > Math.max(FEW, tags.length * share);
  const much = isMany(lost, LOST) ? `${lost.length} nations are missing` : isMany(led, NEW_LEADERS) ? `${led.length} nations have another leader` : null;
  if (much) refuse(403, `This would change the map a lot: ${much}. Only GameMaster's owner can send that.`);
}

/** Back to the edition before, or to the map as it came with the site. */
export async function undoEdition(store: SavedMapStore, map: MapWithTrees, versions: readonly LibraryVersion[], now = Date.now()): Promise<SavedEdition> {
  const live = liveEdition(map, await store.all(now), versions) ?? refuse(404, "This map is as it came with GameMaster already.");
  const back = { ...live, removedAt: now };
  await store.relabel(back);
  return back;
}
