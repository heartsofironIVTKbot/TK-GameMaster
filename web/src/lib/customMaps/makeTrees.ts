// The focus trees of a host's own map, made in their browser and sent with it.
// Icons stay where they are: the mod library has them already, and a map's
// own would take ten times the room of everything else about it.
import { arrangeIcons, finishTree, iconsOf, textIconsIn, type CutIcon } from "../focusTrees/finishTree.ts";
import type { MapSource } from "../mapReader/customMap.ts";
import { loadSprites } from "../mapReader/definitions.ts";
import { eachNation, platesOf, type FocusSource } from "../mapReader/focusTexts.ts";
import { cleanPath } from "../mapReader/gameFiles.ts";
import type { SaveData } from "../mapReader/saveData.ts";
import { pictureOf } from "../mapReader/sprites.ts";

/** What of this only a browser can do. */
export interface PictureTools {
  /** A small copy, or null when the picture is damaged. */
  convert: (bytes: Uint8Array) => Promise<Blob | null>;
  /** One icon of a strip of `count`, the first being 1. */
  cut: (bytes: Uint8Array, count: number, frame: number, id: string) => Promise<CutIcon | null>;
  /** The icons cut before, together in one picture. */
  sheet: (size: [number, number], spots: { icon: CutIcon; left: number; top: number }[]) => Promise<Blob>;
}

export interface MapTrees {
  /** Nations with a tree. */
  tags: string[];
  /** Fingerprints of the library copies that have the icons. Pictures say
   * which one by its place in here. */
  packs: string[];
  /** Pictures the library doesn't have. They are stored with the map. */
  pictures: Map<string, Blob>;
  /** `places`: where those pictures ended up. Gives the files to send: gzipped
   * lines, one nation each. */
  finish(places: ReadonlyMap<string, string>): Promise<Blob[]>;
}

/** What one line of such a file is. */
export interface TreeLine {
  tag: string;
  tree: unknown;
  gains?: unknown;
}

/** Until it is known where a picture ends up it goes by this and its path. */
const OWN = "own:";
const OWN_NAME = /"own:([^"\\]+)"/g;
const SHEET = "icons in texts";
/** Before zipping. The server opens a whole file at a time. */
const FILE_SIZE = 8e6;
const AT_ONCE = 24;

const gzip = (text: string) => new Response(new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"))).blob();

export async function makeTrees(
  source: MapSource, focuses: FocusSource, save: SaveData | null, date: string, tools: PictureTools, progress: (done: number, total: number) => void = () => {},
): Promise<MapTrees> {
  const { files, defs } = source;
  const packs: string[] = [];
  const own = new Set<string>();
  const named = (texture: string | null | undefined) => {
    if (!texture) return null;
    const known = files.placeOf(texture);
    if (!known) {
      own.add(texture);
      return OWN + texture;
    }
    let index = packs.indexOf(known.fingerprint);
    if (index < 0) index = packs.push(known.fingerprint) - 1;
    return `${index}.${known.place}`;
  };

  // As files, not text: a big mod's trees are some 200 MB.
  const nations: { tag: string; tree: Blob; gains: Blob | null; icons: string[]; gainsIcons: string[] }[] = [];
  const icons = new Set<string>();
  const { total, trees } = await eachNation(source, focuses, save, date);
  let done = 0;
  for (const [tag, whole] of trees) {
    if (whole) {
      const { gains, ...nation } = whole;
      // The server puts in where the gains are.
      const tree = finishTree(nation, undefined, { defs, named, plates: platesOf([nation], focuses, defs) });
      const [text, more] = [JSON.stringify(tree), gains ? JSON.stringify(gains) : null];
      const entry = { tag, tree: new Blob([text]), gains: more === null ? null : new Blob([more]), icons: textIconsIn(text), gainsIcons: textIconsIn(more ?? "") };
      for (const id of [...entry.icons, ...entry.gainsIcons]) icons.add(id);
      nations.push(entry);
    }
    progress(++done, total);
    // Lets the progress out, and everything else that waits.
    if (done % 5 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
  }

  const pictures = new Map<string, Blob>();
  await inParallel([...own], async (texture) => {
    const bytes = await files.read(texture);
    const picture = bytes?.length ? await tools.convert(bytes).catch(() => null) : null;
    if (picture) pictures.set(texture, picture);
  });

  const cut: CutIcon[] = [];
  const { frames } = await loadSprites(files);
  await inParallel([...icons], async (id) => {
    const [name, frame = "1"] = id.split("|");
    const texture = pictureOf([`GFX_${name}`], defs);
    // Copies from before the library kept these only know that they exist.
    if (!texture || !files.placeOf(texture)) return;
    const count = frames.get(cleanPath(texture)) ?? 1;
    if (Number(frame) > count) return;
    const icon = await tools.cut((await files.read(texture))!, count, Number(frame), id).catch(() => null);
    if (icon) cut.push(icon);
  });
  const { size, places: spotOf, spots } = arrangeIcons(cut);
  if (spots.length > 0) pictures.set(SHEET, await tools.sheet(size, spots));

  return {
    tags: nations.map(({ tag }) => tag),
    packs,
    pictures,
    async finish(places) {
      const settle = (text: string) => text.replace(OWN_NAME, (_, path: string) => (places.has(path) ? `"${places.get(path)}"` : "null"));
      const sheet = places.get(SHEET) ?? "";
      const withIcons = (text: string, ids: string[]) => `${settle(text).slice(0, -1)},"textIcons":${JSON.stringify(iconsOf(sheet ? ids : [], sheet, size, spotOf))}}`;
      const out: Blob[] = [];
      let lines: string[] = [];
      let held = 0;
      const close = async () => {
        if (lines.length > 0) out.push(await gzip(lines.join("\n")));
        [lines, held] = [[], 0];
      };
      for (const { tag, tree, gains, icons: ids, gainsIcons } of nations) {
        const line = `{"tag":"${tag}","tree":${withIcons(await tree.text(), ids)}${gains ? `,"gains":${withIcons(await gains.text(), gainsIcons)}` : ""}}`;
        if (held > 0 && held + line.length > FILE_SIZE) await close();
        lines.push(line);
        held += line.length;
      }
      await close();
      return out;
    },
  };
}

async function inParallel<T>(items: readonly T[], work: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      while (next < items.length) await work(items[next++]);
    }),
  );
}
