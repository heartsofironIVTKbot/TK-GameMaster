// Makes the focus tree files of the built-in maps, from the game and mods
// installed on this PC. Run from web\:
//
//   node scripts/build-focus-trees.mjs            every map in builtInMaps.mjs
//   node scripts/build-focus-trees.mjs road_to_56 only that one
//   node scripts/build-focus-trees.mjs great_game the Great Game's own trees (OWN_TREES)
//
// Several at the same time: each with NO_TIDY=1, and when all are done once
// `node scripts/build-focus-trees.mjs tidy`.
//
// Writes public/maps/focus/<map>/<TAG>-<hash>.json (one nation's tree each),
// next to it <TAG>-gains-<hash>.json (what its focuses add up to, only loaded
// for comparing paths; the tree says which it is),
// public/maps/focus/icons/<hash>.webp (shared by all maps; the small icons
// inside a map's texts are together in one of them) and
// src/data/focusTrees/<map>.json (which nation has which file). Every name
// has a hash of the content in it, so browsers may keep the files for good
// and a new version is a new name. Files nothing points to any more go. The
// window's own pictures go to src/components/focus/look.
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { startOf } from "../src/lib/mapReader/customMap.ts";
import { openFocusSource, readMapFocuses } from "../src/lib/mapReader/focusTexts.ts";
import { arrangeIcons, finishTree, iconsOf, sizeOfIcon, textIconsIn } from "../src/lib/focusTrees/finishTree.ts";
import { cleanPath } from "../src/lib/mapReader/gameFiles.ts";
import { readPicture } from "../src/lib/mapReader/pictures.ts";
import { loadSprites } from "../src/lib/mapReader/definitions.ts";
import { pictureOf } from "../src/lib/mapReader/sprites.ts";
import { chosenMaps, each, hashOf, keep, MAPS, nationsOnMap, openMap, savePicture, STEAM, toWebp, web } from "./builtInMaps.mjs";

/** Events with trees of their own: a few nations get another tree of the same
 * mods than usual, which only that event's pages show. */
const OWN_TREES = {
  // The Great Game 2026: these play Road to 56's generic tree, as the "Great Game Rules" of
  // TommyKay's sub-mod have it (common/game_rules/000_tkrp_ruleset_z_great_game_rules.txt).
  great_game: { map: "road_to_56_tk", instead: { CAN: "generic_focus", INS: "generic_focus" } },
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
  unity: "goals/goal_generic_national_unity",
};
/** Big and faint, or a film strip of which one picture will do. */
const LOOK_OPTIONS = { corners: { width: 499, quality: 45, alphaQuality: 30 }, glow: { frames: 3, quality: 70, alphaQuality: 60 } };

const out = path.join(web, "public/maps/focus");
const indexes = path.join(web, "src/data/focusTrees");

/** A picture's dots, whatever kind of file it is; null when it can't be read. */
async function pixelsOf(bytes) {
  const picture = bytes && readPicture(bytes);
  if (!picture) return null;
  if (picture.kind === "pixels") return picture.pixels;
  const { data, info } = await sharp(Buffer.from(bytes)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data };
}

/** The icons "£{name}" in a map's texts, side by side in one picture. */
async function saveSheet(files, defs, texts) {
  const { frames } = await loadSprites(files);
  const wanted = textIconsIn(texts);
  const icons = [];
  await each(wanted, async (id) => {
    const [name, frame = "1"] = id.split("|");
    const texture = pictureOf([`GFX_${name}`], defs);
    const pixels = texture && (await pixelsOf(await files.read(texture)));
    if (!pixels) return;
    const { width: strip, height, data } = pixels;
    const count = frames.get(cleanPath(texture)) ?? 1;
    if (Number(frame) > count) return;
    const width = Math.floor(strip / count);
    const png = await sharp(Buffer.from(data.buffer, data.byteOffset, data.byteLength), { raw: { width: strip, height, channels: 4 } })
      .extract({ left: (Number(frame) - 1) * width, top: 0, width, height }).png().toBuffer();
    const isEmpty = (await sharp(png).stats()).channels[3].max === 0;
    const icon = sizeOfIcon(id, width, height, isEmpty);
    icons.push({ ...icon, png: await sharp(png).resize({ width: icon.width, height: icon.height, fit: "fill" }).png().toBuffer() });
  });
  const { size, places, spots } = arrangeIcons(icons);
  const webp = await sharp({ create: { width: size[0], height: size[1], channels: 4, background: "#0000" } })
    .composite(spots.map(({ icon, left, top }) => ({ input: icon.png, left, top }))).webp({ effort: 6, smartSubsample: true, quality: 70, alphaQuality: 75 }).toBuffer();
  const sheet = hashOf(webp);
  keep(path.join(out, "icons", `${sheet}.webp`), webp);
  console.log(`${icons.length} icons in the texts, ${(webp.length / 1000).toFixed(0)} kB`);
  const missing = wanted.filter((id) => !places[id]);
  if (missing.length) console.log(`  without a picture: ${missing.join(" ")}`);
  return (text) => iconsOf(textIconsIn(text), sheet, size, places);
}

