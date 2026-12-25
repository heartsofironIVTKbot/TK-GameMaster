// Runs the reader in the background, so the page never freezes while a mod
// is being read. The page's side of this is workerClient.ts.
import { makeTrees, type MapTrees } from "../customMaps/makeTrees.ts";
import { makeNews, marksOf, type ModNews, type TreeMarks } from "../modLibrary/modNews.ts";
import { makePack, openPack, planFocusPack, planPack, withFocuses, type MadePack, type OpenedPack, type PackPlan } from "../modLibrary/modPack.ts";
import { convertPicture } from "./convertPicture.ts";
import { buildCustomMap, openMapSource, startOf, type CustomMap, type MapSource } from "./customMap.ts";
import { openFocusSource, readMapFocuses, type FocusSource } from "./focusTexts.ts";
import { dlcsOf, GameFiles, readModInfo, type SourceFolder } from "./gameFiles.ts";
import type { SaveCodes } from "./binaryFormat.ts";
import { needsCodes, readSave, type SaveData } from "./saveData.ts";
import { browserPictures } from "./textIconSheet.ts";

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
  /** What must be in it. */
  print: string;
  /** Where its files are, up to and including the last slash. */
  address: string;
  texts: string[];
}

export interface ModListing extends PackListing {
  name: string;
  /** Null: added to the library before focus trees were kept. */
  focuses: PackListing | null;
}

export type WorkerRequest =
  | { id: number; type: "open"; game: FolderListing | ModListing; mods: (FolderListing | ModListing)[] }
  | { id: number; type: "save"; save: Blob | null }
  | { id: number; type: "build"; date?: string }
  /** The focus trees that go with the map built last. */
  | { id: number; type: "trees" }
  /** Those as files to store, now that it is known where the pictures are. */
  | { id: number; type: "tree-files"; places: ReadonlyMap<string, string> }
  | { id: number; type: "picture"; path: string; width?: number }
  /** What the mod is in the library, or what its focus trees are there. */
  | { id: number; type: "plan"; folder: FolderListing; focuses: boolean }
  /** Make the pack that was planned last. `older`: the library's copy before
   * it, which has most of its pictures already. */
  | { id: number; type: "pack"; older: PackListing | null }
  /** What the folder planned last changes about the library's copy of it, on
   * top of `below`. `trees`: whether to compare the focus trees too. */
  | { id: number; type: "news"; below: ModListing[]; before: ModListing; after: FolderListing; trees: boolean }
  /** The answer to a "need". */
  | { id: number; type: "file"; file: File | null };

/** `needs`: names of the mods it says it goes on top of. */
export type PlannedPack = Pick<PackPlan, "fingerprint" | "name" | "workshopId" | "isGame" | "whole"> & { filesDate: number; needs: string[] };

export type WorkerReply =
  | { id: number; type: "progress"; step: string; done: number; total: number }
  | { id: number; type: "need"; folder: number; path: string }
  | { id: number; type: "opened"; mods: string[]; startDates: MapSource["startDates"] }
  | { id: number; type: "save"; mods: string[]; date: string | null }
  | { id: number; type: "built"; map: CustomMap }
  /** `without`: mods whose trees the library doesn't have. A tree could then be
   * the wrong one, so there are none at all. */
  | { id: number; type: "trees"; trees: Omit<MapTrees, "finish"> | null; without: string[] }
  | { id: number; type: "tree-files"; files: Blob[] }
  | { id: number; type: "picture"; picture: Blob | null }
  | { id: number; type: "planned"; pack: PlannedPack }
  | { id: number; type: "packed"; pack: MadePack }
  | { id: number; type: "news"; news: ModNews }
  | { id: number; type: "failed"; message: string };

let source: MapSource | null = null;
/** What `source` was opened from. */
let listings: (FolderListing | ModListing)[] = [];
/** What the last map was made from: another save may be picked since. */
let built: { source: MapSource; listings: (FolderListing | ModListing)[]; save: SaveData | null; date: string } | null = null;
/** The focus trees of a source, once someone asked for them. */
const trees = new WeakMap<MapSource, Promise<{ source: MapSource; focuses: FocusSource }>>();
/** The last trees made, until they are stored. */
let made: MapTrees | null = null;
let save: SaveData | null = null;
let codes: SaveCodes | null = null;
/** Of folders that were looked at and may be added next, by folder and kind. */
const plans = new Map<string, { folder: SourceFolder; plan: PackPlan; filesDate: number }>();
/** The plan last asked for. */
let planned: { folder: SourceFolder; plan: PackPlan } | null = null;
/** Their texts stay in memory: past this many bytes the oldest go. */
const PLANS_LIMIT = 400e6;
/** Library mods that are open now, so another stack can use them again. */
let packs = new Map<string, Promise<OpenedPack>>();
let lastNeed = 0;
const needed = new Map<number, (file: File | null) => void>();

