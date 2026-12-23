// Run from web\:  node --test tests/mapReaderReal.test.mjs
// The custom map reader on the real game, real mods and real saves. Each
// part is skipped on a PC that does not have them (2026-12-23).
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { buildCustomMap, openMapSource } from "../src/lib/mapReader/customMap.ts";
import { GameFiles } from "../src/lib/mapReader/gameFiles.ts";
import { readPicture } from "../src/lib/mapReader/pictures.ts";
import { readSave } from "../src/lib/mapReader/saveData.ts";
import { diskFolder } from "./support/diskFolder.mjs";

const STEAM = process.env.STEAM_APPS ?? "C:/Program Files (x86)/Steam/steamapps";
const GAME = path.join(STEAM, "common/Hearts of Iron IV");
const MODS = path.join(STEAM, "workshop/content/394360");
const SAVES = path.join(os.homedir(), "Documents/Paradox Interactive/Hearts of Iron IV/save games");
const STACKS = {
  "the base game": { ids: [], nations: 90 },
  "Road to 56 with both sub-mods": { ids: ["820260968", "2790635823", "3342783457"], nations: 95 },
  "Kaiserreich": { ids: ["1521695605"], nations: 100 },
  // Worlds of their own.
  "Old World Blues": { ids: ["2265420196"], nations: 200 },
  "Equestria at War": { ids: ["1826643372"], nations: 150 },
  "Lord of the Rings": { ids: ["1314446921"], nations: 30 },
};

const missing = (ids) => [GAME, ...ids.map((id) => path.join(MODS, id))].some((folder) => !fs.existsSync(folder));
const open = async (ids) =>
  openMapSource(await GameFiles.open(diskFolder(GAME), ids.map((id) => diskFolder(path.join(MODS, id)))));

/** What must hold for any map, whoever made the mod. */
function checkMap(map) {
  const names = map.map.features.map((feature) => feature.properties.name.toLowerCase());
  assert.equal(new Set(names).size, names.length, "no two nations share a name");
  for (const { properties, geometry } of map.map.features) {
    assert.match(properties.color, /^#[0-9a-f]{6}$/i);
    for (const ring of geometry.coordinates.flat()) {
      assert.ok(ring.length >= 4, `${properties.tag}: an outline needs three corners`);
      const corners = ring.slice(0, -1).map(String);
      assert.equal(new Set(corners).size, corners.length, `${properties.tag}: an outline crosses itself`);
    }
  }
  for (const nation of Object.values(map.nations)) {
    for (const value of [nation.stability, nation.warSupport, nation.ideology.share]) assert.ok(value >= 0 && value <= 100);
    assert.doesNotMatch(`${nation.name}${nation.leaderName}`, /[[\]§$£]/, `${nation.tag}: leftover codes in a name`);
  }
}

for (const [name, { ids, nations }] of Object.entries(STACKS)) {
  test(`${name}, without a save`, { skip: missing(ids) }, async () => {
    const source = await open(ids);
    const map = await buildCustomMap(source, null);
    checkMap(map);
    const all = Object.values(map.nations);
    assert.ok(all.length >= nations, `${all.length} nations`);
    assert.ok(all.filter((nation) => nation.leaderName && nation.flag).length >= all.length * 0.95);
    for (const picture of map.pictures) assert.ok(readPicture(await source.files.read(picture)), `${picture} can be shown`);
  });
}

/** Not part of the project: the saves are skipped without it. */
const CODES = new URL("../.mod-library/save-codes.json", import.meta.url);
const codes = fs.existsSync(CODES) ? JSON.parse(fs.readFileSync(CODES, "utf8")) : null;
const saves = codes && fs.existsSync(SAVES) ? fs.readdirSync(SAVES).filter((name) => name.endsWith(".hoi4")) : [];

test("the newest saves can be read", { skip: saves.length === 0 }, () => {
  const newest = saves
    .map((name) => ({ name, time: fs.statSync(path.join(SAVES, name)).mtimeMs }))
    .sort((a, b) => b.time - a.time)
    .slice(0, 6);
  for (const { name } of newest) {
    const save = readSave(fs.readFileSync(path.join(SAVES, name)), codes);
    assert.match(save.date, /^\d+\.\d+\.\d+$/, name);
    assert.ok(save.states.length > 500 && save.countries.size > 5, name);
    for (const country of save.countries.values()) assert.ok(country.rulingParty, `${name}: ${country.tag} has a ruling party`);
  }
});

const DAY_ONE = "JAP_1936_01_01_12.hoi4";
const ROAD_TO_56 = STACKS["Road to 56 with both sub-mods"].ids;

test("mod files alone give the same start as a day-one save", { skip: missing(ROAD_TO_56) || !saves.includes(DAY_ONE) }, async () => {
  const source = await open(ROAD_TO_56);
  const guess = await buildCustomMap(source, null);
  const truth = await buildCustomMap(source, readSave(fs.readFileSync(path.join(SAVES, DAY_ONE)), codes));
  checkMap(truth);
  assert.deepEqual(Object.keys(guess.nations), Object.keys(truth.nations));
  assert.deepEqual(guess.map.features.map((feature) => feature.geometry), truth.map.features.map((feature) => feature.geometry));
  const same = (pick) => Object.keys(truth.nations).filter((tag) => pick(guess.nations[tag]) === pick(truth.nations[tag])).length;
  const all = Object.keys(truth.nations).length;
  assert.equal(same((nation) => nation.name), all);
  assert.equal(same((nation) => nation.leaderName), all);
  assert.equal(same((nation) => nation.flag), all);
  assert.equal(same((nation) => nation.ideology.key), all);
  assert.ok(same((nation) => nation.portrait) >= all * 0.95);
  assert.ok(same((nation) => JSON.stringify(nation.industry)) >= all * 0.95);
});
