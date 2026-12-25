// What the library accepts from a browser. Mods are only stored, never run
// or unpacked here, so this is about names, sizes and nothing being replaced.
// What a browser says is in its files can't be checked: until a copy counts for
// everyone, no other server ever gets files that this one sent.
import { createHash } from "node:crypto";
import { ANY_MOD, KNOWN_MODS } from "../modKinds.ts";
import { decide, forEveryone, isFromSteam, reasonsToAsk, undo, type Arrival, type Sender, type SteamAnswer } from "./libraryReview.ts";
import type { LibraryStore } from "./libraryStore.ts";
import {
  everyonesCopies, everyoneSince, FINGERPRINT, idOf, isEveryones, isSameCopy, LIBRARY_LIMIT, liveCopy, MAX_NEWS, MAX_USES, modKey, ownCopy, packsBehind, packsOf, PART_NAME, PART_SIZE,
  PERSON_LIMIT, printOf, requestsIn, storedParent, without, WORKSHOP_ID, type BlockedPerson, type FocusPack, type LibraryPerson, type LibraryVersion, type StoredPack, type Waiting,
} from "./libraryTypes.ts";

const MAX_FILES = 60;
const DAY = 24 * 60 * 60 * 1000;
/** Longer than one part takes on a slow line. */
const SENDER_AWAY = 5 * 60 * 1000;
/** Older copies stay for as long as there is room, but at least this many. */
const KEEP = 2;
const FULL = LIBRARY_LIMIT * 0.8;

export class LibraryRequestError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const refuse = (status: number, message: string): never => {
  throw new LibraryRequestError(status, message);
};

export function checkFileName(fingerprint: string, name: string): void {
  if (!FINGERPRINT.test(fingerprint) || !PART_NAME.test(name)) refuse(404, "No such file");
}

const digest = (...parts: string[]) => createHash("sha256").update(parts.join("\n")).digest("hex");
/** Where a server's files for this print are stored. Nobody can make two of
 * these the same, or the same as a print. */
export const placeOf = (guildId: string, print: string) => digest("pack", guildId, print);
/** Of a new entry in the list. */
export const newId = (version: Pick<LibraryVersion, "fingerprint" | "focuses" | "isGame" | "workshopId" | "name">) =>
  digest("copy", modKey(version), version.fingerprint, version.focuses?.fingerprint ?? "");

/** What each person sent lately. Starts over with the server, which is fine:
 * the limit on the whole library is what keeps it free. */
export class UploadMeter {
  private sent = new Map<string, { since: number; bytes: number }>();
  private senders = new Map<string, { personId: string; at: number }>();

  /** One sender at a time for each pack: browsers zip the same files
   * differently, and the parts must belong together. */
  mayStore(fingerprint: string, personId: string, now = Date.now()): boolean {
    const sender = this.senders.get(fingerprint);
    if (sender && sender.personId !== personId && now - sender.at < SENDER_AWAY) return false;
    this.senders.set(fingerprint, { personId, at: now });
    return true;
  }

  /** False when this would be too much for one day. */
  add(personId: string, bytes: number, now = Date.now()): boolean {
    const before = this.sent.get(personId);
    const today = before && now - before.since < DAY ? before : { since: now, bytes: 0 };
    if (today.bytes + bytes > PERSON_LIMIT) return false;
    this.sent.set(personId, { ...today, bytes: today.bytes + bytes });
    return true;
  }
}

/** `person` and `meter`: who sends it, and what they sent already. `print`:
 * the pack it is a part of, in the browser's words. `inUse`: packs that saved
 * maps show icons of. */
export async function acceptFile(
  store: LibraryStore, person: LibraryPerson, meter: UploadMeter, print: string, name: string, bytes: Uint8Array, sha256: string | null,
  inUse: ReadonlySet<string> = new Set(),
): Promise<void> {
  checkFileName(print, name);
  const fingerprint = placeOf(person.guildId, print);
  if (bytes.length === 0 || bytes.length > PART_SIZE) refuse(413, "This part is empty or too big");
  if (createHash("sha256").update(bytes).digest("hex") !== sha256) refuse(400, "This part was damaged on the way. Try again.");
  // Games already use what is listed: it can't be swapped for something else.
  const versions = await store.versions();
  if (versions.flatMap(packsOf).some((pack) => pack.fingerprint === fingerprint)) refuse(409, "The library already has this version");
  // Taken off the list to make room, but newer copies and saved maps still show
  // its pictures, by their place: another browser would pack them differently.
  if (inUse.has(fingerprint) || versions.flatMap(packsBehind).some((pack) => pack.fingerprint === fingerprint)) refuse(410, "This old copy was removed to make room and can't be added again.");
  if (!meter.mayStore(fingerprint, person.id)) refuse(423, "Another host is adding this right now. Try again in a few minutes.");
  if (!meter.add(person.id, bytes.length)) refuse(429, "You have added a lot today. Try again tomorrow.");
  const stored = (await store.parts()).reduce((sum, part) => sum + part.size, 0);
  if (stored + bytes.length > LIBRARY_LIMIT) refuse(507, "The mod library is full.");
  await store.putFile(fingerprint, name, bytes);
}

