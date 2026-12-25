// What the library accepts from a browser. Mods are only stored, never run
// or unpacked here, so this is about names, sizes and nothing being replaced.
import type { LibraryStore } from "./libraryStore.ts";
import {
  FINGERPRINT, LIBRARY_LIMIT, modKey, packsOf, PART_NAME, PART_SIZE, PERSON_LIMIT, WORKSHOP_ID,
  type FocusPack, type LibraryPerson, type LibraryVersion, type StoredPack,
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

/** `person` and `meter`: who sends it, and what they sent already. `inUse`:
 * packs that saved maps show icons of. */
export async function acceptFile(
  store: LibraryStore, person: LibraryPerson, meter: UploadMeter, fingerprint: string, name: string, bytes: Uint8Array, sha256: string | null,
  inUse: ReadonlySet<string> = new Set(),
): Promise<void> {
  checkFileName(fingerprint, name);
  if (bytes.length === 0 || bytes.length > PART_SIZE) refuse(413, "This part is empty or too big");
  const digest = Buffer.from(await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>)).toString("hex");
  if (digest !== sha256) refuse(400, "This part was damaged on the way. Try again.");
  // Games already use what is listed: it can't be swapped for something else.
  // Another browser packs the same icons differently, and maps know theirs by place.
  if (inUse.has(fingerprint) || (await store.versions()).flatMap(packsOf).some((pack) => pack.fingerprint === fingerprint)) refuse(409, "The library already has this version");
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

/** `text`, `picture`: how the names of its parts begin. */
function readPack(body: unknown, text: string, picture: string): StoredPack {
  const { fingerprint, files } = (body ?? {}) as Record<string, unknown>;
  if (typeof fingerprint !== "string" || !FINGERPRINT.test(fingerprint)) return refuse(400, "Not a valid version");
  if (!Array.isArray(files) || files.length === 0 || files.length > MAX_FILES) return refuse(400, "Wrong number of files");
  const list = files.map((file: unknown) => {
    const { name, size } = (file ?? {}) as Record<string, unknown>;
    const isPart = typeof name === "string" && PART_NAME.test(name) && [text, picture].includes(name.split("-")[0]);
    return isPart && typeof size === "number" ? { name, size } : refuse(400, "Not a valid file list");
  });
  if (new Set(list.map((file) => file.name)).size !== list.length || !list.some((file) => file.name === `${text}-0`)) refuse(400, "Not a valid file list");
  return { fingerprint, files: list };
}

/** A PC with a wrong clock must not hide later updates. */
const readDate = (value: unknown, now: number): number =>
  typeof value === "number" && Number.isFinite(value) ? Math.min(value, now) : refuse(400, "Not a valid version");

function readVersion(body: unknown, person: LibraryPerson, now: number): LibraryVersion {
  const { name, workshopId, isGame, filesDate, focuses } = (body ?? {}) as Record<string, unknown>;
  const pack = readPack(body, "texts", "pictures");
  if (typeof name !== "string" || !name.trim() || name.length > 200) return refuse(400, "The mod needs a name");
  if (workshopId !== null && (typeof workshopId !== "string" || !WORKSHOP_ID.test(workshopId))) return refuse(400, "Not a Workshop number");
  if (typeof isGame !== "boolean") return refuse(400, "Not a valid version");
  // Pages opened before there were focus trees send none.
  const trees: FocusPack | null =
    focuses === undefined ? null : {
      ...readPack(focuses, "trees", "icons"), filesDate: readDate((focuses as FocusPack).filesDate, now), ...((focuses as FocusPack).whole === true && { whole: true }),
    };
  return {
    ...pack, name: name.trim(), workshopId, isGame, ...(trees && { focuses: trees }), filesDate: readDate(filesDate, now), addedAt: now, addedBy: person,
  };
}

/** A known version with the focus trees someone's copy has now. A mod update
 * can change those and nothing else. The replaced ones stay stored: pages may
 * still show them, and a wrong upload can be undone. */
function withTrees(known: LibraryVersion, trees: FocusPack | undefined): LibraryVersion {
  const { focuses: before, earlier: replaced = [], ...version } = known;
  if (!trees || (before && trees.filesDate < before.filesDate)) return known;
  const stored = [...(before ? [before] : []), ...replaced];
  const same = stored.find((pack) => pack.fingerprint === trees.fingerprint);
  const earlier = stored.filter((pack) => pack !== same);
  // What is stored counts, not how this browser would have packed them.
  return { ...version, focuses: { ...(same ?? trees), filesDate: trees.filesDate }, ...(earlier.length > 0 && { earlier }) };
}

/** List a version whose files are all there. For one the library already has,
 * only its focus trees and its date move: this host's copy may be fresher from
 * Steam. `trees`: whether they are the ones that count now, and weren't before. */
export function acceptVersion(
  store: LibraryStore, person: LibraryPerson, body: unknown, now = Date.now(),
): Promise<{ version: LibraryVersion; added: boolean; trees: boolean }> {
  return inTurn(async () => {
    const version = readVersion(body, person, now);
    const known = (await store.versions()).find((other) => other.fingerprint === version.fingerprint);
    const result = known ? { ...withTrees(known, version.focuses), filesDate: Math.max(known.filesDate, version.filesDate) } : version;
    const trees = result.focuses !== undefined && result.focuses.fingerprint !== known?.focuses?.fingerprint;
    const stored = new Set((known ? packsOf(known) : []).map((pack) => pack.fingerprint));
    for (const { fingerprint, files } of packsOf(result)) {
      if (stored.has(fingerprint)) continue;
      for (const { name, size } of files) {
        if ((await store.fileSize(fingerprint, name)) !== size) refuse(409, "Not everything has arrived yet. Try again.");
      }
    }
    if (JSON.stringify(result) !== JSON.stringify(known)) await store.saveVersion(result);
    return { version: result, added: !known, trees };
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
    const byAge = [...versions].sort((a, b) => a.filesDate - b.filesDate || a.addedAt - b.addedAt);
    const left = new Map(byAge.map((version) => [version.fingerprint, version]));
    const removed: LibraryVersion[] = [];
    const listedOf = (list: Iterable<LibraryVersion>) => new Set([...list].flatMap(packsOf).map((pack) => pack.fingerprint));
    const before = listedOf(versions);
    // Two versions can share their focus trees.
    const isKept = () => {
      const kept = listedOf(left.values());
      return ({ fingerprint, name, putAt }: (typeof parts)[number]) =>
        kept.has(fingerprint) || (inUse.has(fingerprint) && name.startsWith("icons-")) || (!before.has(fingerprint) && now - putAt <= DAY);
    };
    const isFull = () => parts.filter(isKept()).reduce((sum, part) => sum + part.size, 0) > FULL;
    // Trees whose files went missing are forgotten: the next host who adds the
    // mod can then send them again.
    const stored = new Set(parts.map(({ fingerprint, name }) => `${fingerprint}/${name}`));
    for (const { focuses, ...version } of byAge) {
      if (!focuses || focuses.files.every(({ name }) => stored.has(`${focuses.fingerprint}/${name}`))) continue;
      await store.saveVersion(version);
      left.set(version.fingerprint, version);
    }
    for (const { earlier, ...version } of [...left.values()]) {
      if (!isFull()) break;
      if (!earlier) continue;
      await store.saveVersion(version);
      left.set(version.fingerprint, version);
    }
    for (const version of byAge) {
      if (!isFull()) break;
      const newer = byAge.slice(byAge.indexOf(version) + 1).filter((other) => modKey(other) === modKey(version)).length;
      if (newer < KEEP) continue;
      await store.unlist(version.fingerprint);
      left.delete(version.fingerprint);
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
