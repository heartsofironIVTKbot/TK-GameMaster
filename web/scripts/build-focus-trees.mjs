// Makes the focus tree files of the built-in maps, from the game and mods
// installed on this PC. Run from web\:
//
//   node scripts/build-focus-trees.mjs            every map below
//   node scripts/build-focus-trees.mjs road_to_56 only that one
//
// Writes public/maps/focus/<map>/<TAG>-<hash>.json (one nation's tree each),
// public/maps/focus/icons/<hash>.webp (shared by all maps; the small icons
// inside a map's texts are together in one of them) and
// src/data/focusTrees/<map>.json (which nation has which file). Every name
// has a hash of the content in it, so browsers may keep the files for good
// and a new version is a new name. Files nothing points to any more go. The
// window's own pictures go to src/components/focus/look.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { openMapSource, startOf } from "../src/lib/mapReader/customMap.ts";
import { openFocusSource, readMapFocuses } from "../src/lib/mapReader/focusTexts.ts";
import { cleanPath, GameFiles } from "../src/lib/mapReader/gameFiles.ts";
import { readPicture } from "../src/lib/mapReader/pictures.ts";
import { loadSprites } from "../src/lib/mapReader/definitions.ts";
import { pictureOf, TEXT_ICON } from "../src/lib/mapReader/sprites.ts";
import { diskFolder } from "../tests/support/diskFolder.mjs";

const STEAM = process.env.STEAM_APPS ?? "C:/Program Files (x86)/Steam/steamapps";
/** The mods of each map, in load order. */
const MAPS = {
  road_to_56: ["820260968", "2790635823", "3342783457"],
};

/** The game's own window, for the site's: src/components/focus/look/<name>.webp */
const LOOK = {
  frame: "tiles/tiled_bg",
  corners: "tiles/tiled_focus_bg",
  bar: "tiles/tiled_plain_bg2",
  panel: "tiles/tiled_window_thin_border2",
  close: "closebutton",
  filter: "focusview/filter/icon_bg",
  search: "focusview/filter/find_editbox",
  clear: "focusview/filter/clear_text_button",
  closer: "focusview/filter/zoom_in",
  further: "focusview/filter/zoom_out",
  rivals: "focusview/focus_link_exclusive",
  glow: "search_current_focus",
  democratic: "ideologies/democratic_group",
  communism: "ideologies/communism_group",
  fascism: "ideologies/fascism_group",
  nonAligned: "ideologies/neutrality_group",
  undecided: "ideologies/unknown",
};
/** Big and faint, or a film strip of which one picture will do. */
const LOOK_OPTIONS = { corners: { width: 499, quality: 45, alphaQuality: 30 }, glow: { frames: 3, quality: 70, alphaQuality: 60 } };

const web = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const out = path.join(web, "public/maps/focus");
const indexes = path.join(web, "src/data/focusTrees");
const hashOf = (bytes) => createHash("sha256").update(bytes).digest("hex").slice(0, 12);

/** Writes a file unless it is there already: the name says what is in it. One
 * cut short by a run that was stopped is written again. */
function keep(file, bytes) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (!fs.existsSync(file) || fs.statSync(file).size !== Buffer.byteLength(bytes)) fs.writeFileSync(file, bytes);
}

/** A game picture as WebP; null when it can't be read. */
async function toWebp(bytes, { frames, width: smaller, ...options }) {
  const picture = bytes && readPicture(bytes, frames);
  if (!picture) return null;
  const { width, height, data } = picture.kind === "pixels" ? picture.pixels : {};
  const image = data ? sharp(Buffer.from(data.buffer), { raw: { width, height, channels: 4 } }) : sharp(Buffer.from(bytes));
  return image.resize(smaller ? { width: smaller } : undefined).webp({ effort: 6, smartSubsample: true, ...options }).toBuffer();
}

/** Saves a picture under its own hash and says which that is. */
async function savePicture(files, texture) {
  const webp = await toWebp(await files.read(texture), { quality: 78, alphaQuality: 72 });
  if (!webp) return null;
  const name = hashOf(webp);
  keep(path.join(out, "icons", `${name}.webp`), webp);
  return name;
}

/** Icons in a line of text are at most this high, so that lines stay lines. */
const LINE_ICON = 20;
const SHEET_WIDTH = 480;

