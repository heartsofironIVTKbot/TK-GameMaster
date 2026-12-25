// Run from web\:  node --test tests/customMapTrees.test.mjs
// Focus trees of a host's own map: made from the mod library's copies, saved
// with the map, and what players get from them (2026-12-25).
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { gunzipSync, gzipSync } from "node:zlib";
import { finishMap, packPictures, suggestNations } from "../src/lib/customMaps/finishMap.ts";
import { makeTrees } from "../src/lib/customMaps/makeTrees.ts";
import { findIcon } from "../src/lib/customMaps/savedMap.ts";
import { acceptMap, acceptPart, tidyMaps } from "../src/lib/customMaps/savedMapRequests.ts";
import { LocalShelf, SavedMapStore } from "../src/lib/customMaps/savedMapStore.ts";
import { readTreeLine } from "../src/lib/customMaps/savedTrees.ts";
import { sizeOfIcon } from "../src/lib/focusTrees/finishTree.ts";
import { buildCustomMap, openMapSource, startOf } from "../src/lib/mapReader/customMap.ts";
import { openFocusSource, readMapFocuses } from "../src/lib/mapReader/focusTexts.ts";
import { GameFiles } from "../src/lib/mapReader/gameFiles.ts";
import { acceptFile, placeOf, tidyLibrary, UploadMeter } from "../src/lib/modLibrary/libraryRequests.ts";
import { LocalLibraryStore } from "../src/lib/modLibrary/libraryStore.ts";
import { LIBRARY_LIMIT } from "../src/lib/modLibrary/libraryTypes.ts";
import { makePack, openPack, planFocusPack, planPack, withFocuses } from "../src/lib/modLibrary/modPack.ts";
import { baseGame, memoryFolder, tga } from "./support/fakeGame.mjs";

const HOST = { id: "1", name: "Niko", guildId: "10" };
const ID = "ab".repeat(16);
const DAY = 24 * 60 * 60 * 1000;

const game = baseGame({
  "common/national_focus/generic.txt": `focus_tree = { id = generic default = yes
    focus = { id = GEN_army icon = GFX_goal_army x = 0 y = 0 cost = 5 completion_reward = { add_stability = 0.1 country_event = { id = later.1 } } }
    focus = { id = GEN_odd icon = GFX_elsewhere x = 2 y = 0 cost = 10 prerequisite = { focus = GEN_army } completion_reward = { add_political_power = 50 } }
  }`,
  "events/later.txt": `country_event = { id = later.1 title = later.1.t immediate = { start_civil_war = { ideology = communism size = 0.4 } } option = { name = ok } }`,
  "interface/goals.gfx": `spriteTypes = {
    spriteType = { name = "GFX_goal_army" texturefile = "gfx/interface/goals/army.dds" }
    spriteType = { name = "GFX_goal_unknown" texturefile = "gfx/interface/goals/unknown.dds" }
    spriteType = { name = "GFX_pol_power" texturefile = "gfx/texticons/powers.dds" noOfFrames = 2 }
    spriteType = { name = "GFX_stability_texticon" texturefile = "gfx/texticons/stability.dds" }
  }`,
  "gfx/interface/goals/army.dds": tga(8, 8, [9, 9, 9]),
  "gfx/interface/goals/unknown.dds": tga(4, 4, [1, 1, 1]),
  "gfx/interface/ideas/shield.dds": tga(4, 4, [2, 2, 2]),
  "gfx/texticons/powers.dds": tga(48, 24, [3, 3, 3]),
  "gfx/texticons/stability.dds": tga(20, 20, [4, 4, 4]),
  "localisation/english/focus_l_english.yml": `l_english:
 GEN_army:0 "Army"
 EFFECT_ADD_STABILITY: "£stability_texticon Stability: $VAL|+=%$."
 POLITICS_ADD_POLITICAL_POWER: "£pol_power|2 Political Power: $VAL|=+0$."
`,
});
/** Shows a picture of the game's that the game itself shows no focus with. */
const addOn = memoryFolder("777", {
  "descriptor.mod": 'name = "Add-on"',
  "interface/more.gfx": 'spriteTypes = { spriteType = { name = "GFX_elsewhere" texturefile = "gfx/interface/ideas/shield.dds" } }',
  // Swapped without naming it: only its place says what it is for.
  "gfx/texticons/stability.dds": tga(30, 30, [5, 5, 5]),
});

