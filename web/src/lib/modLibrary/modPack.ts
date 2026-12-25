// A trimmed copy of the game or a mod, as the mod library keeps it: every
// text file a map could need, plus small copies of the pictures it could
// show. The reader takes a pack exactly like the mod's own folder.
//
// A pack is a list of files of at most 8 MB. "texts-N" joined together are
// one gzip: a header, then the text files. "pictures-N" hold whole pictures
// back to back, so one picture can be fetched without the rest.
//
// Focus trees have a pack of their own next to the mod's, in "trees-N" and
// "icons-N": copies made before there were trees stay exactly as they are,
// and a map loads without them.
//
// An update is a pack of its own with every text (they zip well), but only
// the pictures that are new: for the rest it says in which older pack they are.
import { loadSprites } from "../mapReader/definitions.ts";
import { cleanPath, GameFiles, readModInfo, type SourceFolder } from "../mapReader/gameFiles.ts";
import { OWN_ICONS } from "../mapReader/lineIcons.ts";
import { MAX_USES, PART_SIZE } from "./libraryTypes.ts";

/** Raised whenever packs made earlier would no longer be good enough. */
export const PACK_FORMAT = 1;
/** Nothing real comes close; stops a tiny file that unzips to gigabytes. */
const MAX_UNZIPPED = 600 * 1024 * 1024;

export interface PackInfo {
  format: number;
  name: string;
  /** Steam Workshop number, when the mod has one. */
  workshopId: string | null;
  isGame: boolean;
  /** Set on a pack that only holds the mod's focus trees. */
  kind?: "focuses";
  /** Of focus trees: with every event in full, and the small icons inside
   * texts. Without them nobody can tell what a path leads to. */
  whole?: true;
  /** The same for everyone who has this exact version of the mod. */
  fingerprint: string;
}

interface PackHeader extends PackInfo {
  /** Path, hash and size, in the order they follow the header. */
  texts: [string, string, number][];
  /** Path, hash of the original, part number, place in that part, size
   * (0 when the mod's own file is damaged), and for one that is in an older
   * pack, which of `uses`. */
  pictures: ([string, string, number, number, number] | [string, string, number, number, number, number])[];
  /** Fingerprints of the older packs. */
  uses?: string[];
  /** Pictures left out: the reader must still see that they exist. */
  otherPictures: string[];
}

/** Where a picture of a pack is. */
interface PicturePlace {
  hash: string;
  /** The pack it is in, which can be an older one. */
  fingerprint: string;
  part: number;
  start: number;
  /** 0: it exists in the mod, but can't be shown. */
  size: number;
}

export type OpenedPack = SourceFolder & { info: PackInfo; pictures: ReadonlyMap<string, PicturePlace> };

/** What a pack will hold. Making one is quick; converting the pictures is
 * not, so this is how to find out that the library already has it. */
export interface PackPlan extends PackInfo {
  texts: { path: string; hash: string; bytes: Uint8Array }[];
  /** `frames`: an animated one, with that many pictures side by side.
   * `strip`: all of them are wanted. */
  pictures: { path: string; hash: string; frames?: number; strip?: true }[];
  otherPictures: string[];
}

export type Progress = (step: string, done: number, total: number) => void;

const PICTURE = /\.(dds|tga|png|jpe?g|webp|bmp)$/;
/** Everything here can appear on a map, whatever the save says. */
const PICTURE_FOLDERS = [/^gfx\/flags\/[^/]+$/, /^(portraits|gfx\/leaders|gfx\/interface\/ideas)\//];
const PICTURE_SPRITE = /^gfx_(idea|portrait)_/i;
/** Where mods name the pictures of spirits and leaders. */
const NAMES_PICTURES = /^common\/(ideas|dynamic_modifiers|characters|scripted_effects)\//;
const PICTURE_FIELD = /\b(?:picture|icon|large)\s*=\s*"?([^\s"{}]+)/g;
/** `icon = GFX_x`, or `icon = { trigger = {…} value = GFX_x }`. */
const ICON_FIELD = /\b(?:icon|alternate_icon|alternate_icon_set|value|overlay|available|unavailable|completed)\s*=\s*"?([^\s"{}]+)/g;