const reply = (message: WorkerReply) => self.postMessage(message);

/** What a folder would be in the library. Asked twice, it is there at once. */
async function planFor(listing: FolderListing, focuses: boolean, progress: (step: string, done: number, total: number) => void) {
  const key = `${listing.id}:${focuses}`;
  const known = plans.get(key);
  if (known) return known;
  let filesDate = 0;
  const folder = openListing(listing, (file) => (filesDate = Math.max(filesDate, file.lastModified)));
  const plan = await (focuses ? planFocusPack : planPack)(folder, progress);
  const made = { folder, plan, filesDate };
  plans.set(key, made);
  const weight = ({ texts }: PackPlan) => texts.reduce((sum, { bytes }) => sum + bytes.length, 0);
  let total = [...plans.values()].reduce((sum, entry) => sum + weight(entry.plan), 0);
  for (const [old, entry] of [...plans].slice(0, -2)) {
    if (total <= PLANS_LIMIT) break;
    total -= weight(entry.plan);
    plans.delete(old);
  }
  return made;
}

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

function openListedPack({ fingerprint, print, address, texts }: PackListing): Promise<OpenedPack> {
  const pictures = new Map<string, Promise<Uint8Array>>();
  return Promise.all(texts.map(async (name) => (await fetchPart(address + name)).blob())).then((parts) =>
    openPack(fingerprint, parts, (part, start, size, holder) => {
      const place = `${holder}/${part}:${start}`;
      let picture = pictures.get(place);
      if (!picture) {
        picture = fetchPart(new URL(`../${holder}/${part}`, address).href, `bytes=${start}-${start + size - 1}`).then(async (answer) => new Uint8Array(await answer.arrayBuffer()));
        pictures.set(place, picture);
        // A failed one may be asked for again.
        picture.catch(() => pictures.delete(place));
      }
      return picture;
    }, print),
  );
}