async function build(name) {
  const began = Date.now();
  const { map, instead } = OWN_TREES[name] ?? { map: name };
  const source = await openMap(map);
  const { files } = source;
  const { nations, icons, plates } = await readMapFocuses(source, await openFocusSource(files, true), null, startOf(source, MAPS[map].start), instead);
  const onMap = nationsOnMap(map);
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
    const name = await savePicture(files, texture, path.join(out, "icons"));
    if (name) names.set(texture, name);
    else unreadable.push(texture);
  });

  const shownNations = Object.fromEntries(Object.entries(nations).filter(([tag]) => onMap.has(tag)));
  const textIcons = await saveSheet(files, defs, JSON.stringify(shownNations));
  const index = {};
  const named = (texture) => (texture && names.get(texture)) || null;
  for (const tag of Object.keys(nations).sort()) {
    if (!onMap.has(tag)) continue;
    const { gains, ...nation } = nations[tag];
    const gainsJson = JSON.stringify({ ...gains, textIcons: textIcons(JSON.stringify(gains)) });
    const gainsName = `${tag}-gains-${hashOf(gainsJson)}`;
    keep(path.join(out, name, `${gainsName}.json`), gainsJson);
    const tree = finishTree(nation, gainsName, { defs, plates, named });
    const json = JSON.stringify({ ...tree, textIcons: textIcons(JSON.stringify(tree.focuses)) });
    index[tag] = `${tag}-${hashOf(json)}`;
    keep(path.join(out, name, `${index[tag]}.json`), json);
  }
  fs.mkdirSync(indexes, { recursive: true });
  fs.writeFileSync(path.join(indexes, `${name}.json`), JSON.stringify(index, null, 1) + "\n");
  const without = [...onMap.keys()].filter((tag) => !index[tag] && (!instead || instead[tag]));
  console.log(`${name}: ${Object.keys(index).length} trees, ${names.size} pictures, ${((Date.now() - began) / 1000).toFixed(0)} s`);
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
      const whole = JSON.parse(fs.readFileSync(path.join(out, tree), "utf8"));
      wanted.add(path.join(map, `${whole.gains}.json`));
      for (const picture of picturesIn(whole)) if (picture) wanted.add(path.join("icons", `${picture}.webp`));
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
  fs.writeFileSync(path.join(folder, "button.webp"), await buttonPicture());
}

/** The game's "choose a national focus" button, with its wreath on the left
 * instead of in the middle: that leaves room for words. */
async function buttonPicture() {
  const bytes = new Uint8Array(fs.readFileSync(`${STEAM}/common/Hearts of Iron IV/gfx/interface/add_national_goal_button.dds`));
  const whole = await toWebp(bytes, { frames: 3, lossless: true });
  const { width, height } = await sharp(whole).metadata();
  const [edge, wreath] = [7, 84];
  const piece = (left, wide) => sharp(whole).extract({ left, top: 0, width: wide, height }).png().toBuffer();
  return sharp({ create: { width: edge + width - wreath, height, channels: 4, background: "#0000" } })
    .composite([{ input: await piece(0, edge), left: 0, top: 0 }, { input: await piece(wreath, width - wreath), left: edge, top: 0 }])
    .webp({ effort: 6, quality: 85, alphaQuality: 90 })
    .toBuffer();
}

// `look`: only the window's own pictures. `tidy`: only remove old files.
if (process.argv[2] === "tidy") tidy();
else if (process.argv[2] !== "look") {
  for (const map of OWN_TREES[process.argv[2]] ? [process.argv[2]] : chosenMaps()) await build(map);
  if (!process.env.NO_TIDY) tidy();
}
if (!process.env.NO_TIDY && process.argv[2] !== "tidy") await buildLook();
