// Makes the nation panels of the built-in maps that come in versions (leader,
// industry, resources, national spirits…), as the game shows them on day one.
// Run from web\:
//
//   node scripts/build-nation-panels.mjs            every map with `panels` in builtInMaps.mjs
//   node scripts/build-nation-panels.mjs road_to_56 only that one
//
// Other worlds (`draws`) get their outlines here as well, public/maps/<map>.geojson,
// and their panels file also has their resources and capitals.
//
// Several at the same time: each with NO_TIDY=1, and when all are done once
// `node scripts/build-nation-panels.mjs tidy`.
//
// Writes src/data/scenarios/<map>.json and public/maps/nations/<hash>.webp
// (shared by all maps; a new picture is a new name). Pictures nothing points
// to any more go. The other maps' panels still come from scripts/hoi4_scraper.py.
import fs from "node:fs";
import path from "node:path";
import { suggestNations } from "../src/lib/customMaps/finishMap.ts";
import { buildCustomMap } from "../src/lib/mapReader/customMap.ts";
import { toSiteMap } from "../src/lib/mapReader/siteShape.ts";
import { chosenMaps, each, MAPS, nationsOnMap, openMap, savePicture, web } from "./builtInMaps.mjs";

const ADDRESS = "/maps/nations";
const pictures = path.join(web, "public", ADDRESS);
const panels = path.join(web, "src/data/scenarios");
const madeHere = Object.keys(MAPS).filter((map) => MAPS[map].panels);
/** Flags are shown larger than the game draws them. */
const FLAG_WIDTH = 256;

async function build(map) {
  const began = Date.now();
  const source = await openMap(map);
  const made = await buildCustomMap(source, null);
  const { draws, land } = MAPS[map];
  const outlines = path.join(web, "public/maps", `${land}.geojson`);
  if (draws) {
    const suggested = suggestNations(made);
    const named = new Map(suggested.map(({ tag, name }) => [tag, name]));
    const drawn = toSiteMap(made, () => "", { flag: () => "", portrait: () => "" }).map;
    const features = drawn.features.map(({ properties, ...feature }) => {
      const name = named.get(properties.tag);
      return { ...feature, properties: name === undefined ? properties : { ...properties, name, slot_key: name } };
    });
    fs.writeFileSync(outlines, JSON.stringify({ ...drawn, features }) + "\n");
    console.log(`${map}: drawn, ${(fs.statSync(outlines).size / 1e6).toFixed(1)} MB; strongest: ${suggested.filter(({ major }) => major).map(({ tag }) => tag).join(" ")}`);
  }
  const names = nationsOnMap(map);
  const nations = Object.values(made.nations).filter(({ tag }) => names.has(tag));
  const flags = new Set(nations.map(({ flag }) => flag));
  const wanted = new Set(nations.flatMap(({ flag, portrait, spirits }) => [flag, portrait, ...spirits.map(({ icon }) => icon)]).filter(Boolean));
  const places = new Map();
  const unreadable = [];
  await each(wanted, async (texture) => {
    const name = await savePicture(source.files, texture, pictures, flags.has(texture) ? { width: FLAG_WIDTH } : {});
    if (name) places.set(texture, `${ADDRESS}/${name}.webp`);
    else unreadable.push(texture);
  });
  // Without a picture the page draws a stand-in.
  const { scenario, capitals } = toSiteMap(made, (texture) => places.get(texture) ?? "", { flag: () => "", portrait: () => "" });
  const shown = Object.fromEntries([...names].sort(([a], [b]) => (a < b ? -1 : 1)).filter(([tag]) => scenario.nations[tag]).map(([tag, name]) => [tag, { ...scenario.nations[tag], name }]));
  fs.writeFileSync(path.join(panels, `${map}.json`), JSON.stringify({ nations: shown, ideologies: scenario.ideologies, ...(draws && { resources: scenario.resources, capitals }) }) + "\n");
  console.log(`${map}: ${Object.keys(shown).length} nations, ${places.size} pictures, ${((Date.now() - began) / 1000).toFixed(0)} s`);
  const without = [...names.keys()].filter((tag) => !shown[tag]);
  if (without.length) console.log(`  no panel: ${without.join(" ")}`);
  if (unreadable.length) console.log(`  unreadable pictures: ${unreadable.join(" ")}`);
}

/** Removes the pictures no panel shows. */
function tidy() {
  const texts = madeHere.map((map) => fs.readFileSync(path.join(panels, `${map}.json`), "utf8")).join("");
  const old = fs.readdirSync(pictures).filter((file) => !texts.includes(`${ADDRESS}/${file}`));
  for (const file of old) fs.rmSync(path.join(pictures, file));
  const left = fs.readdirSync(pictures);
  const size = left.reduce((sum, file) => sum + fs.statSync(path.join(pictures, file)).size, 0);
  console.log(`${left.length} pictures, ${(size / 1e6).toFixed(1)} MB${old.length ? `, ${old.length} old ones removed` : ""}`);
}

const onlyTidy = process.argv[2] === "tidy";
if (!onlyTidy) for (const map of chosenMaps(madeHere)) await build(map);
if (onlyTidy || !process.env.NO_TIDY) tidy();