/** Changes to the list, one after the other: each reads it first, and must
 * not undo what another one just wrote. */
let last: Promise<unknown> = Promise.resolve();
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const turn = last.then(work);
  last = turn.catch(() => {});
  return turn;
}

/** `text`, `picture`: how the names of its parts begin. `lent`: packs it may
 * show pictures of. */
function readPack(body: unknown, text: string, picture: string, lent: readonly StoredPack[]): StoredPack {
  const { fingerprint, files, uses = [] } = (body ?? {}) as Record<string, unknown>;
  if (typeof fingerprint !== "string" || !FINGERPRINT.test(fingerprint)) return refuse(400, "Not a valid version");
  if (!Array.isArray(files) || files.length === 0 || files.length > MAX_FILES) return refuse(400, "Wrong number of files");
  const list = files.map((file: unknown) => {
    const { name, size } = (file ?? {}) as Record<string, unknown>;
    const isPart = typeof name === "string" && PART_NAME.test(name) && [text, picture].includes(name.split("-")[0]);
    return isPart && typeof size === "number" ? { name, size } : refuse(400, "Not a valid file list");
  });
  if (new Set(list.map((file) => file.name)).size !== list.length || !list.some((file) => file.name === `${text}-0`)) refuse(400, "Not a valid file list");
  if (!Array.isArray(uses) || uses.length > MAX_USES || new Set(uses).size !== uses.length) return refuse(400, "Not a valid file list");
  // What they hold is on the list already: the browser only says which.
  const used = uses.map((id: unknown) => {
    const pack = lent.find((other) => other.fingerprint === id) ?? refuse(409, "The library changed in the meantime. Try again.");
    return { fingerprint: pack.fingerprint, files: pack.files.filter(({ name }) => name.startsWith(`${picture}-`)) };
  });
  return { fingerprint, files: list, ...(used.length > 0 && { uses: used }) };
}

/** A PC with a wrong clock must not hide later updates. */
const readDate = (value: unknown, now: number): number =>
  typeof value === "number" && Number.isFinite(value) ? Math.min(value, now) : refuse(400, "Not a valid version");

/** Short lines out of a browser, to be shown as text. */
const readLines = (value: unknown, most: number): string[] =>
  Array.isArray(value) ? value.filter((line) => typeof line === "string" && line.trim() !== "").slice(0, most).map((line: string) => line.trim().slice(0, 200)) : [];

/** Which mod this is about, before anything else is looked at. */
export function readWorkshopId(body: unknown): string | null {
  const { workshopId } = (body ?? {}) as Record<string, unknown>;
  return workshopId === null || (typeof workshopId === "string" && WORKSHOP_ID.test(workshopId)) ? workshopId : refuse(400, "Not a Workshop number");
}

/** Whether a mod can go on top of this. Of some it is known without having
 * the mod they are made for. */
const isParentOf = (parent: unknown, key: string, all: readonly LibraryVersion[]): parent is string | null =>
  parent === null || parent === "game" || parent === ANY_MOD || (typeof parent === "string" && KNOWN_MODS[key]?.parent === parent) || (parent !== key && all.some((other) => !other.isGame && modKey(other) === parent));

