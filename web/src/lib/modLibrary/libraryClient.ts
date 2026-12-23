// The page's side of the mod library: see what is in it, and add to it.
import type { PickedFolder } from "../mapReader/browserFolder.ts";
import { libraryAddress, type MapReader } from "../mapReader/workerClient.ts";
import type { LibraryMod, LibraryVersion } from "./libraryTypes.ts";

const TRIES = 3;

async function readAnswer<T>(answer: Response): Promise<T> {
  const body = (await answer.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!answer.ok || !body) throw new Error(body?.error ?? "The mod library could not be reached. Try again.");
  return body;
}

export async function fetchLibrary(): Promise<LibraryMod[]> {
  return (await readAnswer<{ mods: LibraryMod[] }>(await fetch("/api/mod-library", { cache: "no-store" }))).mods;
}

async function sendPart(address: string, part: Blob): Promise<void> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", await part.arrayBuffer()));
  const sha256 = [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  for (let attempt = 1; ; attempt++) {
    try {
      await readAnswer(await fetch(address, { method: "PUT", body: part, headers: { "x-sha256": sha256 } }));
      return;
    } catch (error) {
      if (attempt === TRIES) throw error;
      await new Promise((resolve) => setTimeout(resolve, attempt * 1000));
    }
  }
}

export interface AddedMod {
  version: LibraryVersion;
  /** The library had exactly this version already. */
  known: boolean;
}

/** Add a folder to the library, sending only what it does not have yet. */
export async function addToLibrary(
  reader: MapReader,
  folder: PickedFolder,
  library: readonly LibraryMod[],
  progress: (step: string, done: number, total: number) => void,
): Promise<AddedMod> {
  const pack = await reader.planPack(folder);
  const list = async (files: LibraryVersion["files"]) =>
    (await readAnswer<{ version: LibraryVersion }>(
      await fetch("/api/mod-library", { method: "POST", body: JSON.stringify({ ...pack, files }), headers: { "Content-Type": "application/json" } }),
    )).version;

  const same = library.flatMap((mod) => mod.versions).find((version) => version.fingerprint === pack.fingerprint);
  if (same) return { version: await list(same.files), known: true };

  const parts = [...(await reader.makePack())];
  for (const [index, [name, part]] of parts.entries()) {
    progress("Saving to the library", index, parts.length);
    await sendPart(libraryAddress(pack.fingerprint) + name, part);
  }
  return { version: await list(parts.map(([name, part]) => ({ name, size: part.size }))), known: false };
}
