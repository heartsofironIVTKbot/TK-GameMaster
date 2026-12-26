// Stacks the base game, its DLC folders and any number of mods into one view,
// the way the game does: a later mod's file replaces an earlier one with the
// same path, and `replace_path` empties a folder before the mod's files go in.
import { asText, Block, type Want } from "./block.ts";
import { parseText } from "./textFormat.ts";

/** One folder on someone's PC, zip or server: just names and bytes. */
export interface SourceFolder {
  name: string;
  /** Every file inside, relative to the folder, with forward slashes. */
  files: readonly string[];
  read(path: string): Promise<Uint8Array>;
  /** Where the site keeps a focus icon. Only copies from the mod library know. */
  placeOf?(path: string): LibraryPlace | null;
}

/** A picture in the mod library. */
export interface LibraryPlace {
  fingerprint: string;
  /** "icons-1:1024:2048": which part, from where, how many bytes. */
  place: string;
}

export interface ModInfo {
  name: string;
  /** Steam Workshop number, when the mod has one. */
  workshopId: string | null;
  replacePaths: string[];
  dependencies: string[];
}

interface Entry {
  folder: SourceFolder;
  path: string;
  /** 0 for the base game and its DLC, then 1, 2, … per mod in load order. */
  layer: number;
}

/** An English text file that a later mod's file took the place of. */
export interface ReplacedText {
  /** As its own mod spells it. */
  path: string;
  /** The layers it is from and was replaced by. */
  from: number;
  by: number;
  read: () => Promise<Uint8Array>;
}

const IMAGE_ENDINGS = [".dds", ".tga", ".png", ".jpg", ".jpeg", ".bmp", ".webp"];

const USEFUL = [
  /^descriptor\.mod$/,
  /^(common|history)\/.+\.txt$/,
  /^events\/[^/]+\.txt$/,
  /^common\/defines\/[^/]+\.lua$/,
  /^localisation\/.+\.yml$/,
  /^interface\/.+\.gfx$/,
  /^(gfx|portraits)\/.+\.(dds|tga|png|jpe?g|bmp|webp)$/,
  /^map\/(definition\.csv|continent\.txt|provinces\.bmp)$/,
];
const DLC_FOLDER = /^(integrated_)?dlc\/[^/]+\//;
/** The DLCs a copy of the game has, such as "dlc043_gotterdammerung". The game
 * keeps some of them in two places, and moves them from one to the other. */
export const dlcsOf = (files: Iterable<string>): Set<string> => new Set([...files].map((path) => DLC_FOLDER.exec(path.toLowerCase())?.[0].split("/")[1] ?? "").filter(Boolean));
/** Big folders with nothing a map needs. */
const NEVER_USEFUL = /(^|\/)(music|sound|soundtrack|movies|models|entities|particles|fx|loadingscreens|train_gfx_database|\.git|\.vscode)(\/|$)/;

const TOP_FOLDERS = new Set(["common", "events", "history", "localisation", "interface", "gfx", "portraits", "map", "dlc", "integrated_dlc"]);

/** Whether anything below this folder could be useful. A quick no saves
 * walking through thousands of sounds and models. */
export function isUsefulFolder(path: string): boolean {
  const plain = path.toLowerCase();
  return TOP_FOLDERS.has(plain.split("/", 1)[0]) && !NEVER_USEFUL.test(plain);
}

/** Whether the reader could ever want this file. Everything else in a mod
 * folder is skipped, which keeps listing (and later storing) it cheap. */