function readVersion(body: unknown, person: LibraryPerson, all: readonly LibraryVersion[], now: number): Omit<Arrival, "isChanged"> & { onlyHere: boolean } {
  const { name, isGame, filesDate, focuses, size, parent, news, big, onlyHere } = (body ?? {}) as Record<string, unknown>;
  const workshopId = readWorkshopId(body);
  if (typeof name !== "string" || !name.trim() || name.length > 200) return refuse(400, "The mod needs a name");
  if (typeof isGame !== "boolean") return refuse(400, "Not a valid version");
  const key = modKey({ name: name.trim(), workshopId, isGame });
  // Only what everyone has: a copy nobody approved must not lend its pictures.
  const lent = everyonesCopies(all, key).flatMap(packsBehind);
  const pack = readPack(body, "texts", "pictures", lent);
  // Pages opened before there were focus trees send none.
  const trees: FocusPack | null =
    focuses === undefined ? null : {
      ...readPack(focuses, "trees", "icons", lent), filesDate: readDate((focuses as FocusPack).filesDate, now), ...((focuses as FocusPack).whole === true && { whole: true }),
    };
  if (parent !== undefined && !isParentOf(parent, key, all)) return refuse(400, "The mod it goes on top of isn't in the library");
  const lines = readLines(news, MAX_NEWS);
  return {
    version: {
      ...pack, name: name.trim(), workshopId, isGame, ...(trees && { focuses: trees }), filesDate: readDate(filesDate, now), addedAt: now,
      addedBy: { id: person.id, name: person.name, guildId: person.guildId },
      ...(parent !== undefined && !isGame && { parent: storedParent(parent, key) }), ...(lines.length > 0 && { news: lines }),
    },
    size: typeof size === "number" && Number.isSafeInteger(size) && size > 0 ? size : null,
    big: readLines(big, 5),
    onlyHere: onlyHere === true,
  };
}

/** Take back that a server has a copy of its own. */
function withoutServer(version: LibraryVersion, guildId: string): LibraryVersion {
  if (!version.servers?.[guildId]) return version;
  const servers = Object.fromEntries(Object.entries(version.servers).filter(([id]) => id !== guildId));
  return { ...without(version, "servers"), ...(Object.keys(servers).length > 0 && { servers }) };
}

export interface Accepted {
  version: LibraryVersion;
  /** Whether this copy wasn't there before. */
  added: boolean;
  /** Whether only its focus trees are new: the map part was there. */
  trees: boolean;
  /** Why it doesn't count for every server yet. */
  waiting: Waiting | null;
}

export const isBlocked = async (store: Pick<LibraryStore, "blocked">, { id, isOwner }: Pick<Sender, "id" | "isOwner">) =>
  !isOwner && (await store.blocked()).some((person) => person.id === id);

/** List a copy whose files are all there. Whether it counts for everyone at
 * once, waits for the owner, or is for one server only, is decided here. */