/** Focus icons. Every one a mod has, not only those of its own trees: other
 * mods on top of it use them too. */
const ICON_FOLDER = /^gfx\/interface\/(goals|focusview\/titlebar)\//;
const ICON_SPRITE = /^gfx_(goal|focus)/i;
/** Where the small icons inside texts are. Mods swap the game's own here
 * without naming them again. */
const TEXT_ICON_FOLDER = /^gfx\/(texticons\/|interface\/(buildings\/.*(strip|small|landmark)|resources_strip\.))/;
/** One of them in a text: "£stability_texticon". */
const NAMED_IN_TEXT = /£(?:GFX_)?(\w+)/g;
/** Those the reader puts in front of lines by itself, next to OWN_ICONS. */
const TEXT_SPRITE = /_texticon$|^(unit|ship|nato_unit)_\w+_icon_small$|^trait_/;

/** What the parts of each kind of pack are called. */
const partNames = (kind: PackInfo["kind"]) => (kind === "focuses" ? { text: "trees", picture: "icons" } : { text: "texts", picture: "pictures" });

const isPicture = (path: string) => PICTURE.test(path) && path !== "map/provinces.bmp";

/** Focus trees and events are half of a mod's text and never on the map. */
function isWantedText(path: string): boolean {
  if (path.startsWith("common/national_focus/") || path.startsWith("events/")) return false;
  return !path.startsWith("localisation/") || path.includes("l_english");
}

async function hashOf(bytes: Uint8Array): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>));
  return [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function fingerprintOf(files: readonly { path: string; hash: string }[], kind?: PackInfo["kind"]): Promise<string> {
  const lines = files.map(({ path, hash }) => `${cleanPath(path)}\t${hash}`).sort();
  return hashOf(new TextEncoder().encode([`format ${PACK_FORMAT}`, ...(kind ? [kind] : []), ...lines].join("\n")));
}

/** Do `work` for every item, several at a time, keeping their order. */
async function inParallel<T, R>(items: readonly T[], work: (item: T) => Promise<R>, progress: (done: number) => void): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  let done = 0;
  const lane = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await work(items[index]);
      if (++done % 50 === 0) progress(done);
    }
  };
  await Promise.all(Array.from({ length: 12 }, lane));
  return results;
}

type PictureFinder = (path: string | undefined, strip?: boolean) => void;

