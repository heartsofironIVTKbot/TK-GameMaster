// Folders a host drops or picks in the browser, as the reader wants them.
// Nothing is uploaded: files are opened on the host's own PC when needed.
//
// Dropping is the better way in. With a folder button, the browser prepares
// every single file before the page hears anything, which freezes the page
// for seconds on a folder like the game's own (61,000 files).
import { isUsefulFile, isUsefulFolder } from "./gameFiles.ts";

/** Picked files are ready to use; dropped ones are looked up when opened. */
export type PickedFile = File | FileSystemFileEntry;

export interface PickedFolder {
  name: string;
  /** Path inside the folder, with forward slashes → the file on disk. */
  files: Map<string, PickedFile>;
}

/** A mod or the game, before anyone looked through all of it. */
export interface FoundFolder {
  name: string;
  /** What is in its descriptor.mod. Null: it is the game. */
  descriptor: string | null;
  /** Look through it, stepping over everything a map never needs. */
  open(onProgress?: (files: number) => void): Promise<PickedFolder>;
  /** How many bytes all of it is, as Steam counts it. */
  weigh(): Promise<number>;
}

export interface Dropped {
  folders: FoundFolder[];
  saves: File[];
}

export function openPickedFile(file: PickedFile): Promise<File> {
  return "file" in file ? new Promise((resolve, reject) => file.file(resolve, reject)) : Promise.resolve(file);
}

/** Only the game has these, and only a whole copy of it. */
export const isGame = (folder: PickedFolder) =>
  !folder.files.has("descriptor.mod") && folder.files.has("map/provinces.bmp") && folder.files.has("common/defines/00_defines.lua");

/** Sort what a folder button returns into folders. Picking a folder that
 * holds several mods (like Steam's own mod folder) gives one entry per mod. */
export async function sortPickedFiles(picked: Iterable<File>): Promise<FoundFolder[]> {
  const all: { parts: string[]; file: File }[] = [];
  for (const file of picked) all.push({ parts: (file.webkitRelativePath || file.name).split("/"), file });
  const isDescriptor = (parts: string[], depth: number) => parts.length === depth && parts[depth - 1].toLowerCase() === "descriptor.mod";
  const modRoots = new Set(all.filter(({ parts }) => isDescriptor(parts, 3)).map(({ parts }) => parts[1]));
  const severalMods = modRoots.size > 0 && !all.some(({ parts }) => isDescriptor(parts, 2));
  const depth = severalMods ? 2 : 1;
  const folders = new Map<string, { path: string; file: File }[]>();
  for (const { parts, file } of all) {
    if (severalMods && !modRoots.has(parts[1])) continue;
    const name = parts[depth - 1];
    if (!folders.has(name)) folders.set(name, []);
    folders.get(name)!.push({ path: parts.slice(depth).join("/"), file });
  }
  return Promise.all(
    [...folders].map(async ([name, files]): Promise<FoundFolder> => {
      const descriptor = files.find(({ path }) => path.toLowerCase() === "descriptor.mod");
      return {
        name,
        descriptor: descriptor ? await descriptor.file.text() : null,
        open: async () => ({ name, files: new Map(files.filter(({ path }) => isUsefulFile(path)).map(({ path, file }) => [path, file])) }),
        weigh: async () => files.reduce((sum, { file }) => sum + file.size, 0),
      };
    }),
  );
}

const isFolder = (entry: FileSystemEntry): entry is FileSystemDirectoryEntry => entry.isDirectory;
const isFile = (entry: FileSystemEntry): entry is FileSystemFileEntry => entry.isFile;

async function listFolder(folder: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> {
  const reader = folder.createReader();
  const found: FileSystemEntry[] = [];
  for (;;) {
    // The browser hands over a hundred at a time, then an empty list.
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
    if (batch.length === 0) return found;
    found.push(...batch);
  }
}

/** Must be called while the drop event is still being handled. */
export function droppedEntries(items: DataTransferItemList): FileSystemEntry[] {
  return [...items].map((item) => item.webkitGetAsEntry()).filter((entry) => entry !== null);
}

async function openDropped(root: FileSystemDirectoryEntry, onProgress: (files: number) => void): Promise<PickedFolder> {
  const folder: PickedFolder = { name: root.name, files: new Map() };
  const walk = async (inside: FileSystemDirectoryEntry, prefix: string): Promise<void> => {
    const below: Promise<void>[] = [];
    for (const entry of await listFolder(inside)) {
      const path = prefix + entry.name;
      if (isFolder(entry)) {
        if (isUsefulFolder(path)) below.push(walk(entry, `${path}/`));
      } else if (isFile(entry) && isUsefulFile(path)) folder.files.set(path, entry);
    }
    onProgress(folder.files.size);
    await Promise.all(below);
  };
  await walk(root, "");
  return folder;
}

/** Files whose size is asked for at the same time. */
const WEIGHED_AT_ONCE = 24;

async function weighDropped(root: FileSystemDirectoryEntry): Promise<number> {
  const files: FileSystemFileEntry[] = [];
  const walk = async (folder: FileSystemDirectoryEntry): Promise<void> => {
    await Promise.all((await listFolder(folder)).map((entry) => (isFolder(entry) ? walk(entry) : isFile(entry) && files.push(entry))));
  };
  await walk(root);
  let total = 0;
  let next = 0;
  const lane = async () => {
    while (next < files.length) {
      const { size } = await openPickedFile(files[next++]);
      total += size;
    }
  };
  await Promise.all(Array.from({ length: WEIGHED_AT_ONCE }, lane));
  return total;
}

/** What was dropped: saves, mods, the game, or a folder full of mods like
 * Steam's own. Only the top of each folder is looked at. */
export async function readDropped(entries: readonly FileSystemEntry[]): Promise<Dropped> {
  const dropped: Dropped = { folders: [], saves: [] };
  const named = (contents: readonly FileSystemEntry[], name: string) => contents.find((entry) => entry.name.toLowerCase() === name);
  const add = async (root: FileSystemDirectoryEntry, contents: readonly FileSystemEntry[]) => {
    const file = named(contents, "descriptor.mod");
    dropped.folders.push({
      name: root.name,
      descriptor: file && isFile(file) ? await (await openPickedFile(file)).text() : null,
      open: (onProgress = () => {}) => openDropped(root, onProgress),
      weigh: () => weighDropped(root),
    });
  };

  for (const entry of entries) {
    if (isFile(entry)) {
      if (entry.name.toLowerCase().endsWith(".hoi4")) dropped.saves.push(await openPickedFile(entry));
      continue;
    }
    if (!isFolder(entry)) continue;
    const contents = await listFolder(entry);
    if (named(contents, "descriptor.mod") || named(contents, "common")) {
      await add(entry, contents);
      continue;
    }
    // Perhaps a folder of mods, like Steam's own.
    for (const child of contents) {
      if (!isFolder(child)) continue;
      const inside = await listFolder(child);
      if (named(inside, "descriptor.mod")) await add(child, inside);
    }
  }
  return dropped;
}
