// The mod library's list, as the server keeps it and the page shows it.
import { ANY_MOD, kindOf, kindText, KNOWN_MODS } from "../modKinds.ts";

export interface StoredPack {
  /** Where it is stored. GameMaster makes this up, not the browser that sends
   * it: every server's files have a place of their own until they count for
   * everyone (libraryRequests.ts, `placeOf`). */
  fingerprint: string;
  /** What is in it, by the word of whoever sent it: PackInfo's fingerprint.
   * Not there for packs from before 25 December 2026, where it is the same. */
  print?: string;
  files: { name: string; size: number }[];
  /** Copies whose pictures it shows too: an update only brings what is new.
   * Only their picture parts are listed here. */
  uses?: StoredPack[];
}

/** A mod's focus trees. */
export interface FocusPack extends StoredPack {
  /** Like a version's own: which of two is newer. */
  filesDate: number;
  /** As in PackInfo. Copies made before 25 December 2026 aren't. */
  whole?: true;
}

/** What Steam says about a mod. */
export interface SteamMod {
  name: string;
  /** When it was last updated, in milliseconds. */
  updated: number;
  /** Of everything in its folder, in bytes. */
  size: number;
  /** Not for everyone to see: only for friends, or with the link. */
  unlisted?: true;
}

/** A mod found on Steam by its name. */
export interface SteamFind extends SteamMod {
  /** Its Workshop number. */
  id: string;
}

/** Hearts of Iron IV's number on Steam. Its mods are in a folder of this name. */
export const STEAM_GAME = 394360;

/** Why a copy doesn't count for every server yet. */
export interface Waiting {
  /** Why the owner is asked, in words. */
  reasons: string[];
  /** Those of them about what it changes on the map. They stay true whoever
   * sends the same files again. */
  big?: string[];
  since: number;
  /** A host only wants it on their own server: nobody is asked. */
  onlyHere?: true;
  /** The server that sent it is new or small. */
  unsure?: true;
}

/** What is in a pack, wherever it is stored. */
export const printOf = ({ print, fingerprint }: Pick<StoredPack, "print" | "fingerprint">) => print ?? fingerprint;

/** One stored copy of a mod: exactly these files of its map part and its focus
 * trees. Other files are another copy, so each has its own yes, no and undo,
 * and a game keeps the exact map it was scheduled with. */
export interface LibraryVersion extends StoredPack {
  /** Of its entry in the list. Not there for those from before 25 December
   * 2026: `idOf`. */
  id?: string;
  name: string;
  workshopId: string | null;
  isGame: boolean;
  /** Copies added before there were focus trees have none. */
  focuses?: FocusPack;
  /** Older trees that saved maps may show icons of: once, an entry got new
   * ones in place. */
  earlier?: FocusPack[];
  /** When the newest file in the host's copy was written, in milliseconds. */
  filesDate: number;
  addedAt: number;
  /** Not there for the first few, which came straight from Niko's PC. */
  addedBy?: LibraryPerson;
  /** Steam's date of the update this copy has, once Steam was asked. */
  steamDate?: number;
  /** The mod it goes on top of: a key, "game" for the plain game, "any" for
   * an add-on. Null: a main mod. Not there for copies from before anyone was
   * asked. */
  parent?: string | null;
  /** What it changed, as the host's browser worked it out. */
  news?: string[];
  /** When every server got it, the last time: `everyoneSince`. */
  liveAt?: number;
  waiting?: Waiting;
  /** Servers that use it instead of everyone's copy, and since when. */
  servers?: Record<string, number>;
  /** The owner said no, or went back to an older one. Nobody gets it any more,
   * except where `servers` or `waiting` say so: those came after the no. */
  declinedAt?: number;
}

export interface LibraryPerson {
  id: string;
  name: string;
  /** The server they are a host or developer of. */
  guildId: string;
}

/** Someone whose uploads are not taken any more. */
export interface BlockedPerson {
  id: string;
  name: string;
  at: number;
}

/** A version as browsers see it: who added it by name only. */
export type ListedVersion = Omit<LibraryVersion, "addedBy" | "waiting" | "servers" | "liveAt" | "declinedAt"> & {
  addedBy: string | null;
  /** Why it only counts for this server so far. Empty: it was asked for. */
  waitingFor?: string[];
};

export function without<T extends object, K extends keyof T>(from: T, ...keys: K[]): Omit<T, K> {
  const rest = { ...from };
  for (const key of keys) delete rest[key];
  return rest;
}