export function isUsefulFile(path: string): boolean {
  const plain = path.toLowerCase();
  if (NEVER_USEFUL.test(plain)) return false;
  const inDlc = plain.replace(DLC_FOLDER, "");
  // A few DLCs repeat their own name one folder deeper.
  const deeper = inDlc === plain ? inDlc : inDlc.replace(/^dlc[^/]*\//, "");
  return USEFUL.some((pattern) => pattern.test(plain) || pattern.test(inDlc) || pattern.test(deeper));
}

const AT = "@".charCodeAt(0);
const CONSTANT = /^([<>=!]*)(@.+)$/;

/** Parse a game file and fill in its `@name = 5` constants. */
export function parseGameFile(bytes: Uint8Array, want: Want = true): Block {
  const root = parseText(bytes, want);
  if (!bytes.includes(AT)) return root;
  const constants = new Map<string, string>();
  for (const [key, value] of root.entries()) {
    if (key?.startsWith("@")) constants.set(key, asText(value) ?? "");
  }
  fillConstants(root, constants);
  return root;
}

/** In file order: one set further down, inside a block, counts from there on. */
function fillConstants(block: Block, constants: Map<string, string>): void {
  for (let i = 0; i < block.values.length; i++) {
    const [key, value] = [block.keys[i], block.values[i]];
    if (key?.startsWith("@")) constants.set(key, asText(value) ?? "");
    else if (value instanceof Block) fillConstants(value, constants);
    else if (typeof value === "string") {
      // `= @five` and `> @five`
      const [, sign, name] = CONSTANT.exec(value) ?? [];
      const known = name && constants.get(name);
      if (known) block.values[i] = sign + known;
    }
  }
}

export function cleanPath(path: string): string {
  return path.replace(/\\/g, "/").replace(/\/{2,}/g, "/").replace(/^\/|\/$/g, "").toLowerCase();
}

/** Steam keeps each mod in a folder named after its Workshop number. */
const STEAM_FOLDER = /^\d{8,12}$/;

export async function readModInfo(folder: SourceFolder): Promise<ModInfo> {
  const file = folder.files.find((path) => path.toLowerCase() === "descriptor.mod");
  return readDescriptor(folder.name, file ? await folder.read(file) : null);
}

/** What a mod says about itself. Null: it has no descriptor.mod. */
export function readDescriptor(folderName: string, contents: Uint8Array | null): ModInfo {
  const info: ModInfo = { name: folderName, workshopId: null, replacePaths: [], dependencies: [] };
  if (!contents) return info;
  const descriptor = parseText(contents);
  info.name = descriptor.text("name")?.trim() || folderName;
  // Some mods (Equestria at War) don't say their own number.
  info.workshopId = descriptor.text("remote_file_id") || (STEAM_FOLDER.test(folderName) ? folderName : null);
  info.replacePaths = descriptor.all("replace_path").map((path) => cleanPath(asText(path) ?? "")).filter(Boolean);
  info.dependencies = (descriptor.block("dependencies")?.items() ?? []).map((name) => (asText(name) ?? "").trim());
  return info;
}

/** Load order: as given, except that a mod always comes after the mods it
 * says it depends on. */
export function sortMods<T extends { info: ModInfo }>(mods: readonly T[]): T[] {
  const byName = new Map(mods.map((mod) => [mod.info.name.toLowerCase(), mod]));
  const sorted: T[] = [];
  const visiting = new Set<T>();
  const visit = (mod: T) => {
    if (sorted.includes(mod) || visiting.has(mod)) return;
    visiting.add(mod);
    for (const name of mod.info.dependencies) {
      const needed = byName.get(name.toLowerCase());
      if (needed) visit(needed);
    }
    sorted.push(mod);
  };
  mods.forEach(visit);
  return sorted;
}

export class GameFiles {
  readonly mods: ModInfo[];
  /** Names can get lost this way: the game never looks into these. */
  readonly replacedTexts: ReplacedText[] = [];
  private readonly entries = new Map<string, Entry>();
  /** Folder → the lowercase paths directly inside it. */
  private readonly folders = new Map<string, string[]>();

  private constructor(mods: ModInfo[]) {
    this.mods = mods;
  }

  static async open(base: SourceFolder, mods: readonly SourceFolder[]): Promise<GameFiles> {
    const known = await Promise.all(mods.map(async (folder) => ({ folder, info: await readModInfo(folder) })));
    const sorted = sortMods(known);
    const files = new GameFiles(sorted.map((mod) => mod.info));

    const plain: Entry[] = [];
    const extras: { root: string; order: number; path: string; entry: Entry }[] = [];
    for (const path of base.files) {
      const parts = path.split("/");
      const kind = parts[0].toLowerCase();
      if ((kind === "dlc" || kind === "integrated_dlc") && parts.length > 2) {
        // Some DLCs keep their files one folder deeper, under their own name.
        const skip = parts.length > 3 && parts[2].toLowerCase() === parts[1].toLowerCase() ? 3 : 2;
        extras.push({
          root: parts[1].toLowerCase(),
          order: kind === "integrated_dlc" ? 0 : 1,
          path: parts.slice(skip).join("/"),
          entry: { folder: base, path, layer: 0 },
        });
      } else {
        plain.push({ folder: base, path, layer: 0 });
      }
    }
    for (const entry of plain) files.entries.set(cleanPath(entry.path), entry);
    extras.sort((a, b) => a.order - b.order || (a.root < b.root ? -1 : a.root > b.root ? 1 : 0));
    for (const extra of extras) files.entries.set(cleanPath(extra.path), extra.entry);

    for (const [index, { folder, info }] of sorted.entries()) {
      const replaced = new Set(info.replacePaths);
      const replace = (path: string) => {
        const old = files.entries.get(path);
        if (old && /^localisation\/.*l_english.*\.yml$/.test(path)) {
          files.replacedTexts.push({ path: old.path, from: old.layer, by: index + 1, read: () => old.folder.read(old.path) });
        }
      };
      if (replaced.size > 0) {
        for (const path of files.entries.keys()) {
          if (!replaced.has(path.slice(0, Math.max(0, path.lastIndexOf("/"))))) continue;
          replace(path);
          files.entries.delete(path);
        }
      }
      for (const path of folder.files) {
        replace(cleanPath(path));
        files.entries.set(cleanPath(path), { folder, path, layer: index + 1 });
      }
    }

    for (const path of files.entries.keys()) {
      const parent = path.slice(0, Math.max(0, path.lastIndexOf("/")));
      const siblings = files.folders.get(parent);
      if (siblings) siblings.push(path);
      else files.folders.set(parent, [path]);
    }
    for (const siblings of files.folders.values()) siblings.sort();
    return files;
  }

  /** Every file in the stack, by its in-game path. */
  paths(): string[] {
    return [...this.entries.keys()].sort();
  }

  /** Where a file comes from, as its own folder spells it. */
  originOf(path: string): string | null {
    return this.entries.get(cleanPath(path))?.path ?? null;
  }

  has(path: string): boolean {
    return this.entries.has(cleanPath(path));
  }

  /** Files directly inside `folder` (or anywhere below it), in load order. */
  list(folder: string, ending: string, deep = false): string[] {
    const root = cleanPath(folder);
    if (!deep) return (this.folders.get(root) ?? []).filter((path) => path.endsWith(ending));
    const found: string[] = [];
    for (const [parent, paths] of this.folders) {
      if (parent !== root && !parent.startsWith(root + "/")) continue;
      for (const path of paths) if (path.endsWith(ending)) found.push(path);
    }
    return found.sort();
  }

  /** Base game first, then each mod in turn, so that "the last one wins"
   * means "the latest mod wins". */
  inLoadOrder(paths: readonly string[]): string[] {
    return [...paths].sort((a, b) => this.layerOf(a) - this.layerOf(b) || (a < b ? -1 : a > b ? 1 : 0));
  }

  /** Every .txt file directly inside `folder`, parsed, in load order. */
  async parseFolder(folder: string, want: Want = true): Promise<Block[]> {
    const contents = await this.readAll(this.inLoadOrder(this.list(folder, ".txt")));
    return contents.map((bytes) => parseGameFile(bytes, want));
  }

  async parseFile(path: string, want: Want = true): Promise<Block | null> {
    const bytes = await this.read(path);
    return bytes ? parseGameFile(bytes, want) : null;
  }

  async read(path: string): Promise<Uint8Array | null> {
    const entry = this.entries.get(cleanPath(path));
    return entry ? entry.folder.read(entry.path) : null;
  }

  /** Where a file is in the mod library, when it is from there and a focus icon. */
  placeOf(path: string): LibraryPlace | null {
    const entry = this.entries.get(cleanPath(path));
    return entry?.folder.placeOf?.(entry.path) ?? null;
  }

  /** Read many files at once, keeping their order. */
  async readAll(paths: readonly string[]): Promise<Uint8Array[]> {
    const contents = await Promise.all(paths.map((path) => this.read(path)));
    return contents.map((bytes) => bytes ?? new Uint8Array(0));
  }

  /** A picture by its in-game path. Mods often name the wrong file type, and
   * the game finds the picture anyway. */
  findImage(path: string): string | null {
    const wanted = cleanPath(path);
    if (wanted === "") return null;
    if (this.entries.has(wanted)) return wanted;
    const slash = wanted.lastIndexOf("/");
    const dot = wanted.lastIndexOf(".");
    const stem = dot > slash ? wanted.slice(0, dot) : wanted;
    for (const candidate of [stem, wanted]) {
      for (const ending of IMAGE_ENDINGS) if (this.entries.has(candidate + ending)) return candidate + ending;
    }
    return null;
  }

  /** A picture known only by its file name, anywhere below `folder`. Mods
   * keep copies in several countries' folders: `first` is looked in first. */
  findImageByName(folder: string, name: string, first: string): string | null {
    const root = cleanPath(folder);
    const wanted = cleanPath(name);
    // Sorted, because browsers and disks list folders in different orders.
    const parents = [...this.folders.keys()].filter((parent) => parent === root || parent.startsWith(root + "/")).sort();
    for (const parent of [cleanPath(`${root}/${first}`), ...parents]) {
      const found = this.findImage(`${parent}/${wanted}`);
      if (found) return found;
    }
    return null;
  }

  /** 0 for the base game and its DLC, then 1, 2, … per mod in load order. */
  layerOf(path: string): number {
    return this.entries.get(cleanPath(path))?.layer ?? 0;
  }

  /** What a layer is called. */
  modOf(layer: number): string {
    return this.mods[layer - 1]?.name ?? "the game itself";
  }
}
