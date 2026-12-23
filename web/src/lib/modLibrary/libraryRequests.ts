// What the library accepts from a browser. Mods are only stored, never run
// or unpacked here, so this is about names, sizes and nothing being replaced.
import type { LibraryStore } from "./libraryStore.ts";
import { FINGERPRINT, PART_NAME, PART_SIZE, WORKSHOP_ID, type LibraryVersion } from "./libraryTypes.ts";

const MAX_FILES = 60;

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

export async function acceptFile(store: LibraryStore, fingerprint: string, name: string, bytes: Uint8Array, sha256: string | null): Promise<void> {
  checkFileName(fingerprint, name);
  if (bytes.length === 0 || bytes.length > PART_SIZE) refuse(413, "This part is empty or too big");
  const digest = Buffer.from(await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>)).toString("hex");
  if (digest !== sha256) refuse(400, "This part was damaged on the way. Try again.");
  // Games already use what is listed: it can't be swapped for something else.
  if ((await store.versions()).some((version) => version.fingerprint === fingerprint)) refuse(409, "The library already has this version");
  await store.putFile(fingerprint, name, bytes);
}

function readVersion(body: unknown, now: number): LibraryVersion {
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
  return { fingerprint, name: name.trim(), workshopId, isGame, files: list, filesDate: Math.min(filesDate, now), addedAt: now };
}

/** List a version whose files are all there. For one the library already has,
 * only the date moves: this host's copy may be fresher from Steam. */
export async function acceptVersion(store: LibraryStore, body: unknown, now = Date.now()): Promise<LibraryVersion> {
  const version = readVersion(body, now);
  const known = (await store.versions()).find((other) => other.fingerprint === version.fingerprint);
  if (known) {
    const fresher = { ...known, filesDate: Math.max(known.filesDate, version.filesDate) };
    if (fresher.filesDate !== known.filesDate) await store.saveVersion(fresher);
    return fresher;
  }
  for (const { name, size } of version.files) {
    if ((await store.fileSize(version.fingerprint, name)) !== size) refuse(409, "Not everything has arrived yet. Try again.");
  }
  await store.saveVersion(version);
  return version;
}

/** "bytes=0-99" → where to read. Null: the header makes no sense. */
export function readRange(header: string, size: number): { start: number; end: number } | null {
  const match = /^bytes=(\d+)-(\d*)$/.exec(header);
  if (!match) return null;
  const start = Number(match[1]);
  const end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  return start <= end ? { start, end } : null;
}
