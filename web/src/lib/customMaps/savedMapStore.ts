// Where finished maps live: next to the mod library, in the same bucket, or
// without one in a folder on the developer's PC (web/.mod-library/maps).
//   map-list/<id>.json    what it is, one small file per map
//   maps/<id>/<file>      drawing, nations, pictures and focus trees; never changed
// A changed copy of a map has its own drawing and nations, and shows the
// pictures and focus trees of the first one (partsOf).
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { gunzip, gzip } from "node:zlib";
import { Bucket, readBucketSettings, type BucketEntry } from "../modLibrary/bucket.ts";
import { ByteCache } from "../modLibrary/byteCache.ts";
import { DiskCache } from "../modLibrary/diskCache.ts";
import { MAP_ID, type GameMap } from "./gameMap.ts";
import { findPicture, findTree, PICTURES_NAME, shownPicture, type MapContents, type Piece, type SavedMap, type SavedScenario } from "./savedMap.ts";
import { TREES_NAME } from "./savedTrees.ts";

const unpack = promisify(gunzip);
const pack = promisify(gzip);

/** The few things needed from a bucket. */
export type Shelf = Pick<Bucket, "put" | "get" | "list" | "remove">;

export class LocalShelf implements Shelf {
  private readonly root: string;

  constructor(root: string) {
    this.root = root;
  }

  async put(key: string, bytes: Uint8Array): Promise<void> {
    const target = path.join(this.root, key);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, bytes);
  }

  async get(key: string): Promise<Uint8Array | null> {
    return fs.readFile(path.join(this.root, key)).catch(() => null);
  }

  async list(prefix: string): Promise<BucketEntry[]> {
    const names = await fs.readdir(path.join(this.root, prefix), { recursive: true }).catch(() => []);
    const entries = await Promise.all(names.map(async (name) => ({ name, about: await fs.stat(path.join(this.root, prefix, name)) })));
    return entries.filter(({ about }) => about.isFile()).map(({ name, about }) => ({
      key: prefix + name.replaceAll("\\", "/"), size: about.size, etag: `${about.mtimeMs}-${about.size}`, putAt: about.mtimeMs,
    }));
  }

  async remove(key: string): Promise<void> {
    await fs.rm(path.join(this.root, key), { force: true });
  }
}

export type MapFile = "map" | "nations";

export interface StoredFile {
  id: string;
  name: string;
  size: number;
  putAt: number;
}

/** Maps are only added here, so the list is seldom asked for again. */
const LIST_FOR = 10 * 60 * 1000;
/** For a map this server hasn't heard of, a little sooner. */
const ASK_AGAIN = 30 * 1000;
/** After it couldn't be had. */
const TRY_AGAIN = 60 * 1000;
/** Players open a game's map together: it is read from storage once. */
const IN_MEMORY = 48e6;
/** And then kept on the server's disk, which is free. */
const ON_DISK = 300e6;

interface Known {
  etag: string;
  saved: SavedMap;
}

export class SavedMapStore {
  private readonly shelf: Shelf;
  private readonly disk: DiskCache | null;
  private readonly files = new ByteCache(IN_MEMORY);
  private readonly flagLists = new Map<string, Record<string, string>>();
  private known = new Map<string, Known>();
  /** What was saved or removed here while the list was being read. */
  private readonly meanwhile = new Map<string, Known | null>();
  private listing: Promise<void> | null = null;
  private listedAt = -Infinity;
  /** The list was read at least once. */
  private isRead = false;

  constructor(shelf: Shelf, disk: DiskCache | null = null) {
    this.shelf = shelf;
    this.disk = disk;
  }

  /** Also those taken off the list. Players never wait for a newer list, and
   * don't notice when the storage is slow or used up for today: what this
   * server knows is right until another one saves a map. */
  async all(now = Date.now()): Promise<SavedMap[]> {
    if (now - this.listedAt > LIST_FOR) {
      const listing = this.relist(now);
      if (this.isRead) listing.catch(() => {}); // Said in the log, and tried again.
      else await listing;
    }
    return this.maps();
  }

  /** The same as the storage has it now, for deciding what can go. */
  async allNow(now = Date.now()): Promise<SavedMap[]> {
    await this.relist(now);
    return this.maps();
  }

  private maps(): SavedMap[] {
    return [...this.known.values()].map(({ saved }) => saved);
  }

  async find(id: string, now = Date.now()): Promise<SavedMap | null> {
    if (!MAP_ID.test(id)) return null;
    const found = (await this.all(now)).find((saved) => saved.id === id);
    if (found || now - this.listedAt < ASK_AGAIN) return found ?? null;
    await this.relist(now);
    return this.known.get(this.listKey(id))?.saved ?? null;
  }

  /** `map`: its drawing; an edition of a built-in map has none. */
  async save(saved: SavedMap, files: { map?: MapContents["map"]; nations: object }): Promise<void> {
    await Promise.all(Object.entries(files).map(async ([name, contents]) => this.shelf.put(this.fileKey(saved.id, name), await pack(JSON.stringify(contents)))));
    await this.relabel(saved);
  }

  /** Change what is known about a map; its files stay as they are. */
  async relabel(saved: SavedMap): Promise<void> {
    await this.shelf.put(this.listKey(saved.id), new TextEncoder().encode(JSON.stringify(saved)));
    const entry = { etag: "", saved };
    this.known.set(this.listKey(saved.id), entry);
    this.meanwhile.set(this.listKey(saved.id), entry);
  }

