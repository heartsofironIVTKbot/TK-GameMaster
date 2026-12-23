// A trimmed copy of the game or a mod, as the mod library keeps it: every
// text file a map could need, plus small copies of the pictures it could
// show. The reader takes a pack exactly like the mod's own folder.
//
// A pack is a list of files of at most 8 MB. "texts-N" joined together are
// one gzip: a header, then the text files. "pictures-N" hold whole pictures
// back to back, so one picture can be fetched without the rest.
import { loadSprites } from "../mapReader/definitions.ts";
import { cleanPath, GameFiles, readModInfo, type SourceFolder } from "../mapReader/gameFiles.ts";
import { PART_SIZE } from "./libraryTypes.ts";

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
  /** The same for everyone who has this exact version of the mod. */
  fingerprint: string;
}

interface PackHeader extends PackInfo {
  /** Path, hash and size, in the order they follow the header. */
  texts: [string, string, number][];
  /** Path, hash of the original, part number, place in that part, size
   * (0 when the mod's own file is damaged). */
  pictures: [string, string, number, number, number][];
  /** Pictures left out: the reader must still see that they exist. */
  otherPictures: string[];
}

/** What a pack will hold. Making one is quick; converting the pictures is
 * not, so this is how to find out that the library already has it. */
export interface PackPlan extends PackInfo {
  texts: { path: string; hash: string; bytes: Uint8Array }[];
  /** `frames`: an animated one, with that many pictures side by side. */
  pictures: { path: string; hash: string; frames?: number }[];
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

const isPicture = (path: string) => PICTURE.test(path) && path !== "map/provinces.bmp";

/** Focus trees are half of a mod's text and never on the map. */
function isWantedText(path: string): boolean {
  if (path.startsWith("common/national_focus/")) return false;
  return !path.startsWith("localisation/") || path.includes("l_english");
}

async function hashOf(bytes: Uint8Array): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>));
  return [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function fingerprintOf(files: readonly { path: string; hash: string }[]): Promise<string> {
  const lines = files.map(({ path, hash }) => `${cleanPath(path)}\t${hash}`).sort();
  return hashOf(new TextEncoder().encode([`format ${PACK_FORMAT}`, ...lines].join("\n")));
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

export async function planPack(folder: SourceFolder, progress: Progress = () => {}): Promise<PackPlan> {
  const files = await GameFiles.open(folder, []);
  const info = await readModInfo(folder);
  const isGame = !folder.files.some((path) => path.toLowerCase() === "descriptor.mod");
  const all = files.paths();
  const textPaths = all.filter((path) => !isPicture(path) && isWantedText(path));

  const texts = await inParallel(
    textPaths,
    async (path) => {
      const bytes = (await files.read(path))!;
      return { path: files.originOf(path)!, hash: await hashOf(bytes), bytes };
    },
    (done) => progress("Reading the text files", done, textPaths.length),
  );

  const wanted = new Set(all.filter((path) => isPicture(path) && PICTURE_FOLDERS.some((pattern) => pattern.test(path))));
  // Some nations only have a flag in a smaller size.
  for (const path of all) {
    const small = /^gfx\/flags\/(?:medium|small)\/([^/]+)$/.exec(path);
    if (small && !files.has(`gfx/flags/${small[1]}`)) wanted.add(path);
  }
  const { textures: sprites, frames } = await loadSprites(files);
  const framesOf = new Map<string | null, number>();
  for (const [texture, count] of frames) framesOf.set(files.findImage(texture), count);
  const want = (path: string | undefined) => {
    const found = path ? files.findImage(path) : null;
    if (found) wanted.add(found);
  };
  for (const [name, texture] of sprites) if (PICTURE_SPRITE.test(name)) want(texture);
  const decoder = new TextDecoder();
  for (const [index, path] of textPaths.entries()) {
    if (!NAMES_PICTURES.test(path)) continue;
    for (const [, name] of decoder.decode(texts[index].bytes).matchAll(PICTURE_FIELD)) {
      if (name.includes("/") || name.includes("\\")) want(name);
      else for (const sprite of [name, `GFX_${name}`]) want(sprites.get(sprite));
    }
  }

  const picturePaths = [...wanted].sort();
  const pictures = await inParallel(
    picturePaths,
    async (path) => ({
      path: files.originOf(path)!, hash: (await hashOf((await files.read(path))!)).slice(0, 16), ...(framesOf.has(path) && { frames: framesOf.get(path) }),
    }),
    (done) => progress("Looking at the pictures", done, picturePaths.length),
  );
  return {
    format: PACK_FORMAT,
    name: isGame ? "Hearts of Iron IV" : info.name,
    workshopId: info.workshopId,
    isGame,
    fingerprint: await fingerprintOf([...texts, ...pictures]),
    texts,
    pictures,
    otherPictures: all.filter((path) => isPicture(path) && !wanted.has(path)).map((path) => files.originOf(path)!),
  };
}

/** `convert` makes a small copy of a picture, or null when it is damaged. Of
 * an animated one it keeps the first frame. */
export async function makePack(
  folder: SourceFolder,
  plan: PackPlan,
  convert: (bytes: Uint8Array, frames: number) => Promise<Uint8Array | null>,
  progress: Progress = () => {},
): Promise<Map<string, Blob>> {
  const parts = new Map<string, Blob>();
  const places: PackHeader["pictures"] = [];
  let part = 0;
  let held: Uint8Array[] = [];
  let size = 0;
  const close = () => {
    if (held.length > 0) parts.set(`pictures-${part++}`, new Blob(held as Uint8Array<ArrayBuffer>[]));
    held = [];
    size = 0;
  };
  // In slices, so that a mod's pictures are never all in memory at once.
  for (let start = 0; start < plan.pictures.length; start += 500) {
    const slice = plan.pictures.slice(start, start + 500);
    const converted = await inParallel(
      slice,
      async ({ path, frames = 1 }) => convert(await folder.read(path), frames),
      (done) => progress("Converting the pictures", start + done, plan.pictures.length),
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

  progress("Zipping", plan.pictures.length, plan.pictures.length);
  const header: PackHeader = {
    format: plan.format,
    name: plan.name,
    workshopId: plan.workshopId,
    isGame: plan.isGame,
    fingerprint: plan.fingerprint,
    texts: plan.texts.map(({ path, hash, bytes }) => [path, hash, bytes.length]),
    pictures: places,
    otherPictures: plan.otherPictures,
  };
  const head = new TextEncoder().encode(JSON.stringify(header));
  const length = new Uint8Array(4);
  new DataView(length.buffer).setUint32(0, head.length, true);
  const plain = new Blob([length, head, ...plan.texts.map(({ bytes }) => bytes)] as Uint8Array<ArrayBuffer>[]);
  const zipped = await new Response(plain.stream().pipeThrough(new CompressionStream("gzip"))).blob();
  for (let start = 0, index = 0; start < zipped.size; start += PART_SIZE, index++) {
    parts.set(`texts-${index}`, zipped.slice(start, start + PART_SIZE));
  }
  return parts;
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
 * order; `readPart` fetches a piece of one of its picture parts. */
export async function openPack(
  fingerprint: string,
  texts: readonly Blob[],
  readPart: (part: string, start: number, size: number) => Promise<Uint8Array>,
): Promise<SourceFolder & { info: PackInfo }> {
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
    const real = await fingerprintOf([...hashes, ...header.pictures.map(([path, hash]) => ({ path, hash }))]);
    if (at !== all.length || real !== fingerprint) throw new DamagedPackError("contents");
    const places = new Map(header.pictures.map(([path, , part, start, size]) => [path, { part, start, size }]));
    const { format, name, workshopId, isGame } = header;
    return {
      name,
      info: { format, name, workshopId, isGame, fingerprint },
      files: [...contents.keys(), ...places.keys(), ...header.otherPictures],
      read: async (path) => {
        const text = contents.get(path);
        if (text) return text;
        const place = places.get(path);
        return place?.size ? readPart(`pictures-${place.part}`, place.start, place.size) : new Uint8Array(0);
      },
    };
  } catch (error) {
    throw new DamagedPackError("This copy in the library is damaged. Add the mod's folder again.", { cause: error });
  }
}
