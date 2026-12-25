// The page's side of the mod library: see what is in it, and add to it.
import type { PickedFolder } from "../mapReader/browserFolder.ts";
import { libraryAddress, type MapReader } from "../mapReader/workerClient.ts";
import type { PlannedPack } from "../mapReader/mapWorker.ts";
import { packsOf, type FocusPack, type LibraryMod, type ListedVersion, type StoredPack } from "./libraryTypes.ts";

const TRIES = 3;

/** `status`: the server's answer, e.g. 401 for "log in first". */
export class LibraryError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function readAnswer<T>(answer: Response): Promise<T> {
  const body = (await answer.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!answer.ok || !body) throw new LibraryError(answer.status, body?.error ?? "The mod library could not be reached. Try again.");
  return body;
}

/** Refused for good (no access, there already, full, too much today): asking
 * again is no use. */
const isFinal = (error: unknown) => error instanceof LibraryError && [401, 403, 409, 413, 429, 507].includes(error.status);

export async function fetchLibrary(): Promise<LibraryMod[]> {
  return (await readAnswer<{ mods: LibraryMod[] }>(await fetch("/api/mod-library", { cache: "no-store" }))).mods;
}

export async function sendPart<T>(address: string, part: Blob): Promise<T> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", await part.arrayBuffer()));
  const sha256 = [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  for (let attempt = 1; ; attempt++) {
    try {
      return await readAnswer<T>(await fetch(address, { method: "PUT", body: part, headers: { "x-sha256": sha256 } }));
    } catch (error) {
      if (attempt === TRIES || isFinal(error)) throw error;
      await new Promise((resolve) => setTimeout(resolve, attempt * 1000));
    }
  }
}

export interface AddedMod {
  version: ListedVersion;
  /** The library had exactly this version already. */
  known: boolean;
  /** "same": the library had these focus trees already; "older": it has newer
   * ones; else why they could not be saved. */
  trees: "added" | "same" | "older" | { failed: string };
}

/** Add a folder to the library, sending only what it does not have yet. */
export async function addToLibrary(
  reader: MapReader,
  folder: PickedFolder,
  library: readonly LibraryMod[],
  progress: (step: string, done: number, total: number) => void,
): Promise<AddedMod> {
  let versions = library.flatMap((mod) => mod.versions);
  const filesOf = (fingerprint: string) => versions.flatMap(packsOf).find((pack) => pack.fingerprint === fingerprint)?.files;
  /** Its files in the library. Those it doesn't have are made and sent first:
   * only for what was planned last. */
  const store = async (fingerprint: string, step: string): Promise<StoredPack["files"]> => {
    const known = filesOf(fingerprint);
    if (known) return known;
    const parts = [...(await reader.makePack())];
    try {
      for (const [index, [name, part]] of parts.entries()) {
        progress(step, index, parts.length);
        await sendPart(libraryAddress(fingerprint) + name, part);
      }
    } catch (error) {
      if (!(error instanceof LibraryError && error.status === 409)) throw error;
      // Someone else was quicker.
      versions = (await fetchLibrary()).flatMap((mod) => mod.versions);
      const theirs = filesOf(fingerprint);
      if (!theirs) throw error;
      return theirs;
    }
    return parts.map(([name, part]) => ({ name, size: part.size }));
  };

  const list = async (pack: PlannedPack, files: StoredPack["files"], focuses?: FocusPack) => {
    const body = JSON.stringify({ ...pack, files, focuses });
    const answer = await fetch("/api/mod-library", { method: "POST", body, headers: { "Content-Type": "application/json" } });
    return (await readAnswer<{ version: ListedVersion }>(answer)).version;
  };

  const pack = await reader.planPack(folder);
  const same = versions.find((version) => version.fingerprint === pack.fingerprint);
  const files = await store(pack.fingerprint, "Saving to the library");
  // The map works without the trees, so whatever happens to them, the mod is in.
  const version = await list(pack, files);
  versions = [version, ...versions];
  const done = { known: same !== undefined, version };
  try {
    const { fingerprint, filesDate, whole } = await reader.planPack(folder, true);
    const before = version.focuses;
    // They can have changed on their own, or be missing from an older copy.
    if (before && before.fingerprint !== fingerprint && filesDate < before.filesDate) return { ...done, trees: "older" };
    const focuses = { fingerprint, files: await store(fingerprint, "Focus trees, saving to the library"), filesDate, whole };
    const after = await list({ ...pack, filesDate: Math.max(pack.filesDate, filesDate) }, files, focuses);
    if (after.focuses?.fingerprint !== fingerprint) return { ...done, version: after, trees: "older" };
    return { ...done, version: after, trees: before?.fingerprint === fingerprint ? "same" : "added" };
  } catch (error) {
    return { ...done, trees: { failed: error instanceof Error ? error.message : String(error) } };
  }
}