export function acceptVersion(store: LibraryStore, sender: Sender, body: unknown, steam: SteamAnswer, now = Date.now()): Promise<Accepted> {
  return inTurn(async () => {
    if (await isBlocked(store, sender)) refuse(403, "You can't add mods any more. Ask the GameMaster team if that is a mistake.");
    const all = await store.versions();
    const { version: sent, size, big, onlyHere } = readVersion(body, sender, all, now);
    // Everything else stands on it, and only a copy with every DLC is whole.
    if (sent.isGame && !sender.isOwner) refuse(403, "The game itself is only added by GameMaster's owner.");
    const ofThisMod = all.filter((version) => modKey(version) === modKey(sent));
    const live = liveCopy(all, modKey(sent));

    // Packs the library has are taken as they are there: those everyone has or
    // had of this mod, and those this server sent itself.
    const everyones = everyonesCopies(all, modKey(sent)).flatMap(packsOf);
    const listedPacks = all.flatMap(packsOf);
    const stored = ({ fingerprint: print }: StoredPack) => everyones.find((pack) => printOf(pack) === print) ?? listedPacks.find((pack) => pack.fingerprint === placeOf(sender.guildId, print));
    const place = <T extends StoredPack>(pack: T): T =>
      (stored(pack) as T | undefined) ?? { ...pack, fingerprint: placeOf(sender.guildId, pack.fingerprint), print: pack.fingerprint };
    const hasMap = stored(sent) !== undefined;
    const map = place<StoredPack>({ fingerprint: sent.fingerprint, files: sent.files, ...(sent.uses && { uses: sent.uses }) });
    const focuses = sent.focuses && place(sent.focuses);

    const known = ofThisMod.find((version) => version.fingerprint === map.fingerprint && version.focuses?.fingerprint === focuses?.fingerprint);
    const same = ofThisMod.filter((version) => isSameCopy(version, { ...map, focuses }));
    const isNewest = isFromSteam(size, steam);
    const steamDate = isNewest ? steam.updated : undefined;
    // The owner's no is about what is in it, whoever sends it.
    const noAt = known && isEveryones(known) ? 0 : Math.max(0, ...same.map(({ declinedAt = 0 }) => declinedAt));
    // Steam has them as an update that came after the no.
    const isBack = noAt > 0 && steamDate !== undefined && steamDate > noAt;
    if (noAt > 0 && !sender.isOwner && !isBack) refuse(409, "GameMaster's owner took this copy back. It works again with the mod's next update.");

    // What a mod everyone has goes on top of is only changed by the owner.
    const parent = sent.parent !== undefined && (sender.isOwner || !live) ? sent.parent : live?.parent ?? known?.parent;
    const version: LibraryVersion = {
      ...without(sent, "uses", "parent"), ...known, ...map, ...(focuses && { focuses }), ...(!known && { id: newId({ ...sent, ...map, focuses }) }),
      ...(steamDate && { steamDate: Math.max(steamDate, known?.steamDate ?? 0) }), ...(parent !== undefined && !sent.isGame && { parent }),
    };
    // Whoever sends the same again may not have compared them. What everyone
    // has changes nothing.
    const found = known && known === live ? [] : [...new Set([...same.flatMap(({ waiting }) => (waiting && !waiting.unsure && waiting.big) || []), ...big])];
    const reasons = [
      ...reasonsToAsk({ version: { ...version, name: sent.name }, size, big: found, isChanged: !known || known !== live }, all, steam, sender),
      ...(isBack && !sender.isOwner ? ["GameMaster's owner took these files back before."] : []),
    ];

    let result: LibraryVersion;
    if (known && known === live) {
      // What everyone has: only its dates move, and this server is back on it.
      result = reasons.length > 0 || onlyHere ? known : { ...version, filesDate: Math.max(known.filesDate, sent.filesDate), liveAt: everyoneSince(known) };
    } else if (reasons.length === 0 && !onlyHere) {
      result = { ...forEveryone(version, now), ...(sent.news && { news: sent.news }) };
    } else {
      // Whoever had it once, and got an update since, stays on that.
      const others = Object.entries(known?.servers ?? {}).filter(([guildId]) => ownCopy(all, modKey(sent), guildId) === known);
      const servers = { ...Object.fromEntries(others), [sender.guildId]: now };
      const isAsked = known !== undefined && requestsIn(all).some(({ id }) => id === idOf(known));
      const wait = { reasons, ...(found.length > 0 && { big: found }), since: now, ...(sender.doubt && { unsure: true as const }) };
      // The owner is asked about it already, or nobody has to be.
      if (known && (isAsked || (onlyHere && !known.waiting))) {
        result = { ...known, ...map, ...(focuses && { focuses }), servers, ...(version.steamDate && { steamDate: version.steamDate }) };
      } else {
        result = {
          ...version, servers, waiting: onlyHere ? { ...wait, reasons: [], onlyHere: true } : wait, addedBy: sent.addedBy,
          ...(sent.news && { news: sent.news }),
          // One everyone had stays what an undo goes back to.
          ...(known && isEveryones(known) && { liveAt: everyoneSince(known) }),
        };
      }
    }
    for (const { fingerprint, files } of packsOf(result)) {
      if (listedPacks.some((pack) => pack.fingerprint === fingerprint)) continue;
      for (const { name, size: bytes } of files) {
        if ((await store.fileSize(fingerprint, name)) !== bytes) refuse(424, "Not everything has arrived yet. Try again.");
      }
    }
    const save = async (before: LibraryVersion | undefined, after: LibraryVersion) => {
      if (JSON.stringify(after) !== JSON.stringify(before)) await store.saveVersion(after);
    };
    await save(known, result);
    // A server is on one copy: the last one it sent or asked for.
    for (const other of all) if (other !== known && modKey(other) === modKey(sent)) await save(other, withoutServer(other, sender.guildId));
    const forOne: Waiting | null = onlyHere ? { reasons: [], since: now, onlyHere: true } : null;
    return { version: result, added: !known, trees: !known && hasMap, waiting: known && known === live ? null : (forOne ?? result.waiting ?? null) };
  });
}

/** The owner's yes or no to a copy that waits. */
export function decideOn(store: LibraryStore, id: string, approve: boolean, now = Date.now()): Promise<LibraryVersion> {
  return inTurn(async () => {
    const decided = decide(await store.versions(), id, approve, now);
    if (decided.length === 0) refuse(404, "This was decided already");
    for (const version of decided) await store.saveVersion(version);
    return decided[0];
  });
}

/** Take a mod's last update back, for everyone. */
export function undoUpdate(store: LibraryStore, key: string, now = Date.now()): Promise<LibraryVersion> {
  return inTurn(async () => {
    const taken = undo(await store.versions(), key, now);
    if (taken.length === 0) refuse(409, "There is no older copy of this mod to go back to");
    for (const version of taken) await store.saveVersion(version);
    return taken[0];
  });
}

/** Say anew what a mod goes on top of. */
export function setParent(store: LibraryStore, key: string, parent: unknown): Promise<LibraryVersion> {
  return inTurn(async () => {
    const all = await store.versions();
    const versions = all.filter((version) => modKey(version) === key && !version.isGame);
    if (versions.length === 0 || !isParentOf(parent, key, all)) return refuse(400, "The mod it goes on top of isn't in the library");
    for (const version of versions) await store.saveVersion({ ...version, parent: storedParent(parent, key) });
    return versions[0];
  });
}