const webpOf = (letter, size = 40) => {
  const bytes = new Uint8Array(size).fill(letter.charCodeAt(0));
  bytes.set(Buffer.from("RIFF"), 0);
  bytes.set(Buffer.from("WEBP"), 8);
  return bytes;
};
/** Stands in for a browser's pictures: cuts are remembered, not drawn. */
const tools = (cuts = []) => ({
  convert: async (bytes) => new Blob([webpOf("o", 20 + (bytes.length % 7))]),
  cut: async (bytes, count, frame, id) => (cuts.push([id, count, frame, bytes.length]), sizeOfIcon(id, 24, 24, false)),
  sheet: async () => new Blob([webpOf("s", 60)]),
});

async function withStores(work) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "trees-"));
  try {
    await work(new SavedMapStore(new LocalShelf(path.join(root, "maps"))), new LocalLibraryStore(path.join(root, "mods")));
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

/** The mods as the library's copies, and stored there. `old`: as they were
 * kept before 25 December 2026, when whole events came in. */
async function copies(library, old = false) {
  const stacked = [];
  for (const folder of [game, addOn]) {
    const both = [];
    let version = null;
    for (const plan of [planPack, planFocusPack]) {
      const planned = { ...(await plan(folder)) };
      if (old) delete planned.whole;
      const { parts } = await makePack(folder, planned, async (bytes, frames, strip) => webpOf(strip ? "t" : "i", 20 + (bytes.length % 50)));
      const files = [];
      for (const [name, part] of parts) {
        await library.putFile(planned.fingerprint, name, new Uint8Array(await part.arrayBuffer()));
        files.push({ name, size: part.size });
      }
      const { fingerprint, name, isGame } = planned;
      version = version ? { ...version, focuses: { fingerprint, files, filesDate: 1 } } : { fingerprint, files, name, workshopId: null, isGame, filesDate: 1, addedAt: 1 };
      const texts = [...parts].filter(([part]) => /^(texts|trees)-/.test(part)).map(([, part]) => part);
      both.push(await openPack(fingerprint, texts, (part, start, size) => library.readFile(fingerprint, part, start, size)));
    }
    await library.saveVersion(version);
    stacked.push({ folder: withFocuses(...both), whole: both[1].info.whole === true });
  }
  return stacked;
}

/** What a browser does, up to sending the map itself. */
async function made(store, library, { old = false, change = (lines) => lines, cuts = [] } = {}) {
  const stacked = await copies(library, old);
  const files = await GameFiles.open(stacked[0].folder, [stacked[1].folder]);
  const source = await openMapSource(files);
  const map = await buildCustomMap(source, null);
  const whole = stacked.every((entry) => entry.whole);
  const trees = await makeTrees(source, await openFocusSource(files, whole), null, startOf(source), tools(cuts));
  const { files: pictures, places, readyPlaces } = await packPictures(map, async () => new Blob([webpOf("m", 64)]), undefined, trees.pictures);
  for (const [name, blob] of pictures) await acceptPart(store, HOST, new UploadMeter(), ID, name, new Uint8Array(await blob.arrayBuffer()));
  const [sent, ...more] = await trees.finish(readyPlaces);
  assert.equal(more.length, 0);
  const lines = gunzipSync(new Uint8Array(await sent.arrayBuffer())).toString().split("\n");
  const stored = await acceptPart(store, HOST, new UploadMeter(), ID, "trees-0", new Uint8Array(gzipSync(change(lines).join("\n"))));
  const about = {
    id: ID, name: "With trees", date: map.date, mods: map.mods, nations: suggestNations(map), pictures: [...pictures].map(([name, blob]) => ({ name, size: blob.size })),
    trees: [{ name: "trees-0", size: stored.size }], packs: trees.packs,
  };
  const body = finishMap(map, about, places);
  body.scenario.trees = { note: "1 January 1936", places: stored.places };
  return { trees, lines, about, body, stored, files, source, send: () => acceptMap(store, library, HOST, new Uint8Array(gzipSync(JSON.stringify({ about, ...body })))) };
}

const without = (value, ...names) => Object.fromEntries(Object.entries(value).filter(([name]) => !names.includes(name)));
const readTree = async (store, saved, place) => JSON.parse(gunzipSync(await store.tree(saved, place)).toString());

test("a custom map keeps its nations' focus trees, with icons from the library", () =>
  withStores(async (store, library) => {
    const swapped = (await planFocusPack(addOn)).pictures.find((picture) => picture.path === "gfx/texticons/stability.dds");
    assert.equal(swapped?.strip, true, "a small icon a mod swaps without naming it");
    const cuts = [];
    const { trees, send, stored, files, source } = await made(store, library, { cuts });
    const saved = await send();
    const { nations } = await readMapFocuses(source, await openFocusSource(files, true), null, startOf(source));
    assert.deepEqual(Object.keys(stored.places).sort(), Object.keys(nations).sort());
    const known = JSON.parse(gunzipSync(await store.file(ID, "nations")).toString());
    assert.deepEqual(known.trees, { note: "1 January 1936", places: stored.places });

    const { gains, focuses } = nations.AAA;
    const tree = await readTree(store, saved, known.trees.places.AAA);
    assert.deepEqual(tree.focuses.map((focus) => without(focus, "icon")), focuses.map((focus) => without(focus, "icon")));
    assert.deepEqual(without(await readTree(store, saved, tree.gains), "textIcons"), JSON.parse(JSON.stringify(gains)));
    assert.ok(gains.dangers.GEN_army.length > 0, "the library's events say that this leads to a civil war");

    // The usual icon is in the library, the add-on's is only with the map.
    const [army, odd] = tree.focuses.map((focus) => focus.icon);
    const place = findIcon(saved, army);
    assert.equal(place.fingerprint, trees.packs[Number(army.split(".")[0])]);
    assert.equal((await library.readFile(place.fingerprint, place.name, place.start, place.size))[20], "i".charCodeAt(0));
    assert.match(odd, /^pictures-0:/);
    assert.equal((await store.picture(saved, odd))[15], "o".charCodeAt(0));
    assert.equal(findIcon(saved, odd), null);
    for (const wrong of ["7.icons-0:0:10", "0.icons-9:0:10", "0.icons-0:0:9999999", "0.trees-0:0:10", "0.icons-0:0:0", "../x"]) assert.equal(findIcon(saved, wrong), null, wrong);
    for (const wrong of ["trees-0:0:9999999", "trees-1:0:10", "map", "pictures-0:0:10"]) assert.equal(await store.tree(saved, wrong), null, wrong);

    // The small icons in its texts, cut out of whole strips.
    assert.deepEqual(cuts.map(([id, count, frame]) => [id, count, frame]).sort(), [["pol_power", 2, 1], ["pol_power|2", 2, 2], ["stability_texticon", 1, 1]]);
    assert.deepEqual(Object.keys(tree.textIcons.places).sort(), ["pol_power|2", "stability_texticon"]);
    assert.equal((await store.picture(saved, tree.textIcons.sheet)).length, 60);
  }));

test("copies from before the library kept events give trees that can't be compared", () =>
  withStores(async (store, library) => {
    const { send, stored } = await made(store, library, { old: true });
    const tree = await readTree(store, await send(), stored.places.AAA);
    assert.equal(tree.gains, undefined);
    assert.equal(tree.focuses.length, 2);
  }));

test("only sound trees are stored, and one bad nation takes no other with it", () =>
  withStores(async (store, library) => {
    const { lines } = await made(store, library);
    assert.ok(readTreeLine(lines[0]), "sound as it was made");
    for (const [what, change] of Object.entries({
      "a picture from elsewhere": (line) => line.replace(/"icon":"[^"]*"/, '"icon":"https://example.com/x.png"'),
      "a text that is none": (line) => line.replace('"name":"Army"', '"name":{"html":"x"}'),
      "a field nobody knows": (line) => line.replace('"tree":{', '"tree":{"html":"<script>",'),
      "a strange tag": (line) => line.replace('"tag":"AAA"', '"tag":"../a"'),
      "half a line": (line) => line.slice(0, 200),
    })) {
      assert.notEqual(change(lines[0]), lines[0], what);
      assert.equal(readTreeLine(change(lines[0])), null, what);
    }
    const warn = console.warn;
    console.warn = () => {};
    try {
      const { stored, about, body } = await made(store, library, { change: ([first, ...others]) => ["{}", ...others, first.slice(0, 50)] });
      assert.deepEqual(Object.keys(stored.places).sort(), ["BBB", "CCC", "DDD"]);
      const sent = (trees) => new Uint8Array(gzipSync(JSON.stringify({ about, ...body, scenario: { ...body.scenario, trees } })));
      await assert.rejects(acceptMap(store, library, HOST, sent({ note: "", places: { BBB: "trees-0:0:9999999" } })), { status: 400 });
      await assert.rejects(acceptMap(store, library, HOST, sent({ note: "", places: { BBB: "https://example.com" } })), { status: 400 });
      about.trees[0].size += 1;
      await assert.rejects(acceptMap(store, library, HOST, sent(body.scenario.trees)), { status: 409 }, "not what arrived");
      for (const bytes of [new Uint8Array([1, 2, 3]), new Uint8Array(gzipSync("{}")), new Uint8Array(gzipSync("x".repeat(25e6)))]) {
        await assert.rejects(acceptPart(store, HOST, new UploadMeter(), ID, "trees-1", bytes), { status: 400 });
      }
    } finally {
      console.warn = warn;
    }
  }));

test("the library keeps the icons of saved maps, whatever else has to go", () =>
  withStores(async (store, library) => {
    const { send } = await made(store, library);
    const saved = await send();
    const inUse = await store.iconsInUse();
    assert.deepEqual([...inUse], saved.icons.map((pack) => pack.fingerprint));
    const [{ fingerprint }] = saved.icons;
    // Two newer copies of the game, and no room.
    const [known] = (await library.versions()).filter((version) => version.isGame);
    for (const [index, letter] of ["d", "e"].entries()) {
      await library.putFile(letter.repeat(64), "texts-0", new Uint8Array([1]));
      await library.saveVersion({ ...known, focuses: undefined, fingerprint: letter.repeat(64), files: [{ name: "texts-0", size: 1 }], filesDate: 5 + index });
    }
    const real = library.parts.bind(library);
    library.parts = async () => (await real()).map((part) => ({ ...part, size: part.fingerprint[0] === "e" ? LIBRARY_LIMIT : part.size }));
    const removed = await tidyLibrary(library, inUse, Date.now() + 2 * DAY);
    assert.deepEqual(removed.map((version) => version.fingerprint), [known.fingerprint]);
    const left = (await real()).filter((part) => [known.fingerprint, fingerprint].includes(part.fingerprint)).map((part) => part.name);
    assert.deepEqual(left, ["icons-0"]);
    // Packed by another browser they would be in other places.
    library.parts = real;
    const bytes = webpOf("n");
    const hash = Buffer.from(await crypto.subtle.digest("SHA-256", bytes)).toString("hex");
    await assert.rejects(acceptFile(library, HOST, new UploadMeter(), fingerprint, "icons-0", bytes, hash, new Set([placeOf(HOST.guildId, fingerprint)])), { status: 410 });
    // Once the map is gone, so are they.
    await store.relabel({ ...saved, removedAt: 1 });
    await tidyMaps(store);
    assert.deepEqual(await store.stored(), []);
    await tidyLibrary(library, await store.iconsInUse(), Date.now() + 2 * DAY);
    assert.deepEqual((await real()).filter((part) => part.fingerprint === fingerprint), []);
  }));