/** The icons "£{name}" in a map's texts, side by side in one picture. */
async function saveSheet(files, defs, texts) {
  const { frames } = await loadSprites(files);
  const wanted = new Set([...texts.matchAll(TEXT_ICON)].map(([, name, frame]) => (frame ? `${name}|${frame}` : name)));
  const icons = [];
  await each([...wanted].sort(), async (id) => {
    const [name, frame = "1"] = id.split("|");
    const texture = pictureOf([`GFX_${name}`], defs);
    const picture = readPicture(await files.read(texture));
    if (picture?.kind !== "pixels") return;
    const { width: strip, height, data } = picture.pixels;
    const count = frames.get(cleanPath(texture)) ?? 1;
    if (Number(frame) > count) return;
    const width = Math.floor(strip / count);
    const shown = Math.min(height, LINE_ICON);
    // At most twice the dots it is shown with: enough for sharp screens.
    const kept = Math.min(height, LINE_ICON * 2);
    const { data: png, info } = await sharp(Buffer.from(data.buffer), { raw: { width: strip, height, channels: 4 } })
      .extract({ left: (Number(frame) - 1) * width, top: 0, width, height }).resize({ height: kept }).png().toBuffer({ resolveWithObject: true });
    icons.push({ id, png, width: info.width, height: info.height, shown });
  });
  icons.sort((a, b) => b.height - a.height || (a.id < b.id ? -1 : 1));
  const places = {};
  let [x, y, row] = [0, 0, 0];
  const pieces = icons.map(({ id, png, width, height, shown }) => {
    if (x + width > SHEET_WIDTH) [x, y, row] = [0, y + row + 1, 0];
    places[id] = [x, y, width, height, shown];
    const piece = { input: png, left: x, top: y };
    // A dot apart, so that none shows a bit of the next.
    x += width + 1;
    row = Math.max(row, height);
    return piece;
  });
  const size = [SHEET_WIDTH, y + row];
  const webp = await sharp({ create: { width: size[0], height: size[1], channels: 4, background: "#0000" } })
    .composite(pieces).webp({ effort: 6, smartSubsample: true, quality: 70, alphaQuality: 75 }).toBuffer();
  const sheet = hashOf(webp);
  keep(path.join(out, "icons", `${sheet}.webp`), webp);
  console.log(`${icons.length} icons in the texts, ${(webp.length / 1000).toFixed(0)} kB`);
  const missing = [...wanted].filter((id) => !places[id]);
  if (missing.length) console.log(`  without a picture: ${missing.join(" ")}`);
  return (text) => {
    const own = [...new Set([...text.matchAll(TEXT_ICON)].map(([, name, frame]) => (frame ? `${name}|${frame}` : name)))].filter((id) => places[id]).sort();
    return { sheet, size, places: Object.fromEntries(own.map((id) => [id, places[id]])) };
  };
}

/** Runs `job` on every item, a few at a time. */
async function each(items, job, atOnce = 6) {
  const queue = [...items];
  await Promise.all(Array.from({ length: atOnce }, async () => { while (queue.length) await job(queue.shift()); }));
}

function filtersOf(nation, defs, names) {
  const uses = new Map();
  for (const { filters } of nation.focuses) for (const id of filters) uses.set(id, (uses.get(id) ?? 0) + 1);
  return [...uses]
    .sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1))
    // Without a name it isn't one of the game's list either.
    .filter(([id]) => defs.loc.get(id))
    .map(([id]) => ({ id, name: defs.loc.get(id).replace(/§./g, ""), icon: names.get(pictureOf([id], defs)) ?? null }));
}