/** `isKept`: which text files. `pictures` names the pictures. */
async function plan(
  folder: SourceFolder,
  kind: PackInfo["kind"],
  isKept: (path: string) => boolean,
  pictures: (files: GameFiles, sprites: ReadonlyMap<string, string>, texts: readonly { path: string; bytes: Uint8Array }[], want: PictureFinder) => void,
  progress: Progress,
): Promise<PackPlan> {
  const files = await GameFiles.open(folder, []);
  const info = await readModInfo(folder);
  const isGame = !folder.files.some((path) => path.toLowerCase() === "descriptor.mod");
  const all = files.paths();
  const textPaths = all.filter((path) => !isPicture(path) && isKept(path));

  const texts = await inParallel(
    textPaths,
    async (path) => {
      const bytes = (await files.read(path))!;
      return { path: files.originOf(path)!, hash: await hashOf(bytes), bytes };
    },
    (done) => progress("Reading the text files", done, textPaths.length),
  );

  const { textures: sprites, frames } = await loadSprites(files);
  const framesOf = new Map<string | null, number>();
  for (const [texture, count] of frames) framesOf.set(files.findImage(texture), count);
  const wanted = new Set<string>();
  const strips = new Set<string>();
  pictures(files, sprites, texts.map(({ bytes }, index) => ({ path: textPaths[index], bytes })), (path, strip) => {
    const found = path ? files.findImage(path) : null;
    if (found) (strip ? strips : wanted).add(found);
  });
  // One that is also shown by itself is no strip of small icons.
  for (const path of wanted) strips.delete(path);

  const picturePaths = [...wanted, ...strips].sort();
  const found = await inParallel(
    picturePaths,
    async (path) => ({
      path: files.originOf(path)!, hash: (await hashOf((await files.read(path))!)).slice(0, 16),
      ...(strips.has(path) ? { strip: true as const } : framesOf.has(path) && { frames: framesOf.get(path) }),
    }),
    (done) => progress("Looking at the pictures", done, picturePaths.length),
  );
  return {
    format: PACK_FORMAT,
    // Mods with the same trees (or none) share a pack: it names neither.
    name: kind ? "" : isGame ? "Hearts of Iron IV" : info.name,
    workshopId: kind ? null : info.workshopId,
    isGame,
    ...(kind && { kind, whole: true as const }),
    fingerprint: await fingerprintOf([...texts, ...found], kind),
    texts,
    pictures: found,
    // The mod's own pack lists those already.
    otherPictures: kind ? [] : all.filter((path) => isPicture(path) && !wanted.has(path)).map((path) => files.originOf(path)!),
  };
}

export function planPack(folder: SourceFolder, progress: Progress = () => {}): Promise<PackPlan> {
  return plan(folder, undefined, isWantedText, (files, sprites, texts, want) => {
    for (const path of files.paths()) {
      if (!isPicture(path)) continue;
      if (PICTURE_FOLDERS.some((pattern) => pattern.test(path))) want(path);
      // Some nations only have a flag in a smaller size.
      const small = /^gfx\/flags\/(?:medium|small)\/([^/]+)$/.exec(path);
      if (small && !files.has(`gfx/flags/${small[1]}`)) want(path);
    }
    for (const [name, texture] of sprites) if (PICTURE_SPRITE.test(name)) want(texture);
    const decoder = new TextDecoder();
    for (const { path, bytes } of texts) {
      if (!NAMES_PICTURES.test(path)) continue;
      for (const [, name] of decoder.decode(bytes).matchAll(PICTURE_FIELD)) {
        if (name.includes("/") || name.includes("\\")) want(name);
        else for (const sprite of [name, `GFX_${name}`]) want(sprites.get(sprite));
      }
    }
  }, progress);
}

/** What focus trees need on top of planPack: the trees, the events they set
 * going, and the icons. */
export async function planFocusPack(folder: SourceFolder, progress: Progress = () => {}): Promise<PackPlan> {
  const isTree = (path: string) => path.startsWith("common/national_focus/");
  const isEvent = (path: string) => path.startsWith("events/");
  const files = await GameFiles.open(folder, []);
  const inTexts = new Set([...OWN_ICONS].map((name) => name.toLowerCase()));
  for (const bytes of await files.readAll(files.paths().filter((path) => path.startsWith("localisation/") && isWantedText(path)))) {
    for (const [, name] of new TextDecoder().decode(bytes).matchAll(NAMED_IN_TEXT)) inTexts.add(name.toLowerCase());
  }
  return plan(
    folder, "focuses", (path) => isTree(path) || isEvent(path),
    (files, sprites, texts, want) => {
      for (const path of files.paths()) {
        if (!isPicture(path)) continue;
        if (ICON_FOLDER.test(path)) want(path);
        if (TEXT_ICON_FOLDER.test(path)) want(path, true);
      }
      for (const [name, texture] of sprites) {
        if (ICON_SPRITE.test(name)) want(texture);
        const plain = name.toLowerCase().replace(/^gfx_/, "");
        if (inTexts.has(plain) || TEXT_SPRITE.test(plain)) want(texture, true);
      }
      const decoder = new TextDecoder();
      for (const { path, bytes } of texts) {
        if (!isTree(path)) continue;
        for (const [, name] of decoder.decode(bytes).matchAll(ICON_FIELD)) for (const sprite of [name, `GFX_${name}`]) want(sprites.get(sprite));
      }
    },
    progress,
  );
}

