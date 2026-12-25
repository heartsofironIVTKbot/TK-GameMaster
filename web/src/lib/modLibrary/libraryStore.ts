// Where the mod library lives: a private Backblaze bucket, or without one a
// folder on the developer's PC (web/.mod-library, never committed).
import fs from "node:fs/promises";
import path from "node:path";
import { Bucket, readBucketSettings } from "./bucket.ts";
import { DiskCache } from "./diskCache.ts";
import type { SaveCodes } from "../mapReader/binaryFormat.ts";
import { FINGERPRINT, idOf, packsBehind, PART_NAME, type BlockedPerson, type LibraryVersion } from "./libraryTypes.ts";

export interface LibraryStore {
  versions(): Promise<LibraryVersion[]>;
  /** Add a version, or replace what is known about it. */
  saveVersion(version: LibraryVersion): Promise<void>;
  putFile(fingerprint: string, name: string, bytes: Uint8Array): Promise<void>;
  /** Null when there is no such file. */
  fileSize(fingerprint: string, name: string): Promise<number | null>;
  readFile(fingerprint: string, name: string, start: number, size: number): Promise<Uint8Array>;
  /** Everything stored, also parts that were sent but never listed. */
  parts(): Promise<StoredPart[]>;
  removeFile(fingerprint: string, name: string): Promise<void>;
  /** Off the list only: its files go with removeFile. */
  unlist(id: string): Promise<void>;
  /** What the numbers in the game's normal saves mean. */
  saveCodes(): Promise<SaveCodes | null>;
  /** People whose uploads are not taken any more. */
  blocked(): Promise<BlockedPerson[]>;
  saveBlocked(people: readonly BlockedPerson[]): Promise<void>;
}

export interface StoredPart {
  fingerprint: string;
  name: string;
  size: number;
  putAt: number;
}

const CODES = "save-codes.json";
const BLOCKED = "blocked.json";
/** For free, Backblaze sends 1 GB and answers 2,500 reads a day. Pictures are
 * asked for one by one and are tiny (some 6 KB), so a whole stretch around each
 * is read: this size takes about as much of the one limit as of the other. */
const STRETCH = 256 * 1024;
/** Then everything read is kept on the server's disk, which is free. */
const KEPT_ON_DISK = 400e6;

const isMissing = (error: unknown) => (error as NodeJS.ErrnoException).code === "ENOENT";

export class LocalLibraryStore implements LibraryStore {
  private readonly root: string;
  /** Saves wait for each other, so that none overwrites another. */
  private saving: Promise<void> = Promise.resolve();

  constructor(root: string) {
    this.root = root;
  }

  async versions(): Promise<LibraryVersion[]> {
    try {
      return JSON.parse(await fs.readFile(this.index(), "utf8")) as LibraryVersion[];
    } catch (error) {
      if (isMissing(error)) return [];
      throw error;
    }
  }

  saveVersion(version: LibraryVersion): Promise<void> {
    return this.relist((versions) => [...versions.filter((known) => idOf(known) !== idOf(version)), version]);
  }

  unlist(id: string): Promise<void> {
    return this.relist((versions) => versions.filter((known) => idOf(known) !== id));
  }

  async parts(): Promise<StoredPart[]> {
    const folders = (await fs.readdir(this.root).catch(() => [])).filter((name) => FINGERPRINT.test(name));
    const found = await Promise.all(
      folders.map(async (fingerprint) => {
        const names = (await fs.readdir(path.join(this.root, fingerprint))).filter((name) => PART_NAME.test(name));
        return Promise.all(names.map(async (name) => {
          const { size, mtimeMs } = await fs.stat(this.file(fingerprint, name));
          return { fingerprint, name, size, putAt: mtimeMs };
        }));
      }),
    );
    return found.flat();
  }

  removeFile(fingerprint: string, name: string): Promise<void> {
    return fs.rm(this.file(fingerprint, name), { force: true });
  }

