// When a mod update may count for every server by itself, and when
// GameMaster's owner is asked first. Pure rules: nothing is stored here.
import { everyonesCopies, dateOf, idOf, isSameCopy, liveCopy, modKey, printOf, requestsIn, without, type LibraryPerson, type LibraryVersion, type SteamMod } from "./libraryTypes.ts";

/** Whoever adds a mod. */
export interface Sender extends LibraryPerson {
  /** One of GameMaster's owners: what they add always counts. */
  isOwner: boolean;
  /** Why this server can't update mods for everyone by itself yet, in words. */
  doubt: string | null;
}

/** What Steam says: "hidden" when it doesn't show the mod, "down" when it
 * could not be asked. */
export type SteamAnswer = SteamMod | "hidden" | "down";

const DAY = 24 * 60 * 60 * 1000;
const LONG_ENOUGH = 30;
const BIG_ENOUGH = 50;

/** A server anyone can open for this in a minute gets no say for all others.
 * `since`: when GameMaster was set up there, in seconds. */
export function serverDoubt(server: { name: string; isHome: boolean; since: number | null; members: number | null }, now = Date.now()): string | null {
  if (server.isHome) return null;
  const name = server.name || "Their server";
  const days = server.since === null ? 0 : Math.floor((now - server.since * 1000) / DAY);
  if (days < LONG_ENOUGH) return `${name} is new to GameMaster (${days} ${days === 1 ? "day" : "days"}).`;
  if (server.members === null || server.members < BIG_ENOUGH) return `${name} is a small server${server.members ? ` (${server.members} members)` : ""}.`;
  return null;
}

const day = (time: number) => new Date(time).toLocaleDateString("en-GB", { timeZone: "UTC" }).replaceAll("/", ".");
/** "The Great War Redux - 1.19.*" is the mod Steam calls "The Great War Redux". */
const plain = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

export function isSameName(one: string, other: string): boolean {
  const [a, b] = [plain(one), plain(other)].sort((x, y) => x.length - y.length);
  return a.length >= 3 && b.includes(a);
}

/** Exactly what Steam has now: it says how big a mod is, to the byte. */
export const isFromSteam = (size: number | null, steam: SteamAnswer): steam is SteamMod => typeof steam === "object" && steam.size > 0 && steam.size === size;

export interface Arrival {
  version: LibraryVersion;
  /** Of the whole folder, in bytes. */
  size: number | null;
  /** Big changes to the map, as the host's browser found them. */
  big: readonly string[];
  /** Whether it is anything else than what everyone has now. */
  isChanged: boolean;
}

/** Why the owner has to look at this first. Empty: it counts at once. */
export function reasonsToAsk({ version, size, big, isChanged }: Arrival, versions: readonly LibraryVersion[], steam: SteamAnswer, sender: Sender): string[] {
  if (sender.isOwner) return [];
  const reasons: string[] = [];
  const live = liveCopy(versions, modKey(version));
  if (!live) reasons.push("GameMaster doesn't have this mod yet.");
  if (version.workshopId === null) reasons.push("It has no Steam number, so nobody can check it.");
  else if (steam === "down") reasons.push("Steam could not be asked about it.");
  else if (steam === "hidden") reasons.push("It is hidden on Steam, so nobody can check it.");
  else {
    const { name, size: onSteam, updated } = steam;
    if (!isSameName(name, version.name) && !(live && isSameName(live.name, version.name))) reasons.push(`It calls itself "${version.name}", but on Steam this number is "${name}".`);
    if (!isFromSteam(size, steam)) reasons.push(`The folder is not the same size as on Steam (${(size ?? 0).toLocaleString("en")} instead of ${onSteam.toLocaleString("en")} bytes).`);
    else if (isChanged && live?.steamDate !== undefined && updated <= live.steamDate) {
      reasons.push(`Steam shows no update since our copy of ${day(dateOf(live))}, but the files are different.`);
    }
  }
  // Anyone may say that everyone's copy is still Steam's newest.
  return [...reasons, ...big, ...(sender.doubt && isChanged ? [sender.doubt] : [])];
}

/** From now on every server gets it, also those that had a copy of their own. */
export const forEveryone = (version: LibraryVersion, now: number): LibraryVersion => ({ ...without(version, "waiting", "servers", "declinedAt"), liveAt: now });
const forNobody = (version: LibraryVersion, now: number): LibraryVersion => ({ ...without(version, "waiting", "servers", "liveAt"), declinedAt: now });

/** The owner's yes or no to a copy that waits: what that changes, the copy
 * itself first. Empty: it doesn't wait any more. */
export function decide(versions: readonly LibraryVersion[], id: string, approve: boolean, now = Date.now()): LibraryVersion[] {
  if (!requestsIn(versions).some((request) => request.id === id)) return [];
  const version = versions.find((entry) => idOf(entry) === id)!;
  return approve ? [forEveryone(version, now)] : takeBack(versions, [version], now);
}

/** A no is about what is in a copy, whoever else sent the same. */
function takeBack(versions: readonly LibraryVersion[], copies: readonly LibraryVersion[], now: number): LibraryVersion[] {
  const same = versions.filter((other) => other.waiting && !copies.includes(other) && copies.some((copy) => modKey(copy) === modKey(other) && isSameCopy(copy, other)));
  return [...copies, ...same].map((copy) => forNobody(copy, now));
}

/** Back to what everyone had before a mod's last update: what that takes back.
 * It stays off, whoever adds it again. Empty: there is nothing older. */
export function undo(versions: readonly LibraryVersion[], key: string, now = Date.now()): LibraryVersion[] {
  const copies = everyonesCopies(versions, key);
  const [live] = copies;
  // The same map with trees from before they were kept whole is no older version.
  const back = copies.findIndex((version) => version !== live && (printOf(version) !== printOf(live) || version.focuses?.whole === true || !live.focuses?.whole));
  return takeBack(versions, copies.slice(0, Math.max(back, 0)), now);
}