/** A mod's pack together with its focus trees, as one folder. */
export function withFocuses(mod: SourceFolder, focuses: SourceFolder): SourceFolder {
  const added = new Set(focuses.files);
  return {
    name: mod.name,
    files: [...mod.files.filter((path) => !added.has(path)), ...focuses.files],
    read: (path) => (added.has(path) ? focuses : mod).read(path),
    placeOf: (path) => (added.has(path) ? (focuses.placeOf?.(path) ?? null) : null),
  };
}

export interface MadePack {
  /** Its files. */
  parts: Map<string, Blob>;
  /** The older packs whose pictures it shows, by fingerprint. */
  uses: string[];
}

/** `convert` makes a small copy of a picture, or null when it is damaged. Of
 * an animated one it keeps the first frame, of a `strip` everything. `older`:
 * the copy before this one. Pictures it has already are not made again. */
export async function makePack(
  folder: SourceFolder,
  plan: PackPlan,
  convert: (bytes: Uint8Array, frames: number, strip: boolean) => Promise<Uint8Array | null>,
  progress: Progress = () => {},
  older: Pick<OpenedPack, "pictures"> | null = null,
): Promise<MadePack> {
  const known = (path: string, hash: string) => {
    const place = older?.pictures.get(path);
    return place?.hash === hash ? place : null;
  };
  const uses = [...new Set(plan.pictures.flatMap(({ path, hash }) => (known(path, hash)?.size ? known(path, hash)!.fingerprint : [])))];
  // After many updates it starts afresh, with everything in one pack.
  if (uses.length > MAX_USES) return makePack(folder, plan, convert, progress);
  const parts = new Map<string, Blob>();
  const names = partNames(plan.kind);
  const places: PackHeader["pictures"] = [];
  let part = 0;
  let held: Uint8Array[] = [];
  let size = 0;
  const close = () => {
    if (held.length > 0) parts.set(`${names.picture}-${part++}`, new Blob(held as Uint8Array<ArrayBuffer>[]));
    held = [];
    size = 0;
  };
  // In slices, so that a mod's pictures are never all in memory at once.
  const fresh = plan.pictures.filter(({ path, hash }) => !known(path, hash));
  for (let start = 0; start < fresh.length; start += 500) {
    const slice = fresh.slice(start, start + 500);
    const converted = await inParallel(
      slice,
      async ({ path, frames = 1, strip = false }) => convert(await folder.read(path), frames, strip),
      (done) => progress("Converting the pictures", start + done, fresh.length),
    );
    for (const [index, bytes] of converted.entries()) {
      const { path, hash } = slice[index];
      if (!bytes || bytes.length > PART_SIZE) {
        // Size 0: it exists in the mod, but can't be shown.
        places.push([path, hash, 0, 0, 0]);
        continue;
      }
      if (size + bytes.length > PART_SIZE) close();
      places.push([path, hash, part, size, bytes.length]);
      held.push(bytes);
      size += bytes.length;
    }
  }
  close();
  for (const { path, hash } of plan.pictures) {
    const place = known(path, hash);
    if (!place) continue;
    if (place.size) places.push([path, hash, place.part, place.start, place.size, uses.indexOf(place.fingerprint)]);
    else places.push([path, hash, 0, 0, 0]);
  }

  progress("Zipping", fresh.length, fresh.length);
  const header: PackHeader = {
    format: plan.format,
    name: plan.name,
    workshopId: plan.workshopId,
    isGame: plan.isGame,
    ...(plan.kind && { kind: plan.kind }),
    ...(plan.whole && { whole: true }),
    fingerprint: plan.fingerprint,
    texts: plan.texts.map(({ path, hash, bytes }) => [path, hash, bytes.length]),
    pictures: places,
    otherPictures: plan.otherPictures,
    ...(uses.length > 0 && { uses }),
  };
  const head = new TextEncoder().encode(JSON.stringify(header));
  const length = new Uint8Array(4);
  new DataView(length.buffer).setUint32(0, head.length, true);
  const plain = new Blob([length, head, ...plan.texts.map(({ bytes }) => bytes)] as Uint8Array<ArrayBuffer>[]);
  const zipped = await new Response(plain.stream().pipeThrough(new CompressionStream("gzip"))).blob();
  for (let start = 0, index = 0; start < zipped.size; start += PART_SIZE, index++) {
    parts.set(`${names.text}-${index}`, zipped.slice(start, start + PART_SIZE));
  }
  return { parts, uses };
}