  /** Pictures or focus trees, before the map itself. */
  putPart(id: string, name: string, bytes: Uint8Array): Promise<void> {
    if (!PICTURES_NAME.test(name) && !TREES_NAME.test(name)) throw new Error("Not a part of a map");
    return this.shelf.put(this.fileKey(id, name), bytes);
  }

  /** Compressed with gzip. */
  file(id: string, name: MapFile): Promise<Uint8Array | null> {
    return this.read(id, name);
  }

  picture(saved: SavedMap, place: string): Promise<Uint8Array | null> {
    return this.piece(saved, findPicture(saved, place));
  }

  /** A nation's focus tree, compressed with gzip. */
  tree(saved: SavedMap, place: string): Promise<Uint8Array | null> {
    return this.piece(saved, findTree(saved, place));
  }

  /** Library copies that maps show icons of. */
  async iconsInUse(): Promise<Set<string>> {
    return new Set((await this.all()).flatMap(({ icons = [] }) => icons.map((pack) => pack.fingerprint)));
  }

  private async piece(saved: SavedMap, found: Piece | null): Promise<Uint8Array | null> {
    const bytes = found && (await this.read(saved.partsOf ?? saved.id, found.name));
    return bytes ? bytes.subarray(found.start, found.start + found.size) : null;
  }

  /** The nations' flags by tag, for pages that don't draw the map. */
  async flags(id: string): Promise<Record<string, string>> {
    const before = this.flagLists.get(id);
    if (before) return before;
    const scenario = (await this.find(id)) && (await this.scenario(id));
    if (!scenario) return {};
    const flags = Object.fromEntries(Object.entries(scenario.nations).map(([tag, nation]) => [tag, shownPicture(nation.flagUrl)]));
    this.flagLists.set(id, flags);
    return flags;
  }

  /** Its nations, opened. */
  async scenario(id: string): Promise<SavedScenario | null> {
    const text = await this.text(id, "nations");
    return text === null ? null : (JSON.parse(text) as SavedScenario);
  }

  async text(id: string, name: MapFile): Promise<string | null> {
    const bytes = await this.file(id, name);
    return bytes && (await unpack(bytes)).toString("utf8");
  }

  async stored(): Promise<StoredFile[]> {
    return (await this.shelf.list("maps/")).flatMap(({ key, size, putAt }) => {
      const [, id, name] = key.split("/");
      return MAP_ID.test(id) ? [{ id, name, size, putAt }] : [];
    });
  }

  /** For good, with everything in it. */
  async remove(id: string): Promise<void> {
    await this.shelf.remove(this.listKey(id));
    this.known.delete(this.listKey(id));
    this.meanwhile.set(this.listKey(id), null);
    this.flagLists.delete(id);
    for (const file of await this.shelf.list(this.fileKey(id, ""))) await this.shelf.remove(file.key);
    await this.disk?.forget(`${id}-`);
  }

  private read(id: string, name: string): Promise<Uint8Array | null> {
    const key = this.fileKey(id, name);
    const load = () => this.shelf.get(key);
    return this.files.get(key, () => (this.disk ? this.disk.get(`${id}-${name}`, load) : load()));
  }

  private relist(now: number): Promise<void> {
    this.listing ??= this.readList()
      .then(
        () => {
          this.listedAt = now;
          this.isRead = true;
        },
        (error: unknown) => {
          if (this.isRead) this.listedAt = now - LIST_FOR + TRY_AGAIN;
          console.error("[custom-maps] the list could not be read:", error);
          throw error;
        },
      )
      .finally(() => {
        this.listing = null;
      });
    return this.listing;
  }

  private async readList(): Promise<void> {
    this.meanwhile.clear();
    const entries = await this.shelf.list("map-list/");
    const read = await Promise.all(
      entries.map(async ({ key, etag }) => {
        const before = this.known.get(key);
        if (before?.etag === etag) return [key, before] as const;
        const bytes = await this.shelf.get(key);
        return bytes && ([key, { etag, saved: JSON.parse(new TextDecoder().decode(bytes)) as SavedMap }] as const);
      }),
    );
    const known = new Map(read.filter((entry) => entry !== null));
    for (const [key, entry] of this.meanwhile) {
      if (entry) known.set(key, entry);
      else known.delete(key);
    }
    this.known = known;
  }

  private listKey(id: string): string {
    return `map-list/${this.checked(id)}.json`;
  }

  private fileKey(id: string, name: string): string {
    return `maps/${this.checked(id)}/${name}`;
  }

  private checked(id: string): string {
    if (!MAP_ID.test(id)) throw new Error("Not a saved map");
    return id;
  }
}

let store: SavedMapStore | null = null;

/** Null while the library is off (see getLibraryStore). */
export function getSavedMaps(): SavedMapStore | null {
  if (!store) {
    const settings = readBucketSettings(process.env);
    if (!settings && process.env.NODE_ENV === "production") return null;
    const here = (...names: string[]) => path.join(/* turbopackIgnore: true */ process.cwd(), ...names);
    store = settings ? new SavedMapStore(new Bucket(settings), new DiskCache(here(".next", "cache", "saved-maps"), ON_DISK)) : new SavedMapStore(new LocalShelf(here(".mod-library")));
  }
  return store;
}

/** The flags of a game's custom map, by tag. Null: it was played on its mode's
 * own map. A page still works without them, so a failure is only logged. */
export async function flagsOfGame(map: Pick<GameMap, "id"> | null | undefined): Promise<Record<string, string> | null> {
  if (!map) return null;
  try {
    return (await getSavedMaps()?.flags(map.id)) ?? {};
  } catch (error) {
    console.error("[custom maps] flags failed:", error);
    return {};
  }
}
