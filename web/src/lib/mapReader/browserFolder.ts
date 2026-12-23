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

export interface Dropped {
  folders: PickedFolder[];
  saves: File[];
}

export function openPickedFile(file: PickedFile): Promise<File> {
  return "file" in file ? new Promise((resolve, reject) => file.file(resolve, reject)) : Promise.resolve(file);
}

export const isMod = (folder: PickedFolder) => folder.files.has("descriptor.mod");
export const isGame = (folder: PickedFolder) =>
  !isMod(folder) && folder.files.has("map/provinces.bmp") && folder.files.has("common/defines/00_defines.lua");

/** Sort what a folder button returns into folders. Picking a folder that
 * holds several mods (like Steam's own mod folder) gives one entry per mod. */
export function sortPickedFiles(picked: Iterable<File>): PickedFolder[] {
  const all: { parts: string[]; file: File }[] = [];
  for (const file of picked) all.push({ parts: (file.webkitRelativePath || file.name).split("/"), file });
  const isDescriptor = (parts: string[], depth: number) => parts.length === depth && parts[depth - 1].toLowerCase() === "descriptor.mod";
  const modRoots = new Set(all.filter(({ parts }) => isDescriptor(parts, 3)).map(({ parts }) => parts[1]));
  const severalMods = modRoots.size > 0 && !all.some(({ parts }) => isDescriptor(parts, 2));
  const depth = severalMods ? 2 : 1;
  const folders = new Map<string, PickedFolder>();
  for (const { parts, file } of all) {
    if (severalMods && !modRoots.has(parts[1])) continue;
    const path = parts.slice(depth).join("/");
    if (!isUsefulFile(path)) continue;
    const name = parts[depth - 1];
    let folder = folders.get(name);
    if (!folder) folders.set(name, (folder = { name, files: new Map() }));
    folder.files.set(path, file);
  }
  return [...folders.values()];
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

/** Look through dropped folders, stepping over everything a map never needs.
 * `onProgress` hears how many useful files were found so far. */
export async function readDropped(
  entries: readonly FileSystemEntry[],
  onProgress: (files: number) => void = () => {},
): Promise<Dropped> {
  const dropped: Dropped = { folders: [], saves: [] };
  let count = 0;
  const walk = async (folder: PickedFolder, contents: readonly FileSystemEntry[], prefix: string): Promise<void> => {
    const below: Promise<void>[] = [];
    for (const entry of contents) {
      const path = prefix + entry.name;
      if (isFolder(entry)) {
        if (isUsefulFolder(path)) below.push(listFolder(entry).then((inside) => walk(folder, inside, `${path}/`)));
      } else if (isFile(entry) && isUsefulFile(path)) {
        folder.files.set(path, entry);
        count++;
      }
    }
    onProgress(count);
    await Promise.all(below);
  };
  const add = async (root: FileSystemDirectoryEntry, contents: readonly FileSystemEntry[]) => {
    const folder: PickedFolder = { name: root.name, files: new Map() };
    dropped.folders.push(folder);
    await walk(folder, contents, "");
  };
  const has = (contents: readonly FileSystemEntry[], name: string) => contents.some((entry) => entry.name.toLowerCase() === name);

  for (const entry of entries) {
    if (isFile(entry)) {
      if (entry.name.toLowerCase().endsWith(".hoi4")) dropped.saves.push(await openPickedFile(entry));
      continue;
    }
    if (!isFolder(entry)) continue;
    const contents = await listFolder(entry);
    if (has(contents, "descriptor.mod") || has(contents, "common")) {
      await add(entry, contents);
      continue;
    }
    // Perhaps a folder of mods, like Steam's own.
    for (const child of contents) {
      if (!isFolder(child)) continue;
      const inside = await listFolder(child);
      if (has(inside, "descriptor.mod")) await add(child, inside);
    }
  }
  return dropped;
}
