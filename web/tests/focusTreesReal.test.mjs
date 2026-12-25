// Run from web\:  node --test tests/focusTreesReal.test.mjs
// Focus trees of the real game and real mods. Each part is skipped on a PC
// that does not have them (2026-12-23). Slow: run stacks side by side with
// --test-name-pattern="Kaiserreich".
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { openMapSource, startOf } from "../src/lib/mapReader/customMap.ts";
import { openFocusSource, readMapFocuses } from "../src/lib/mapReader/focusTexts.ts";
import { GameFiles } from "../src/lib/mapReader/gameFiles.ts";
import { readSave } from "../src/lib/mapReader/saveData.ts";
import { makePack, openPack, planFocusPack, planPack, withFocuses } from "../src/lib/modLibrary/modPack.ts";
import { diskFolder } from "./support/diskFolder.mjs";

const STEAM = process.env.STEAM_APPS ?? "C:/Program Files (x86)/Steam/steamapps";
const GAME = path.join(STEAM, "common/Hearts of Iron IV");
const MODS = path.join(STEAM, "workshop/content/394360");
const ROAD_TO_56 = ["820260968", "2790635823", "3342783457"];
/** `nations`: with a tree at least. `worded`: focuses, in percent, whose
 * effects and conditions are all in words. */
const STACKS = {
  "the base game": { ids: [], nations: 90, worded: 98 },
  "Road to 56 with both sub-mods": { ids: ROAD_TO_56, nations: 95, worded: 98 },
  "Kaiserreich": { ids: ["1521695605"], nations: 100, worded: 98 },
  // Much of what it grants is worked out from numbers of the running game.
  "Millennium Dawn": { ids: ["2777392649"], nations: 200, worded: 87 },
  "Old World Blues": { ids: ["2265420196"], nations: 200, worded: 99 },
  "Equestria at War": { ids: ["1826643372"], nations: 150, worded: 98 },
  "Lord of the Rings": { ids: ["1314446921"], nations: 30, worded: 98 },
};

const missing = (ids) => [GAME, ...ids.map((id) => path.join(MODS, id))].some((folder) => !fs.existsSync(folder));
const foldersOf = (ids) => [diskFolder(GAME), ...ids.map((id) => diskFolder(path.join(MODS, id)))];
async function read([game, ...mods], save = null) {
  const files = await GameFiles.open(game, mods);
  const source = await openMapSource(files);
  return { files, ...(await readMapFocuses(source, await openFocusSource(files), save, startOf(source))) };
}

for (const [name, { ids, nations, worded }] of Object.entries(STACKS)) {
  test(`${name}: trees, places and words`, { skip: missing(ids) }, async () => {
    const { files, nations: found, icons } = await read(foldersOf(ids));
    assert.ok(Object.keys(found).length >= nations, `${Object.keys(found).length} nations have a tree`);
    let [shown, crowded] = [0, 0];
    const different = new Map();
    for (const [tag, { focuses }] of Object.entries(found)) {
      const here = new Set(focuses.map((focus) => focus.id));
      const spots = new Set();
      for (const focus of focuses) {
        const about = `${tag} ${focus.id}`;
        shown++;
        if (spots.has(`${focus.x} ${focus.y}`)) crowded++;
        spots.add(`${focus.x} ${focus.y}`);
        assert.ok(focus.x >= 0 && focus.y >= 0 && focus.days >= 0, about);
        assert.ok(focus.name && !/[§[\]]/.test(focus.name + focus.description), `${about}: leftover codes in a text`);
        for (const other of [...focus.needs.flat(), ...focus.excludes]) assert.ok(here.has(other), `${about} points at ${other}`);
        different.set(focus.id, [...focus.available, ...focus.bypass, ...focus.effects]);
      }
    }
    assert.ok(crowded <= shown * 0.003, `${crowded} of ${shown} focuses sit on another one`);
    for (const icon of icons) assert.ok(files.has(icon), icon);
    const whole = [...different.values()].filter((lines) => lines.every((line) => !line.unsure)).length;
    assert.ok(whole >= (different.size * worded) / 100, `only ${whole} of ${different.size} focuses are fully in words`);
  });
}

const DAY_ONE = path.join(os.homedir(), "Documents/Paradox Interactive/Hearts of Iron IV/save games/JAP_1936_01_01_12.hoi4");
/** Not part of the project: the save is skipped without it. */
const CODES = new URL("../.mod-library/save-codes.json", import.meta.url);
const noSave = missing(ROAD_TO_56) || !fs.existsSync(DAY_ONE) || !fs.existsSync(CODES);

test("a day-one save names the same trees the reader hands out", { skip: noSave }, async () => {
  const save = readSave(fs.readFileSync(DAY_ONE), JSON.parse(fs.readFileSync(CODES, "utf8")));
  const truth = new Map([...save.countries].map(([tag, { focusTree }]) => [tag, focusTree]));
  const { nations } = await read(foldersOf(ROAD_TO_56));
  const wrong = [...truth].filter(([tag, tree]) => tree && nations[tag]?.tree !== tree);
  // Romania and El Salvador got a new tree in updates after this save was made.
  assert.ok(wrong.length <= 2, `different: ${wrong.map(([tag, tree]) => `${tag} ${tree}`).join(", ")}`);
});

test("copies in the library give the same trees as the folders", { skip: missing(["1314446921"]) }, async () => {
  const folders = foldersOf(["1314446921"]);
  const copies = [];
  for (const folder of folders) copies.push(withFocuses(await copyOf(folder, planPack), await copyOf(folder, planFocusPack)));
  const [plain, copied] = [await read(folders), await read(copies)];
  assert.deepEqual(copied.nations, plain.nations);
  for (const icon of copied.icons) assert.ok((await copied.files.read(icon)).length > 0, icon);
});

/** With only the first bytes of every picture. */
async function copyOf(folder, plan) {
  const planned = await plan(folder);
  const { parts } = await makePack(folder, planned, async (bytes) => bytes.slice(0, 50));
  const texts = [...parts].filter(([name]) => name.startsWith(planned.kind ? "trees-" : "texts-")).map(([, part]) => part);
  return openPack(planned.fingerprint, texts, async (name, start, size) => new Uint8Array(await parts.get(name).slice(start, start + size).arrayBuffer()));
}