export function setBlocked(store: LibraryStore, person: { id: string; name: string }, blocked: boolean, now = Date.now()): Promise<BlockedPerson[]> {
  return inTurn(async () => {
    const others = (await store.blocked()).filter(({ id }) => id !== person.id);
    const list = blocked ? [...others, { ...person, at: now }] : others;
    await store.saveBlocked(list);
    return list;
  });
}

/** Make room: parts nobody listed within a day, and, once the library fills
 * up, replaced focus trees and the oldest copies of mods that have newer ones.
 * Of the copies they were made from, finished maps only need the focus icons:
 * `inUse` are the packs those are in. */
export function tidyLibrary(store: LibraryStore, inUse: ReadonlySet<string> = new Set(), now = Date.now()): Promise<LibraryVersion[]> {
  return inTurn(async () => {
    // In this order: trees listed in between are not mistaken for missing.
    const versions = await store.versions();
    const parts = await store.parts();
    /** What some server gets now, or the owner is asked about. */
    const needed = new Set([
      ...requestsIn(versions).map(({ id }) => id),
      ...versions.flatMap((version) => Object.keys(version.servers ?? {}).flatMap((guildId) => ownCopy(versions, modKey(version), guildId) ?? [])).map(idOf),
      ...[...new Set(versions.map(modKey))].flatMap((key) => everyonesCopies(versions, key).slice(0, KEEP)).map(idOf),
    ]);
    // What the owner turned down goes first.
    const byAge = [...versions].sort((a, b) => Number(!a.declinedAt) - Number(!b.declinedAt) || a.addedAt - b.addedAt);
    const left = new Map(byAge.map((version) => [idOf(version), version]));
    const removed: LibraryVersion[] = [];
    const listedOf = (list: Iterable<LibraryVersion>) => new Set([...list].flatMap(packsOf).map((pack) => pack.fingerprint));
    const before = listedOf(versions);
    // Two versions can share their focus trees, and the pictures of an older one.
    const isKept = () => {
      const kept = listedOf(left.values());
      const shown = new Set([...left.values()].flatMap(packsOf).flatMap(({ uses = [] }) => uses.flatMap((pack) => pack.files.map((file) => `${pack.fingerprint}/${file.name}`))));
      return ({ fingerprint, name, putAt }: (typeof parts)[number]) =>
        kept.has(fingerprint) || shown.has(`${fingerprint}/${name}`) || (inUse.has(fingerprint) && name.startsWith("icons-")) || (!before.has(fingerprint) && now - putAt <= DAY);
    };
    const isFull = () => parts.filter(isKept()).reduce((sum, part) => sum + part.size, 0) > FULL;
    // Trees whose files went missing are forgotten: the next host who adds the
    // mod can then send them again.
    const stored = new Set(parts.map(({ fingerprint, name }) => `${fingerprint}/${name}`));
    for (const { focuses, ...version } of byAge) {
      if (!focuses || focuses.files.every(({ name }) => stored.has(`${focuses.fingerprint}/${name}`))) continue;
      await store.saveVersion(version);
      left.set(idOf(version), version);
    }
    for (const { earlier, ...version } of [...left.values()]) {
      if (!isFull()) break;
      if (!earlier) continue;
      await store.saveVersion(version);
      left.set(idOf(version), version);
    }
    for (const version of byAge) {
      if (!isFull()) break;
      if (needed.has(idOf(version)) || packsOf(version).length === 0) continue;
      if (version.declinedAt) {
        // Only its files go: the owner's no still counts.
        const { focuses } = version;
        const empty = { ...without(version, "uses", "earlier"), files: [], ...(focuses && { focuses: { ...without(focuses, "uses"), files: [] } }) };
        await store.saveVersion(empty);
        left.set(idOf(version), empty);
      } else {
        await store.unlist(idOf(version));
        left.delete(idOf(version));
      }
      removed.push(version);
    }
    const isStillKept = isKept();
    for (const part of parts) if (!isStillKept(part)) await store.removeFile(part.fingerprint, part.name);
    return removed;
  });
}

/** "bytes=0-99" → where to read. Null: the header makes no sense. */
export function readRange(header: string, size: number): { start: number; end: number } | null {
  const match = /^bytes=(\d+)-(\d*)$/.exec(header);
  if (!match) return null;
  const start = Number(match[1]);
  const end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  return start <= end ? { start, end } : null;
}
