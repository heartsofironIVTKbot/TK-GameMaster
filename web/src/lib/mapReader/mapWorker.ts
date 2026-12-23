// Runs the reader in the background, so the page never freezes while a mod
// is being read. The page's side of this is workerClient.ts.
import { makePack, openPack, planPack, type PackPlan } from "../modLibrary/modPack.ts";
import { convertPicture } from "./convertPicture.ts";
import { buildCustomMap, openMapSource, type CustomMap, type MapSource } from "./customMap.ts";
import { GameFiles, type SourceFolder } from "./gameFiles.ts";
import type { SaveCodes } from "./binaryFormat.ts";
import { needsCodes, readSave, type SaveData } from "./saveData.ts";

/** A folder on the host's PC. Only names: handing over every file of a big
 * mod at once takes the browser 20 seconds, and few of them are ever read. */
export interface FolderListing {
  id: number;
  name: string;
  files: string[];
}

/** A mod in the library, by the addresses of its text parts. */
export interface PackListing {
  fingerprint: string;
  /** Where its files are, up to and including the last slash. */
  address: string;
  texts: string[];
}

export type WorkerRequest =
  | { id: number; type: "open"; game: FolderListing | PackListing; mods: (FolderListing | PackListing)[] }
  | { id: number; type: "save"; save: Blob | null }
  | { id: number; type: "build"; date?: string }
  | { id: number; type: "picture"; path: string; width?: number }
  | { id: number; type: "plan"; folder: FolderListing }
  /** Make the pack that was planned last. */
  | { id: number; type: "pack" }
  /** The answer to a "need". */
  | { id: number; type: "file"; file: File | null };

export type PlannedPack = Pick<PackPlan, "fingerprint" | "name" | "workshopId" | "isGame"> & { filesDate: number };

export type WorkerReply =
  | { id: number; type: "progress"; step: string; done: number; total: number }
  | { id: number; type: "need"; folder: number; path: string }
  | { id: number; type: "opened"; mods: string[]; startDates: MapSource["startDates"] }
  | { id: number; type: "save"; mods: string[]; date: string | null }
  | { id: number; type: "built"; map: CustomMap }
  | { id: number; type: "picture"; picture: Blob | null }
  | { id: number; type: "planned"; pack: PlannedPack }
  | { id: number; type: "packed"; parts: Map<string, Blob> }
  | { id: number; type: "failed"; message: string };

let source: MapSource | null = null;
let save: SaveData | null = null;
let codes: SaveCodes | null = null;
let planned: { folder: SourceFolder; plan: PackPlan } | null = null;
/** Library mods that are open now, so another stack can use them again. */
let packs = new Map<string, Promise<SourceFolder>>();
let lastNeed = 0;
const needed = new Map<number, (file: File | null) => void>();

const reply = (message: WorkerReply) => self.postMessage(message);

function openListing(listing: FolderListing, onFile: (file: File) => void = () => {}): SourceFolder {
  return {
    name: listing.name,
    files: listing.files,
    read: async (path) => {
      const file = await new Promise<File | null>((resolve) => {
        const id = ++lastNeed;
        needed.set(id, resolve);
        reply({ id, type: "need", folder: listing.id, path });
      });
      if (!file) throw new Error(`${listing.name}/${path} is no longer there.`);
      onFile(file);
      return new Uint8Array(await file.arrayBuffer());
    },
  };
}

async function fetchPart(address: string, range?: string): Promise<Response> {
  // The browser's cache lets only one request at a time into a file, which
  // would fetch pictures one by one. They are remembered below instead.
  const answer = await fetch(address, range ? { headers: { Range: range }, cache: "no-store" } : {});
  if (!answer.ok) {
    const { error } = (await answer.json().catch(() => ({}))) as { error?: string };
    throw new Error(error ?? "The mod library could not be reached. Try again.");
  }
  return answer;
}

function openListedPack({ fingerprint, address, texts }: PackListing): Promise<SourceFolder> {
  const pictures = new Map<string, Promise<Uint8Array>>();
  return Promise.all(texts.map(async (name) => (await fetchPart(address + name)).blob())).then((parts) =>
    openPack(fingerprint, parts, (part, start, size) => {
      const place = `${part}:${start}`;
      let picture = pictures.get(place);
      if (!picture) {
        picture = fetchPart(address + part, `bytes=${start}-${start + size - 1}`).then(async (answer) => new Uint8Array(await answer.arrayBuffer()));
        pictures.set(place, picture);
        // A failed one may be asked for again.
        picture.catch(() => pictures.delete(place));
      }
      return picture;
    }),
  );
}

async function openAll(listings: readonly (FolderListing | PackListing)[]): Promise<SourceFolder[]> {
  const kept = new Map<string, Promise<SourceFolder>>();
  const folders = listings.map((listing) => {
    if ("files" in listing) return openListing(listing);
    const pack = packs.get(listing.fingerprint) ?? openListedPack(listing);
    kept.set(listing.fingerprint, pack);
    return pack;
  });
  try {
    const opened = await Promise.all(folders);
    packs = kept;
    return opened;
  } catch (error) {
    packs = new Map();
    throw error;
  }
}

async function handle(request: Exclude<WorkerRequest, { type: "file" }>): Promise<void> {
  const { id } = request;
  const progress = (step: string, done: number, total: number) => reply({ id, type: "progress", step, done, total });
  switch (request.type) {
    case "open": {
      source = null;
      const [game, ...mods] = await openAll([request.game, ...request.mods]);
      const files = await GameFiles.open(game, mods);
      source = await openMapSource(files, progress);
      return reply({ id, type: "opened", mods: files.mods.map((mod) => mod.name), startDates: source.startDates });
    }
    case "save":
      save = null;
      if (request.save) {
        const bytes = new Uint8Array(await request.save.arrayBuffer());
        if (needsCodes(bytes)) codes ??= (await (await fetchPart(`${self.location.origin}/api/mod-library/save-codes`)).json()) as SaveCodes;
        save = readSave(bytes, codes);
      }
      return reply({ id, type: "save", mods: save?.mods ?? [], date: save?.date ?? null });
    case "plan": {
      planned = null;
      let filesDate = 0;
      const folder = openListing(request.folder, (file) => (filesDate = Math.max(filesDate, file.lastModified)));
      const plan = await planPack(folder, progress);
      planned = { folder, plan };
      const { fingerprint, name, workshopId, isGame } = plan;
      return reply({ id, type: "planned", pack: { fingerprint, name, workshopId, isGame, filesDate } });
    }
    case "pack": {
      if (!planned) throw new Error("There is no mod to add.");
      const { folder, plan } = planned;
      planned = null;
      const convert = async (bytes: Uint8Array, frames: number) => {
        const picture = await convertPicture(bytes, { frames }).catch(() => null);
        return picture && new Uint8Array(await picture.arrayBuffer());
      };
      return reply({ id, type: "packed", parts: await makePack(folder, plan, convert, progress) });
    }
  }
  if (!source) throw new Error("Pick the game and its mods first.");
  if (request.type === "build") return reply({ id, type: "built", map: await buildCustomMap(source, save, request.date) });
  const bytes = await source.files.read(request.path);
  reply({ id, type: "picture", picture: bytes && (await convertPicture(bytes, { width: request.width })) });
}

self.addEventListener("message", ({ data }: MessageEvent<WorkerRequest>) => {
  if (data.type === "file") {
    needed.get(data.id)?.(data.file);
    needed.delete(data.id);
    return;
  }
  handle(data).catch((error: unknown) => {
    reply({ id: data.id, type: "failed", message: error instanceof Error ? error.message : String(error) });
  });
});
