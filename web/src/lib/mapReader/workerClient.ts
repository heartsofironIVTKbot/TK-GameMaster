// The page's side of mapWorker.ts: ask for a map, get a map.
import { packSize, printOf, type ListedVersion, type StoredPack } from "../modLibrary/libraryTypes.ts";
import type { ModNews } from "../modLibrary/modNews.ts";
import type { MadePack } from "../modLibrary/modPack.ts";
import { openPickedFile, type PickedFolder } from "./browserFolder.ts";
import type { FolderListing, ModListing, PackListing, PlannedPack, WorkerReply, WorkerRequest } from "./mapWorker.ts";

type Answer<T extends WorkerReply["type"]> = Extract<WorkerReply, { type: T }>;
type Unnumbered<T> = T extends unknown ? Omit<T, "id"> : never;
/** A folder on this PC, or a mod in the library. */
export type ModSource = PickedFolder | ListedVersion;

interface Waiting {
  resolve: (reply: WorkerReply) => void;
  reject: (error: Error) => void;
}

export const libraryAddress = (fingerprint: string) => `${window.location.origin}/api/mod-library/${fingerprint}/`;

/** The parts with its texts, in order. Their size makes the browser ask again
 * when the same mod was removed and added by someone whose browser packs it
 * differently: it keeps what it has seen for a year. */
function packListing(pack: StoredPack): PackListing {
  const { fingerprint, files } = pack;
  const number = (name: string) => Number(name.split("-")[1]);
  const texts = files.filter(({ name }) => /^(texts|trees)-/.test(name)).sort((a, b) => number(a.name) - number(b.name));
  const size = packSize({ files: texts });
  return { fingerprint, print: printOf(pack), address: libraryAddress(fingerprint), texts: texts.map(({ name }) => `${name}?${size}`) };
}

export class MapReader {
  private readonly worker = new Worker(new URL("./mapWorker.ts", import.meta.url), { type: "module" });
  private readonly waiting = new Map<number, Waiting>();
  /** Folders the worker may ask files from. */
  private readonly folders: PickedFolder[] = [];
  private lastId = 0;

  constructor(onProgress: (step: string, done: number, total: number) => void) {
    this.worker.addEventListener("message", ({ data }: MessageEvent<WorkerReply>) => {
      if (data.type === "progress") {
        onProgress(data.step, data.done, data.total);
      } else if (data.type === "need") {
        void this.fetch(data.folder, data.path).then((file) => this.send({ id: data.id, type: "file", file }));
      } else {
        const waiting = this.waiting.get(data.id);
        this.waiting.delete(data.id);
        if (data.type === "failed") waiting?.reject(new Error(data.message));
        else waiting?.resolve(data);
      }
    });
    this.worker.addEventListener("error", (event) => {
      const error = new Error(event.message || "The map reader stopped working.");
      for (const waiting of this.waiting.values()) waiting.reject(error);
      this.waiting.clear();
    });
  }

  open(game: ModSource, mods: readonly ModSource[]): Promise<Answer<"opened">> {
    return this.ask({ type: "open", game: this.listing(game), mods: mods.map((mod) => this.listing(mod)) });
  }

  /** The save the next map is made from. Null: the mod's own opening. */
  readSave(save: Blob | null): Promise<Answer<"save">> {
    return this.ask({ type: "save", save });
  }

  async build(date?: string): Promise<Answer<"built">["map"]> {
    return (await this.ask<"built">({ type: "build", date })).map;
  }

  /** Every nation's focus tree on the map built last. The worker keeps them:
   * `treeFiles` gives them, once their pictures have a place. */
  async trees(): Promise<Pick<Answer<"trees">, "trees" | "without">> {
    const { trees, without } = await this.ask<"trees">({ type: "trees" });
    return { trees, without };
  }

  async treeFiles(places: ReadonlyMap<string, string>): Promise<Blob[]> {
    return (await this.ask<"tree-files">({ type: "tree-files", places })).files;
  }

  async picture(path: string, width?: number): Promise<Blob | null> {
    return (await this.ask<"picture">({ type: "picture", path, width })).picture;
  }

  /** What a folder, or only its focus trees, would be in the library. Quick
   * enough to always ask. */
  async planPack(folder: PickedFolder, focuses = false): Promise<PlannedPack> {
    return (await this.ask<"planned">({ type: "plan", folder: this.folderListing(folder), focuses })).pack;
  }

  /** The library's copy of the folder planned last. Converting thousands of
   * pictures takes a while: what `older` has already is left out. */
  async makePack(older: StoredPack | null = null): Promise<MadePack> {
    return (await this.ask<"packed">({ type: "pack", older: older && packListing(older) })).pack;
  }

  /** What the folder planned last changes about the library's copy of that
   * mod. `below`: the game and the mods it goes on top of. */
  async news(folder: PickedFolder, before: ListedVersion, below: readonly ListedVersion[], trees: boolean): Promise<ModNews> {
    const listing = (version: ListedVersion) => this.listing(version) as ModListing;
    return (await this.ask<"news">({ type: "news", below: below.map(listing), before: listing(before), after: this.folderListing(folder), trees })).news;
  }

  stop(): void {
    this.worker.terminate();
  }

  private listing(source: ModSource): FolderListing | ModListing {
    if (!("fingerprint" in source)) return this.folderListing(source);
    return { ...packListing(source), name: source.name, focuses: source.focuses ? packListing(source.focuses) : null };
  }

  private folderListing(folder: PickedFolder): FolderListing {
    let id = this.folders.indexOf(folder);
    if (id < 0) id = this.folders.push(folder) - 1;
    return { id, name: folder.name, files: [...folder.files.keys()] };
  }

  /** Null when the file was moved or deleted after the folder was given. */
  private async fetch(folder: number, path: string): Promise<File | null> {
    const file = this.folders[folder]?.files.get(path);
    return file ? openPickedFile(file).catch(() => null) : null;
  }

  private send(request: WorkerRequest): void {
    this.worker.postMessage(request);
  }

  private ask<T extends WorkerReply["type"]>(request: Unnumbered<WorkerRequest>): Promise<Answer<T>> {
    const id = ++this.lastId;
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve: (reply) => resolve(reply as Answer<T>), reject });
      this.send({ ...request, id });
    });
  }
}