async function openAll(listings: readonly (FolderListing | PackListing)[]): Promise<SourceFolder[]> {
  const kept = new Map<string, Promise<OpenedPack>>();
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

/** The same mods with their focus trees. Only read when someone wants them:
 * they are as large as everything else together. */
async function openTrees(map: MapSource, from: typeof listings, withGains = true): Promise<{ source: MapSource; focuses: FocusSource }> {
  const folders = await openAll(from);
  const focuses = await Promise.all(from.map((listing) => ("focuses" in listing && listing.focuses ? openListedPack(listing.focuses) : null)));
  const merged = folders.map((folder, index) => (focuses[index] ? withFocuses(folder, focuses[index]) : folder));
  const files = await GameFiles.open(merged[0], merged.slice(1));
  // Without every event nobody can say what a path leads to.
  const isWhole = from.every((listing, index) => "files" in listing || focuses[index]?.info.whole);
  return { source: { ...map, files, defs: { ...map.defs, files } }, focuses: await openFocusSource(files, withGains && isWhole) };
}

/** The start of a game with these mods: its map and what is in its trees. */
async function startWith(from: typeof listings, withTrees: boolean, say: (step: string) => void): Promise<{ map: CustomMap; trees: TreeMarks }> {
  say("Opening the mods");
  const [game, ...mods] = await openAll(from);
  const map = await openMapSource(await GameFiles.open(game, mods), (step) => say(step));
  say("Drawing the map");
  const drawn = await buildCustomMap(map, null);
  if (!withTrees) return { map: drawn, trees: {} };
  say("Reading the focus trees");
  const opened = await openTrees(map, from, false);
  return { map: drawn, trees: marksOf((await readMapFocuses(opened.source, opened.focuses, null, startOf(map))).nations) };
}

/** Pictures that look different now, also those the game or another mod has
 * under the same name. */
function redrawnIn(plan: PackPlan, before: OpenedPack): Set<string> {
  const old = new Map([...before.pictures].map(([path, { hash }]) => [path.toLowerCase(), hash]));
  const now = new Map(plan.pictures.map(({ path, hash }) => [path.toLowerCase(), hash]));
  return new Set([...old.keys(), ...now.keys()].filter((path) => old.get(path) !== now.get(path)));
}

async function handle(request: Exclude<WorkerRequest, { type: "file" }>): Promise<void> {
  const { id } = request;
  const progress = (step: string, done: number, total: number) => reply({ id, type: "progress", step, done, total });
  // The host sees the same steps a second time, for another part of the mod.
  const treeProgress = (step: string, done: number, total: number) => progress(`Focus trees, ${step.toLowerCase()}`, done, total);
  switch (request.type) {
    case "open": {
      source = null;
      built = null;
      made = null;
      const from = [request.game, ...request.mods];
      const [game, ...mods] = await openAll(from);
      const files = await GameFiles.open(game, mods);
      source = await openMapSource(files, progress);
      listings = from;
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
      const { folder, plan, filesDate } = await planFor(request.folder, request.focuses, request.focuses ? treeProgress : progress);
      planned = { folder, plan };
      const { fingerprint, name, workshopId, isGame, whole } = plan;
      const { dependencies: needs } = await readModInfo(folder);
      return reply({ id, type: "planned", pack: { fingerprint, name, workshopId, isGame, ...(whole && { whole }), filesDate, needs } });
    }
    case "news": {
      if (!planned) throw new Error("There is no mod to compare.");
      // Opened anew for whatever comes next.
      source = null;
      built = null;
      made = null;
      const { below, before, after, trees: withTrees } = request;
      const isGame = planned.plan.isGame;
      // Where the library only has old focus trees, or none, there is nothing to compare them with.
      const canCompare = withTrees && [...below, before].every((listing) => listing.focuses);
      const steps = { done: 0 };
      const say = (which: string) => (step: string) => progress(`${which}: ${step.toLowerCase()}`, Math.min(++steps.done, 19), 20);
      const stack = (last: FolderListing | ModListing) => (isGame ? [last] : [...below, last]);
      if (isGame) {
        const has = dlcsOf(planned.folder.files);
        const missing = [...dlcsOf((await openListedPack(before)).files)].filter((dlc) => !has.has(dlc));
        if (missing.length > 0) throw new Error(`This copy of the game lacks DLCs that GameMaster's copy has: ${missing.join(", ")}.`);
      }
      const old = await startWith(stack(before), canCompare, say("Before the update"));
      const redrawn = redrawnIn(planned.plan, await packs.get(before.fingerprint)!);
      const now = await startWith(stack(after), canCompare, say("After the update"));
      return reply({ id, type: "news", news: makeNews(old.map, now.map, canCompare ? [old.trees, now.trees] : null, redrawn) });
    }
    case "pack": {
      if (!planned) throw new Error("There is no mod to add.");
      const { folder, plan } = planned;
      planned = null;
      const convert = async (bytes: Uint8Array, frames: number, strip: boolean) => {
        const picture = await convertPicture(bytes, { frames, strip, compressAll: plan.kind === "focuses" }).catch(() => null);
        return picture && new Uint8Array(await picture.arrayBuffer());
      };
      const older = request.older && (await (packs.get(request.older.fingerprint) ?? openListedPack(request.older)));
      return reply({ id, type: "packed", pack: await makePack(folder, plan, convert, plan.kind === "focuses" ? treeProgress : progress, older) });
    }
  }
  if (!source) throw new Error("Pick the game and its mods first.");
  if (request.type === "build") {
    const from = { source, listings, save, date: startOf(source, request.date) };
    const map = await buildCustomMap(source, save, request.date);
    if (from.source === source) built = from;
    return reply({ id, type: "built", map });
  }
  if (request.type === "tree-files") {
    if (!made) throw new Error("Make the focus trees first.");
    progress("Zipping the focus trees", 0, 1);
    const files = await made.finish(request.places);
    made = null;
    return reply({ id, type: "tree-files", files });
  }
  if (request.type === "trees") {
    if (!built) throw new Error("Make the map first.");
    made = null;
    const from = built;
    const without = from.listings.flatMap((listing) => ("focuses" in listing && !listing.focuses ? listing.name : []));
    if (without.length > 0) return reply({ id, type: "trees", trees: null, without });
    progress("Opening the focus trees", 0, 1);
    const opening = trees.get(from.source) ?? openTrees(from.source, from.listings);
    trees.set(from.source, opening);
    // A failed one may be asked for again.
    opening.catch(() => trees.delete(from.source));
    const opened = await opening;
    const { finish, ...rest } = await makeTrees(opened.source, opened.focuses, from.save, from.date, browserPictures, (done, total) =>
      progress("Making the focus trees", done, total),
    );
    made = { finish, ...rest };
    return reply({ id, type: "trees", trees: rest, without });
  }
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
