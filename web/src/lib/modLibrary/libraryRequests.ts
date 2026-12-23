// What the library accepts from a browser. Mods are only stored, never run
// or unpacked here, so this is about names, sizes and nothing being replaced.
import type { LibraryStore } from "./libraryStore.ts";
import {
  FINGERPRINT, LIBRARY_LIMIT, modKey, PART_NAME, PART_SIZE, PERSON_LIMIT, sizeOf, WORKSHOP_ID, type LibraryPerson, type LibraryVersion,
} from "./libraryTypes.ts";

const MAX_FILES = 60;
const DAY = 24 * 60 * 60 * 1000;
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

  /** False when this would be too much for one day. */
  add(personId: string, bytes: number, now = Date.now()): boolean {
    const before = this.sent.get(personId);
    const today = before && now - before.since < DAY ? before : { since: now, bytes: 0 };
    if (today.bytes + bytes > PERSON_LIMIT) return false;
    this.sent.set(personId, { ...today, bytes: today.bytes + bytes });
    return true;
  }
}

/** `person` and `meter`: who sends it, and what they sent already. */
export async function acceptFile(
  store: LibraryStore, person: LibraryPerson, meter: UploadMeter, fingerprint: string, name: string, bytes: Uint8Array, sha256: string | null,
): Promise<void> {
  checkFileName(fingerprint, name);
  if (bytes.length === 0 || bytes.length > PART_SIZE) refuse(413, "This part is empty or too big");
  const digest = Buffer.from(await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>)).toString("hex");
  if (digest !== sha256) refuse(400, "This part was damaged on the way. Try again.");
  // Games already use what is listed: it can't be swapped for something else.
  if ((await store.versions()).some((version) => version.fingerprint === fingerprint)) refuse(409, "The library already has this version");
  if (!meter.add(person.id, bytes.length)) refuse(429, "You have added a lot today. Try again tomorrow.");
  const stored = (await store.parts()).reduce((sum, part) => sum + part.size, 0);
  if (stored + bytes.length > LIBRARY_LIMIT) refuse(507, "The mod library is full.");
  await store.putFile(fingerprint, name, bytes);
}

function readVersion(body: unknown, person: LibraryPerson, now: number): LibraryVersion {
  const { fingerprint, name, workshopId, isGame, files, filesDate } = (body ?? {}) as Record<string, unknown>;
  if (typeof fingerprint !== "string" || !FINGERPRINT.test(fingerprint)) return refuse(400, "Not a valid version");
  if (typeof name !== "string" || !name.trim() || name.length > 200) return refuse(400, "The mod needs a name");
  if (workshopId !== null && (typeof workshopId !== "string" || !WORKSHOP_ID.test(workshopId))) return refuse(400, "Not a Workshop number");
  if (typeof isGame !== "boolean" || typeof filesDate !== "number" || !Number.isFinite(filesDate)) return refuse(400, "Not a valid version");
  if (!Array.isArray(files) || files.length === 0 || files.length > MAX_FILES) return refuse(400, "Wrong number of files");
  const list = files.map((file: unknown) => {
    const { name: part, size } = (file ?? {}) as Record<string, unknown>;
    if (typeof part !== "string" || !PART_NAME.test(part) || typeof size !== "number") return refuse(400, "Not a valid file list");
    return { name: part, size };
  });
  if (new Set(list.map((file) => file.name)).size !== list.length || !list.some((file) => file.name === "texts-0")) refuse(400, "Not a valid file list");
  // A PC with a wrong clock must not hide later updates.
  return { fingerprint, name: name.trim(), workshopId, isGame, files: list, filesDate: Math.min(filesDate, now), addedAt: now, addedBy: person };
}

/** List a version whose files are all there. For one the library already has,
 * only the date moves: this host's copy may be fresher from Steam. */
export async function acceptVersion(
  store: LibraryStore, person: LibraryPerson, body: unknown, now = Date.now(),
): Promise<{ version: LibraryVersion; added: boolean }> {
  const version = readVersion(body, person, now);
  const known = (await store.versions()).find((other) => other.fingerprint === version.fingerprint);
  if (known) {
    const fresher = { ...known, filesDate: Math.max(known.filesDate, version.filesDate) };
    if (fresher.filesDate !== known.filesDate) await store.saveVersion(fresher);
    return { version: fresher, added: false };
  }
  for (const { name, size } of version.files) {
    if ((await store.fileSize(version.fingerprint, name)) !== size) refuse(409, "Not everything has arrived yet. Try again.");
  }
  await store.saveVersion(version);
  return { version, added: true };
}

/** Make room: parts nobody listed within a day, and, once the library fills
 * up, the oldest copies of mods that have newer ones. Finished maps don't
 * need the copies they were made from. */
export async function tidyLibrary(store: LibraryStore, now = Date.now()): Promise<LibraryVersion[]> {
  const [versions, parts] = await Promise.all([store.versions(), store.parts()]);
  const byAge = [...versions].sort((a, b) => a.filesDate - b.filesDate || a.addedAt - b.addedAt);
  const removed: LibraryVersion[] = [];
  let used = parts.reduce((sum, part) => sum + part.size, 0);
  for (const version of byAge) {
    if (used <= FULL) break;
    const newer = byAge.slice(byAge.indexOf(version) + 1).filter((other) => modKey(other) === modKey(version)).length;
    if (newer < KEEP) continue;
    await store.unlist(version.fingerprint);
    removed.push(version);
    used -= sizeOf(version);
  }
  const gone = new Set(removed.map((version) => version.fingerprint));
  const kept = new Set(versions.map((version) => version.fingerprint).filter((fingerprint) => !gone.has(fingerprint)));
  for (const part of parts) {
    if (gone.has(part.fingerprint) || (!kept.has(part.fingerprint) && now - part.putAt > DAY)) await store.removeFile(part.fingerprint, part.name);
  }
  return removed;
}

/** "bytes=0-99" → where to read. Null: the header makes no sense. */
export function readRange(header: string, size: number): { start: number; end: number } | null {
  const match = /^bytes=(\d+)-(\d*)$/.exec(header);
  if (!match) return null;
  const start = Number(match[1]);
  const end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  return start <= end ? { start, end } : null;
}