export const listed = (version: LibraryVersion): ListedVersion =>
  ({ ...without(version, "addedBy", "waiting", "servers", "liveAt", "declinedAt"), addedBy: version.addedBy?.name ?? null });

export const idOf = ({ id, fingerprint }: Pick<LibraryVersion, "id" | "fingerprint">) => id ?? fingerprint;
/** Whether two copies of a mod say they are the same. */
export const isSameCopy = (one: Pick<LibraryVersion, "print" | "fingerprint" | "focuses">, other: Pick<LibraryVersion, "print" | "fingerprint" | "focuses">) =>
  printOf(one) === printOf(other) && (one.focuses && printOf(one.focuses)) === (other.focuses && printOf(other.focuses));

/** The date of Steam's update says best how new a copy is: anyone's PC can
 * have a wrong clock. */
export const dateOf = ({ steamDate, filesDate }: Pick<LibraryVersion, "steamDate" | "filesDate">) => steamDate ?? filesDate;

/** Whether every server has or had it: also when the owner is asked about
 * going back to it. */
export const isEveryones = ({ liveAt, waiting, declinedAt }: LibraryVersion) => !declinedAt && (liveAt !== undefined || !waiting);
/** For entries from before this was noted, the newer files won. */
export const everyoneSince = ({ liveAt, filesDate }: LibraryVersion) => liveAt ?? filesDate;

/** The copies every server had or has, the current one first. */
export const everyonesCopies = (versions: readonly LibraryVersion[], key: string): LibraryVersion[] =>
  versions.filter((version) => modKey(version) === key && isEveryones(version)).sort((a, b) => everyoneSince(b) - everyoneSince(a) || b.addedAt - a.addedAt);

/** The copy of this mod everyone gets. */
export const liveCopy = (versions: readonly LibraryVersion[], key: string): LibraryVersion | null => everyonesCopies(versions, key)[0] ?? null;

/** Everyone got a copy after this one was sent that is at least as new. */
const isPast = (version: LibraryVersion, sent: number, live: LibraryVersion | null) =>
  live !== null && everyoneSince(live) > sent && (live.steamDate ?? 0) >= (version.steamDate ?? 0);

/** What a server uses instead of everyone's copy: what it sent or asked for
 * last, until the next update for everyone. */
export function ownCopy(versions: readonly LibraryVersion[], key: string, guildId: string): LibraryVersion | null {
  const live = liveCopy(versions, key);
  const sentAt = ({ servers }: LibraryVersion) => servers?.[guildId] ?? 0;
  const [last] = versions.filter((version) => modKey(version) === key && sentAt(version) > 0).sort((a, b) => sentAt(b) - sentAt(a));
  if (!last || (live && isSameCopy(last, live))) return null;
  // Asked for as it is, or waiting for the owner's yes.
  const isOver = last.waiting && !last.waiting.onlyHere ? isPast(last, sentAt(last), live) : live !== null && everyoneSince(live) > sentAt(last);
  return isOver ? null : last;
}

/** Something the owner has to say yes or no to. */
export interface Request {
  /** Of the copy that is waiting. */
  id: string;
  name: string;
  workshopId: string | null;
  isNew: boolean;
  reasons: string[];
  news: string[];
  addedBy: LibraryPerson;
  since: number;
}

/** What only GameMaster's owner gets to see. */
export interface OwnersView {
  requests: Request[];
  /** Keys of the mods whose last update can be taken back. */
  undoable: string[];
  blocked: BlockedPerson[];
}

const NOBODY: LibraryPerson = { id: "0", name: "Someone", guildId: "0" };