  private relist(change: (versions: LibraryVersion[]) => LibraryVersion[]): Promise<void> {
    const save = this.saving.then(async () => this.write(this.index(), JSON.stringify(change(await this.versions()), null, 1)));
    this.saving = save.catch(() => {});
    return save;
  }

  putFile(fingerprint: string, name: string, bytes: Uint8Array): Promise<void> {
    return this.write(this.file(fingerprint, name), bytes);
  }

  async fileSize(fingerprint: string, name: string): Promise<number | null> {
    try {
      return (await fs.stat(this.file(fingerprint, name))).size;
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
  }

  async readFile(fingerprint: string, name: string, start: number, size: number): Promise<Uint8Array> {
    const file = await fs.open(this.file(fingerprint, name));
    try {
      const bytes = new Uint8Array(size);
      const { bytesRead } = await file.read(bytes, 0, size, start);
      return bytes.subarray(0, bytesRead);
    } finally {
      await file.close();
    }
  }

  async saveCodes(): Promise<SaveCodes | null> {
    try {
      return JSON.parse(await fs.readFile(path.join(this.root, CODES), "utf8")) as SaveCodes;
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
  }

  async blocked(): Promise<BlockedPerson[]> {
    try {
      return JSON.parse(await fs.readFile(path.join(this.root, BLOCKED), "utf8")) as BlockedPerson[];
    } catch (error) {
      if (isMissing(error)) return [];
      throw error;
    }
  }

  saveBlocked(people: readonly BlockedPerson[]): Promise<void> {
    return this.write(path.join(this.root, BLOCKED), JSON.stringify(people));
  }

  private index(): string {
    return path.join(this.root, "versions.json");
  }

  private file(fingerprint: string, name: string): string {
    if (!FINGERPRINT.test(fingerprint) || !PART_NAME.test(name)) throw new Error("Not a library file");
    return path.join(this.root, fingerprint, name);
  }

  /** Written under another name first: a file is there in full or not at all. */
  private async write(target: string, contents: string | Uint8Array): Promise<void> {
    await fs.mkdir(path.dirname(target), { recursive: true });
    const draft = `${target}.${crypto.randomUUID()}.tmp`;
    await fs.writeFile(draft, contents);
    await fs.rename(draft, target);
  }
}

/** In the bucket: mods/<fingerprint>/<file>, and one small list entry per
 * version in versions/, so that two hosts adding mods never collide. */
export class BucketLibraryStore implements LibraryStore {
  private readonly bucket: Bucket;
  /** Entries already read, for as long as the bucket has them unchanged. */
  private known = new Map<string, { etag: string; version: LibraryVersion }>();
  private readonly disk: DiskCache;

  constructor(bucket: Bucket, disk: DiskCache) {
    this.bucket = bucket;
    this.disk = disk;
  }

  async versions(): Promise<LibraryVersion[]> {
    const entries = await this.bucket.list("versions/");
    const read = await Promise.all(
      entries.map(async ({ key, etag }) => {
        const before = this.known.get(key);
        if (before?.etag === etag) return [key, before] as const;
        const bytes = await this.bucket.get(key);
        return bytes && ([key, { etag, version: JSON.parse(new TextDecoder().decode(bytes)) as LibraryVersion }] as const);
      }),
    );
    this.known = new Map(read.filter((entry) => entry !== null));
    return [...this.known.values()].map(({ version }) => version);
  }

  saveVersion(version: LibraryVersion): Promise<void> {
    if (!FINGERPRINT.test(idOf(version))) throw new Error("Not a library version");
    return this.bucket.put(`versions/${idOf(version)}.json`, new TextEncoder().encode(JSON.stringify(version)));
  }

  unlist(id: string): Promise<void> {
    if (!FINGERPRINT.test(id)) throw new Error("Not a library version");
    return this.bucket.remove(`versions/${id}.json`);
  }

  async parts(): Promise<StoredPart[]> {
    return (await this.bucket.list("mods/")).flatMap(({ key, size, putAt }) => {
      const [, fingerprint, name] = key.split("/");
      return FINGERPRINT.test(fingerprint) && PART_NAME.test(name) ? { fingerprint, name, size, putAt } : [];
    });
  }

  async removeFile(fingerprint: string, name: string): Promise<void> {
    await this.bucket.remove(this.file(fingerprint, name));
    await this.disk.forget(this.keptName(fingerprint, name));
  }

  /** The same mod added again after it was removed can be packed differently. */
  async putFile(fingerprint: string, name: string, bytes: Uint8Array): Promise<void> {
    await this.bucket.put(this.file(fingerprint, name), bytes);
    await this.disk.forget(this.keptName(fingerprint, name));
  }

  async fileSize(fingerprint: string, name: string): Promise<number | null> {
    const key = this.file(fingerprint, name);
    // A listed pack never changes, so its list entry is enough.
    for (const { version } of this.known.values()) {
      const listed = packsBehind(version).flatMap((pack) => (pack.fingerprint === fingerprint ? pack.files : [])).find((file) => file.name === name);
      if (listed) return listed.size;
    }
    return this.bucket.size(key);
  }

  async readFile(fingerprint: string, name: string, start: number, size: number): Promise<Uint8Array> {
    const key = this.file(fingerprint, name);
    const piece = async (from: number, length: number) => {
      const bytes = await this.disk.get(`${this.keptName(fingerprint, name)}${from}-${length}`, () => this.bucket.get(key, { start: from, size: length }));
      if (!bytes) throw new Error("This library file is gone");
      return bytes;
    };
    if (size >= STRETCH) return piece(start, size);
    const first = Math.floor(start / STRETCH);
    const last = Math.floor((start + size - 1) / STRETCH);
    const parts = await Promise.all(Array.from({ length: last - first + 1 }, (_, index) => piece((first + index) * STRETCH, STRETCH)));
    return new Uint8Array(Buffer.concat(parts)).subarray(start - first * STRETCH, start - first * STRETCH + size);
  }

  async saveCodes(): Promise<SaveCodes | null> {
    const bytes = await this.bucket.get(CODES);
    return bytes && (JSON.parse(new TextDecoder().decode(bytes)) as SaveCodes);
  }

  async blocked(): Promise<BlockedPerson[]> {
    const bytes = await this.bucket.get(BLOCKED);
    return bytes ? (JSON.parse(new TextDecoder().decode(bytes)) as BlockedPerson[]) : [];
  }

  saveBlocked(people: readonly BlockedPerson[]): Promise<void> {
    return this.bucket.put(BLOCKED, new TextEncoder().encode(JSON.stringify(people)));
  }

  private file(fingerprint: string, name: string): string {
    if (!FINGERPRINT.test(fingerprint) || !PART_NAME.test(name)) throw new Error("Not a library file");
    return `mods/${fingerprint}/${name}`;
  }

  /** How the names of a file's pieces on the disk begin. */
  private keptName(fingerprint: string, name: string): string {
    return `${fingerprint}-${name}-`;
  }
}

let store: LibraryStore | null = null;

/** Null when the library is off: on the live site, until the bucket's
 * settings are there. */
export function getLibraryStore(): LibraryStore | null {
  if (!store) {
    const settings = readBucketSettings(process.env);
    if (!settings && process.env.NODE_ENV === "production") return null;
    const here = (...names: string[]) => path.join(/* turbopackIgnore: true */ process.cwd(), ...names);
    store = settings
      // Next to the site's own temporary files: /tmp may be kept in memory.
      ? new BucketLibraryStore(new Bucket(settings), new DiskCache(here(".next", "cache", "mod-library"), KEPT_ON_DISK))
      : new LocalLibraryStore(here(".mod-library"));
  }
  return store;
}
