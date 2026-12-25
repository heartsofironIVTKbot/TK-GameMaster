// What build-nation-panels.mjs and build-focus-trees.mjs share: the maps that
// come with the site, read from the game and mods installed on this PC.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { openMapSource } from "../src/lib/mapReader/customMap.ts";
import { GameFiles } from "../src/lib/mapReader/gameFiles.ts";
import { readPicture } from "../src/lib/mapReader/pictures.ts";
import { NV_TAG_ALIASES, TFR_TAG_ALIASES } from "../src/data/tagAliases.ts";
import { MAP_MODS } from "../src/lib/mapVersions.ts";
import { diskFolder } from "../tests/support/diskFolder.mjs";

export const STEAM = process.env.STEAM_APPS ?? "C:/Program Files (x86)/Steam/steamapps";
export const web = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

/** Each map's mods in load order, whose outlines (public/maps/<land>.geojson)
 * it is drawn with, and whether its nation panels are made here too. `draws`:
 * the outlines as well, as another world has its own. */
export const MAPS = {
  vanilla_1936: { mods: MAP_MODS.vanilla_1936, land: "vanilla" },
  road_to_56: { mods: MAP_MODS.road_to_56, land: "road_to_56", panels: true },
  road_to_56_tk: { mods: MAP_MODS.road_to_56_tk, land: "road_to_56", panels: true },
  kaiserreich: { mods: MAP_MODS.kaiserreich, land: "kaiserreich" },
  modern_md: { mods: MAP_MODS.modern_md, land: "modern" },
  modern_nv: { mods: MAP_MODS.modern_nv, land: "modern", aliases: NV_TAG_ALIASES },
  modern_tfr: { mods: MAP_MODS.modern_tfr, land: "modern", aliases: TFR_TAG_ALIASES },
  // Its other start, a day later, has fewer nations.
  tfb: { mods: MAP_MODS.tfb, land: "tfb", start: "1936.1.1" },
  oak: { mods: MAP_MODS.oak, land: "oak" },
  // Its "I hate Asia" start is the same day at 20:00.
  horst: { mods: MAP_MODS.horst, land: "horst", start: "1936.1.1.16" },
  bffu: { mods: MAP_MODS.bffu, land: "bffu" },
  old_world_blues: { mods: MAP_MODS.old_world_blues, land: "old_world_blues", panels: true, draws: true },
  equestria: { mods: MAP_MODS.equestria, land: "equestria", panels: true, draws: true },
  lord_of_the_rings: { mods: MAP_MODS.lord_of_the_rings, land: "lord_of_the_rings", panels: true, draws: true },
};

/** The maps named on the command line, or all of `possible`. */
export function chosenMaps(possible = Object.keys(MAPS)) {
  const chosen = process.argv.slice(2);
  for (const map of chosen) if (!possible.includes(map)) throw new Error(`No such map: ${map}. One of ${possible.join(", ")}.`);
  return chosen.length ? chosen : possible;
}

export const openMap = async (map) =>
  openMapSource(await GameFiles.open(diskFolder(`${STEAM}/common/Hearts of Iron IV`), MAPS[map].mods.map((id) => diskFolder(`${STEAM}/workshop/content/394360/${id}`))));

/** Tag → name of the nations drawn on a map. Players reserve by these names.
 * The tags are the mod's own, which the outlines may know by others. */
export function nationsOnMap(map) {
  const { features } = JSON.parse(fs.readFileSync(path.join(web, `public/maps/${MAPS[map].land}.geojson`), "utf8"));
  const { aliases = {} } = MAPS[map];
  return new Map(features.map(({ properties }) => [aliases[properties.tag] ?? properties.tag, properties.name]));
}

export const hashOf = (bytes) => createHash("sha256").update(bytes).digest("hex").slice(0, 12);

/** Writes a file unless it is there already: the name says what is in it. One
 * cut short by a run that was stopped is written again. */
export function keep(file, bytes) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (!fs.existsSync(file) || fs.statSync(file).size !== Buffer.byteLength(bytes)) fs.writeFileSync(file, bytes);
}

/** A game picture as WebP; null when it can't be read. */
export async function toWebp(bytes, { frames, width: wanted, ...options }) {
  const picture = bytes && readPicture(bytes, frames);
  if (!picture) return null;
  const { width, height, data } = picture.kind === "pixels" ? picture.pixels : {};
  const image = data ? sharp(Buffer.from(data.buffer), { raw: { width, height, channels: 4 } }) : sharp(Buffer.from(bytes));
  return image.resize(wanted ? { width: wanted } : undefined).webp({ effort: 6, smartSubsample: true, ...options }).toBuffer();
}

/** Saves a game picture in `folder` under its own hash and says which that is. */
export async function savePicture(files, texture, folder, options = {}) {
  const webp = await toWebp(await files.read(texture), { quality: 78, alphaQuality: 72, ...options });
  if (!webp) return null;
  const name = hashOf(webp);
  keep(path.join(folder, `${name}.webp`), webp);
  return name;
}

/** Runs `job` on every item, a few at a time. */
export async function each(items, job, atOnce = 6) {
  const queue = [...items];
  await Promise.all(Array.from({ length: atOnce }, async () => { while (queue.length) await job(queue.shift()); }));
}