export class DamagedPackError extends Error {}

async function unzip(zipped: Blob): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = zipped.stream().pipeThrough(new DecompressionStream("gzip")).getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_UNZIPPED) {
      await reader.cancel();
      throw new DamagedPackError("too big");
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    all.set(chunk, at);
    at += chunk.length;
  }
  return all;
}

/** Open a pack as if it were the mod's folder. `texts` are its text parts in
 * order; `readPart` fetches a piece of a picture part, of this pack or of the
 * older one named last. `print`: what must be in it, when that isn't the name
 * it is stored under. */
export async function openPack(
  fingerprint: string,
  texts: readonly Blob[],
  readPart: (part: string, start: number, size: number, fingerprint: string) => Promise<Uint8Array>,
  print = fingerprint,
): Promise<OpenedPack> {
  try {
    const all = await unzip(new Blob([...texts]));
    const headLength = new DataView(all.buffer).getUint32(0, true);
    const header = JSON.parse(new TextDecoder().decode(all.subarray(4, 4 + headLength))) as PackHeader;
    if (header.format !== PACK_FORMAT) throw new DamagedPackError("format");
    const contents = new Map<string, Uint8Array>();
    let at = 4 + headLength;
    for (const [path, , size] of header.texts) {
      contents.set(path, all.subarray(at, at + size));
      at += size;
    }
    // The contents are hashed again: a pack can only be what it claims to be.
    const hashes = await Promise.all(
      header.texts.map(async ([path]) => ({ path, hash: await hashOf(contents.get(path)!) })),
    );
    const real = await fingerprintOf([...hashes, ...header.pictures.map(([path, hash]) => ({ path, hash }))], header.kind);
    if (at !== all.length || real !== print) throw new DamagedPackError("contents");
    const packOf = (use: number | undefined) => {
      const pack = use === undefined ? fingerprint : header.uses?.[use];
      if (!pack) throw new DamagedPackError("uses");
      return pack;
    };
    const places = new Map(header.pictures.map(([path, hash, part, start, size, use]): [string, PicturePlace] => [path, { hash, fingerprint: packOf(use), part, start, size }]));
    const { format, name, workshopId, isGame, kind, whole } = header;
    return {
      name,
      info: { format, name, workshopId, isGame, ...(kind && { kind }), ...(whole && { whole }), fingerprint },
      pictures: places,
      files: [...contents.keys(), ...places.keys(), ...header.otherPictures],
      read: async (path) => {
        const text = contents.get(path);
        if (text) return text;
        const place = places.get(path);
        return place?.size ? readPart(`${partNames(kind).picture}-${place.part}`, place.start, place.size, place.fingerprint) : new Uint8Array(0);
      },
      placeOf: (path) => {
        const place = places.get(path);
        return kind === "focuses" && place?.size ? { fingerprint: place.fingerprint, place: `${partNames(kind).picture}-${place.part}:${place.start}:${place.size}` } : null;
      },
    };
  } catch (error) {
    throw new DamagedPackError("A copy in the mod library is damaged. Please tell the GameMaster team.", { cause: error });
  }
}