async function build(map) {
  const began = Date.now();
  const files = await GameFiles.open(diskFolder(`${STEAM}/common/Hearts of Iron IV`), MAPS[map].map((id) => diskFolder(`${STEAM}/workshop/content/394360/${id}`)));
  const source = await openMapSource(files);
  const { nations, icons, plates } = await readMapFocuses(source, await openFocusSource(files), null, startOf(source));
  const onMap = new Set(JSON.parse(fs.readFileSync(path.join(web, `public/maps/${map}.geojson`), "utf8")).features.map((feature) => feature.properties.tag));
  const { defs } = source;

  const used = new Set(Object.values(nations).flatMap(({ focuses }) => focuses.flatMap(({ filters }) => filters)));
  const pictures = new Set(icons);
  for (const id of used) {
    const found = pictureOf([id], defs);
    if (found) pictures.add(found);
  }
  const names = new Map();
  const unreadable = [];
  await each(pictures, async (texture) => {
    const name = await savePicture(files, texture);
    if (name) names.set(texture, name);
    else unreadable.push(texture);
  });

  const shownNations = Object.fromEntries(Object.entries(nations).filter(([tag]) => onMap.has(tag)));
  const textIcons = await saveSheet(files, defs, JSON.stringify(shownNations));
  const index = {};
  const named = (texture) => (texture && names.get(texture)) || null;
  for (const tag of Object.keys(nations).sort()) {
    if (!onMap.has(tag)) continue;
    const nation = nations[tag];
    const focuses = nation.focuses.map(({ overlay, alternate, ...focus }) => ({
      ...focus, icon: named(focus.icon), ...(named(alternate) && { alternate: named(alternate) }), ...(named(overlay) && { overlay: named(overlay) }),
    }));
    const alternates = nation.alternates && { ...nation.alternates, icon: named(nation.alternates.icon) };
    const own = new Set(["", ...focuses.map(({ plate }) => plate ?? "")]);
    const ownPlates = Object.fromEntries(Object.entries(plates).filter(([name]) => own.has(name)).map(([name, set]) => [name, { open: named(set.open), closed: named(set.closed), done: named(set.done) }]));
    const json = JSON.stringify({ ...nation, focuses, ...(alternates && { alternates }), plates: ownPlates, filterList: filtersOf(nation, defs, names), textIcons: textIcons(JSON.stringify(focuses)) });
    const name = `${tag}-${hashOf(json)}`;
    keep(path.join(out, map, `${name}.json`), json);
    index[tag] = name;
  }
  fs.mkdirSync(indexes, { recursive: true });
  fs.writeFileSync(path.join(indexes, `${map}.json`), JSON.stringify(index, null, 1) + "\n");
  const without = [...onMap].filter((tag) => !index[tag]);
  console.log(`${map}: ${Object.keys(index).length} trees, ${names.size} pictures, ${((Date.now() - began) / 1000).toFixed(0)} s`);
  // Conditions the reader has no answer to: it says "not yet" to those.
  const open = new Map();
  for (const tag of Object.keys(index)) {
    for (const { id, open: can, done, needs, available } of nations[tag].focuses) {
      if (!can && !done && needs.length === 0 && !available.some(({ met }) => met === false)) open.set(id, [...(open.get(id) ?? []), tag]);
    }
  }
  for (const [id, tags] of open) console.log(`  can't tell whether it can be started: ${id} (${tags.join(" ")})`);
  if (without.length) console.log(`  no tree: ${without.join(" ")}`);
  if (unreadable.length) console.log(`  unreadable pictures: ${unreadable.join(" ")}`);
}

/** Every picture name in a tree file. */
function* picturesIn(tree) {
  for (const { icon, alternate, overlay } of tree.focuses) yield* [icon, alternate, overlay];
  if (tree.alternates) yield tree.alternates.icon;
  for (const set of Object.values(tree.plates)) yield* Object.values(set);
  for (const { icon } of tree.filterList) yield icon;
  yield tree.textIcons.sheet;
}

/** Removes the files no map's index leads to. */
function tidy() {
  const wanted = new Set();
  for (const file of fs.readdirSync(indexes)) {
    const map = path.basename(file, ".json");
    for (const name of Object.values(JSON.parse(fs.readFileSync(path.join(indexes, file), "utf8")))) {
      const tree = path.join(map, `${name}.json`);
      wanted.add(tree);
      for (const picture of picturesIn(JSON.parse(fs.readFileSync(path.join(out, tree), "utf8")))) if (picture) wanted.add(path.join("icons", `${picture}.webp`));
    }
  }
  let gone = 0;
  let size = 0;
  for (const folder of fs.readdirSync(out)) {
    for (const file of fs.readdirSync(path.join(out, folder))) {
      const full = path.join(out, folder, file);
      if (wanted.has(path.join(folder, file))) size += fs.statSync(full).size;
      else {
        fs.rmSync(full);
        gone += 1;
      }
    }
  }
  console.log(`${wanted.size} files, ${(size / 1e6).toFixed(1)} MB${gone ? `, ${gone} old ones removed` : ""}`);
}

async function buildLook() {
  const folder = path.join(web, "src/components/focus/look");
  fs.mkdirSync(folder, { recursive: true });
  for (const [name, texture] of Object.entries(LOOK)) {
    const webp = await toWebp(new Uint8Array(fs.readFileSync(`${STEAM}/common/Hearts of Iron IV/gfx/interface/${texture}.dds`)), { quality: 85, alphaQuality: 90, ...LOOK_OPTIONS[name] });
    fs.writeFileSync(path.join(folder, `${name}.webp`), webp);
  }
}

const chosen = process.argv.slice(2);
for (const map of chosen.length ? chosen : Object.keys(MAPS)) {
  if (!MAPS[map]) throw new Error(`No such map: ${map}. One of ${Object.keys(MAPS).join(", ")}.`);
  await build(map);
}
tidy();
await buildLook();