export function requestsIn(versions: readonly LibraryVersion[]): Request[] {
  const open = versions.flatMap((version) => {
    const { waiting } = version;
    if (!waiting || waiting.onlyHere) return [];
    const live = liveCopy(versions, modKey(version));
    // Withdrawn once whoever sent it moved on to another copy.
    if ((live && isSameCopy(version, live)) || !version.servers || isPast(version, waiting.since, live)) return [];
    return [{ version, waiting, isNew: live === null }];
  });
  // Several servers sent the same: one question, about the files of the server
  // that is known best.
  open.sort((a, b) => Number(a.waiting.unsure ?? false) - Number(b.waiting.unsure ?? false) || a.waiting.since - b.waiting.since);
  const asked = open.filter(({ version }, index) => open.findIndex((other) => modKey(other.version) === modKey(version) && isSameCopy(other.version, version)) === index);
  const nameOf = (parent: string) => (parent === "game" ? "the plain game" : versions.find((version) => !version.isGame && modKey(version) === parent)?.name ?? KNOWN_MODS[parent]?.name ?? null);
  /** Nobody but the host has said what a new mod is. */
  const kindLine = (version: LibraryVersion) => {
    const parent = readParent(version.parent ?? null);
    const kind = kindOf(parent);
    return `Added as ${kind === "addon" ? "an add-on" : `a ${kindText(kind, parent && nameOf(parent)).replace(/^./, (letter) => letter.toLowerCase())}`}`;
  };
  return asked.sort((a, b) => a.waiting.since - b.waiting.since).map(({ version, waiting, isNew }) => ({
    id: idOf(version), name: version.name, workshopId: version.workshopId, isNew,
    reasons: waiting.reasons, news: [...(isNew && !version.isGame ? [kindLine(version)] : []), ...(version.news ?? [])], addedBy: version.addedBy ?? NOBODY, since: waiting.since,
  }));
}

export interface LibraryMod {
  /** Steam Workshop number, "game", or the name for mods not on Steam. */
  key: string;
  name: string;
  workshopId: string | null;
  isGame: boolean;
  /** What it goes on top of: another mod's key, "game", or "any" for an
   * add-on. Null: a main mod. `kindOf` (modKinds.ts). */
  parent: string | null;
  /** What this server uses, then what everyone had before. */
  versions: ListedVersion[];
  /** The copy everyone has. */
  live: ListedVersion | null;
  /** This server asked for another copy than everyone's. */
  own: boolean;
  /** Null: not on Steam, or hidden there. */
  steam: SteamMod | null;
  /** Steam has something newer than the library. */
  outdated: boolean;
}

/** Of what the page and the server say to each other. Raised when pages that
 * are still open from before must be loaded again. */
export const LIBRARY_VERSION = "2";
/** How many older packs one may show pictures of. Past that it is sent whole. */
export const MAX_USES = 20;
/** Lines about what an update changed. */
export const MAX_NEWS = 40;
/** Mods are sent and stored in pieces of at most this many bytes. */
export const PART_SIZE = 8 * 1024 * 1024;
/** Backblaze gives 10 GB for free. Nothing is taken past this and MAPS_LIMIT
 * (finished maps), so the library can never cost anything. */
export const LIBRARY_LIMIT = 6.5e9;
/** What one person may add in a day: the game and every big mod fit. */
export const PERSON_LIMIT = 1.5e9;
export const FINGERPRINT = /^[0-9a-f]{64}$/;
/** A mod's own pack is texts-0… and pictures-0…, its focus trees are trees-0…
 * and icons-0…: a site from before there were trees leaves those alone. */
export const PART_NAME = /^(texts|pictures|trees|icons)-\d{1,2}$/;
export const WORKSHOP_ID = /^\d{5,12}$/;

type Packs = StoredPack & Pick<LibraryVersion, "focuses" | "earlier">;

/** Every pack stored for a version. One without files was removed to make room. */
export const packsOf = ({ fingerprint, print, files, uses, focuses, earlier = [] }: Packs): StoredPack[] =>
  [{ fingerprint, files, ...(print && { print }), ...(uses && { uses }) }, ...(focuses ? [focuses] : []), ...earlier].filter((pack) => pack.files.length > 0);
/** Those, and the ones whose pictures they show. */
export const packsBehind = (version: Packs): StoredPack[] => packsOf(version).flatMap((pack) => [pack, ...(pack.uses ?? [])]);

export const packSize = ({ files }: Pick<StoredPack, "files">) => files.reduce((sum, file) => sum + file.size, 0);
export const sizeOf = (version: Packs) => packsOf(version).reduce((sum, pack) => sum + packSize(pack), 0);

/** Stored for a main mod that KNOWN_MODS has as something else: null alone is
 * also what mods have from before there were add-ons. Only the server's list
 * has it, everyone else gets null. */
const SAID_MAIN = "main";
export const storedParent = (parent: string | null, key: string): string | null => (parent === null && KNOWN_MODS[key]?.parent ? SAID_MAIN : parent);
const readParent = (parent: string | null) => (parent === SAID_MAIN ? null : parent);

export const modKey = ({ isGame, workshopId, name }: Pick<LibraryVersion, "isGame" | "workshopId" | "name">) =>
  isGame ? "game" : workshopId ?? `name:${name.trim().toLowerCase()}`;

/** Versions → one entry per mod, as one server sees them: the game first,
 * then by name. */
export function groupVersions(versions: readonly LibraryVersion[], steam: ReadonlyMap<string, SteamMod> = new Map(), guildId = ""): LibraryMod[] {
  const mods = [...new Set(versions.map(modKey))].flatMap((key): LibraryMod[] => {
    const everyones = everyonesCopies(versions, key);
    const live = everyones[0] ?? null;
    const theirs = ownCopy(versions, key, guildId);
    const first = theirs ?? live;
    if (!first) return [];
    const { name, workshopId, isGame } = first;
    const all = [first, ...everyones.filter((version) => version !== first)];
    // The same map with other focus trees shows nothing older.
    const shown = all.filter((version, index) => all.findIndex((other) => printOf(other) === printOf(version)) === index);
    const own = theirs !== null && (!theirs.waiting || theirs.waiting.onlyHere === true);
    const onSteam = (workshopId && steam.get(workshopId)) || null;
    // Some were added before anyone was asked, or before there were add-ons.
    const parent = isGame ? null : readParent(all.find((version) => version.parent !== undefined)?.parent ?? KNOWN_MODS[key]?.parent ?? null);
    return [{
      key, name, workshopId, isGame, parent, own, live: live && listed(live), steam: onSteam,
      versions: shown.map((version) => ({ ...listed(version), ...(version === theirs && { waitingFor: theirs.waiting?.reasons ?? [] }) })),
      outdated: onSteam !== null && onSteam.updated > dateOf(own ? (live ?? first) : first),
    }];
  });
  return mods.sort((a, b) => Number(b.isGame) - Number(a.isGame) || a.name.localeCompare(b.name));
}

/** The mods this one goes on top of, the first to load first, without the
 * game. Mods can name each other: each only counts once. */
export function modsBelow(key: string, library: readonly LibraryMod[]): LibraryMod[] {
  const below: LibraryMod[] = [];
  let next = library.find((mod) => mod.key === key)?.parent ?? null;
  while (next && next !== "game" && next !== key && !below.some((mod) => mod.key === next)) {
    const mod = library.find((entry) => entry.key === next);
    if (!mod) break;
    below.unshift(mod);
    next = mod.parent;
  }
  return below;
}

/** In the order they load: later ones change what earlier ones say. Each comes
 * after what it goes on top of, and add-ons after everything else. Of several
 * main mods the big ones come first: a small one is made to change them, not
 * the other way round. */
export function inLoadOrder(mods: readonly LibraryMod[], library: readonly LibraryMod[]): LibraryMod[] {
  const mainOf = (mod: LibraryMod) => modsBelow(mod.key, library)[0] ?? mod;
  const sizes = new Map<LibraryMod, number>();
  for (const mod of mods) sizes.set(mainOf(mod), (sizes.get(mainOf(mod)) ?? 0) + sizeOf(mod.versions[0]));
  const isExtra = (mod: LibraryMod) => mainOf(mod).parent === ANY_MOD;
  const sorted = [...mods].sort((a, b) => Number(isExtra(a)) - Number(isExtra(b)) || sizes.get(mainOf(b))! - sizes.get(mainOf(a))!);
  return [...new Set(sorted.flatMap((mod) => [...modsBelow(mod.key, library), mod]))].filter((mod) => mods.includes(mod));
}

export interface SaveMods {
  /** Library mods the save was played with. */
  found: LibraryMod[];
  /** Names of the save's mods the library does not have. */
  missing: string[];
}

/** For comparing the names of mods. */
export const nameKey = (name: string) => name.trim().toLowerCase();

/** A save lists its mods by name only. Some change their name with every
 * version: `steamId` says what Steam knows a name as. */
export function matchSaveMods(names: readonly string[], library: readonly LibraryMod[], steamId: (name: string) => string | undefined = () => undefined): SaveMods {
  const byName = new Map<string, LibraryMod>();
  for (const mod of [...library].reverse()) for (const version of mod.versions) byName.set(nameKey(version.name), mod);
  const found = new Set<LibraryMod>();
  const missing: string[] = [];
  for (const name of names) {
    const id = steamId(name);
    const mod = byName.get(nameKey(name)) ?? (id && library.find(({ key }) => key === id));
    if (mod) found.add(mod);
    else missing.push(name);
  }
  return { found: [...found], missing };
}
