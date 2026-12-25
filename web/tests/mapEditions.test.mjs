// Run from web\:  node --test tests/mapEditions.test.mjs
// The built-in maps, made again from the mod library: which one players get,
// what the server takes, and that reservations can't break (2026-12-26).
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { makeTrees } from "../src/lib/customMaps/makeTrees.ts";
import { saveMap } from "../src/lib/customMaps/saveMap.ts";
import { acceptPart, mapsFor, retireMap, tidyMaps } from "../src/lib/customMaps/savedMapRequests.ts";
import { LocalShelf, SavedMapStore } from "../src/lib/customMaps/savedMapStore.ts";
import { acceptEdition, checkMaker, Leases, liveEdition, liveIds, statesOf, undoEdition } from "../src/lib/mapEditions/editions.ts";
import { BUILT_IN, onlyNations, sourcesOf } from "../src/lib/mapEditions/editionTypes.ts";
import { buildCustomMap, openMapSource, startOf } from "../src/lib/mapReader/customMap.ts";
import { openFocusSource } from "../src/lib/mapReader/focusTexts.ts";
import { GameFiles } from "../src/lib/mapReader/gameFiles.ts";
import { setBlocked, UploadMeter } from "../src/lib/modLibrary/libraryRequests.ts";
import { LocalLibraryStore } from "../src/lib/modLibrary/libraryStore.ts";
import { liveCopy } from "../src/lib/modLibrary/libraryTypes.ts";
import { NV_TAG_ALIASES, TFR_TAG_ALIASES } from "../src/data/tagAliases.ts";
import { baseGame } from "./support/fakeGame.mjs";
import { pictureTools, putInLibrary, webpOf } from "./support/libraryCopies.mjs";

const DAY = 24 * 60 * 60 * 1000;
const MAP = "vanilla_1936";
const owner = { id: "1", name: "Niko", guildId: "10", isOwner: true, doubt: null };
const host = { id: "2", name: "Host", guildId: "20", isOwner: false, doubt: null };

const TREE = "focus_tree = { id = generic default = yes focus = { id = GEN_army x = 0 y = 0 cost = 5 completion_reward = { add_stability = 0.1 } } }";
const game = (stability = "") => baseGame({ "common/national_focus/generic.txt": TREE, "history/general/note.txt": stability });

/** As the map came with the site: without CCC, which the game has, and with
 * ZZZ, which it doesn't. */
const names = { AAA: "Alpha", BBB: "Beta", DDD: "Delta", ZZZ: "Zeta" };
const shippedNation = (tag, leader) => ({
  name: names[tag], tag, flagUrl: `/assets/flags/${tag}.png`, leader: { name: leader, portraitUrl: `/assets/portraits/${tag}.png` },
  ideology: { name: "Non-Aligned", rulingPartyShare: 60, breakdown: {} }, stability: 50, warSupport: 50, nationalSpirits: [],
  industry: { civilianFactories: 1, militaryFactories: 1, navalDockyards: 0 }, resources: {}, armedForces: { divisions: 0, fieldManpower: 0, totalWarships: 0, totalAircraft: 0 },
});
const shipped = { nations: { AAA: shippedNation("AAA", "AAA_boss"), BBB: shippedNation("BBB", "BBB_boss"), DDD: shippedNation("DDD", "Old Delta"), ZZZ: shippedNation("ZZZ", "Old Zeta") } };
const facts = { label: "Vanilla 1936", names, shipped };

async function world(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "editions-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const store = new SavedMapStore(new LocalShelf(path.join(root, "maps")));
  const library = new LocalLibraryStore(path.join(root, "mods"));
  /** What a host's browser does, from the library's copy to sending it. */
  const make = async (user, { version, folder }, { change = (map) => map, facts: about = facts, now = Date.now(), madeFrom } = {}) => {
    const files = await GameFiles.open(folder, []);
    const source = await openMapSource(files);
    const map = change(onlyNations(await buildCustomMap(source, null), names));
    const trees = await makeTrees(source, await openFocusSource(files, true), null, startOf(source), pictureTools());
    const reader = { trees: async () => ({ trees, without: [] }), treeFiles: (places) => trees.finish(places), picture: async () => new Blob([webpOf("m", 64)]) };
    let saved = null;
    globalThis.fetch = async (address, { body }) => {
      const bytes = new Uint8Array(await body.arrayBuffer());
      const [, id, part] = /^\/api\/custom-maps\/(\w+)\/([\w-]+)$/.exec(address) ?? [];
      try {
        if (id) return Response.json(await acceptPart(store, user, new UploadMeter(), id, part, bytes));
        assert.equal(address, `/api/map-editions/${MAP}`);
        saved = await acceptEdition(store, library, user, MAP, about, bytes, now);
        return Response.json({ ok: true });
      } catch (error) {
        if (!error.status) throw error;
        return Response.json({ error: error.message }, { status: error.status });
      }
    };
    const nations = Object.keys(map.nations).map((tag) => ({ tag, name: "A name of the host's own", playable: true, major: false }));
    await saveMap(reader, map, "Any name", nations, "1 January 1936", () => {}, { edition: { map: MAP, madeFrom: madeFrom ?? sourcesOf(MAP, () => version).madeFrom } });
    return saved;
  };
  const state = async (leases = new Leases()) => statesOf(await store.all(), await library.versions(), leases).find(({ map }) => map === MAP);
  const live = async () => liveEdition(MAP, await store.all(), await library.versions());
  const add = async (folder, liveAt) => (await putInLibrary(library, [folder], { more: { liveAt } }))[0];
  return { store, library, make, state, live, add };
}

test("an updated map keeps its nations and their names", async (t) => {
  const { store, library, make, state, add } = await world(t);
  assert.equal((await state()).state, "lacking", "nothing in the library yet");
  const copy = await add(game(), 1);
  assert.deepEqual(await state(), { map: MAP, state: "old", made: null, maker: null });
  const saved = await make(host, copy);
  const { nations, capitals, trees, gone } = await store.scenario(saved.id);
  assert.deepEqual(Object.values(nations).map(({ tag, name }) => [tag, name]), Object.entries(names), "what players reserve by");
  assert.equal(nations.AAA.industry.civilianFactories, 4, "from the library's copy");
  assert.equal(nations.AAA.leader.name, "King Alf");
  assert.deepEqual(nations.ZZZ, shipped.nations.ZZZ, "gone from the game: as it was");
  assert.deepEqual([saved.edition.gone, gone], [["Zeta"], ["ZZZ"]], "for the Mods page, and for presets and new games");
  assert.equal(capitals, undefined, "the site knows where they are");
  assert.deepEqual(Object.keys(trees.places).sort(), ["AAA", "BBB", "DDD"]);
  assert.equal(JSON.parse(gunzipSync(await store.tree(saved, trees.places.AAA)).toString()).focuses[0].id, "GEN_army");
  assert.equal(await store.file(saved.id, "map"), null, "the borders are the site's own");

  assert.deepEqual(liveIds(await store.all(), await library.versions()), { [MAP]: saved.id });
  const { state: now, made } = await state();
  assert.deepEqual([now, made.by, made.gone], ["current", "Host", ["Zeta"]]);
  // It is no host's own map.
  const staff = { id: host.id, guildId: host.guildId, isStaff: true };
  assert.deepEqual(await mapsFor(store, staff, [host.guildId]), []);
  await assert.rejects(retireMap(store, staff, saved.id), { status: 404 });
});

test("a nation keeps its leader when the mod names none", async (t) => {
  const { store, make, add } = await world(t);
  const copy = await add(game(), 1);
  const saved = await make(host, copy, { change: (map) => ({ ...map, nations: { ...map.nations, DDD: { ...map.nations.DDD, leaderName: "", portrait: null } } }) });
  assert.deepEqual((await store.scenario(saved.id)).nations.DDD.leader, shipped.nations.DDD.leader);
});

test("only a known server's host sends one, made from what the library has now", async (t) => {
  const { store, library, make, add } = await world(t);
  const copy = await add(game(), 1);
  await assert.rejects(make({ ...host, doubt: "Club is a small server (12 members)." }, copy), /Club is a small server/);
  await assert.rejects(make(host, copy, { madeFrom: ["1", "x", "y"] }), /updated in the meantime/);
  await setBlocked(library, host, true);
  await assert.rejects(make(host, copy), /can't update maps any more/);
  assert.deepEqual(await store.all(), []);
  await setBlocked(library, host, false);
  assert.ok(await make(host, copy));
});

test("a page that was open for a while can't undo what happened since", async (t) => {
  const { store, library, make, add } = await world(t);
  const may = (user) => checkMaker(store, library, user, MAP);
  await assert.rejects(may(host), /doesn't have all mods/);
  const copy = await add(game(), 1);
  await may(host);
  await make(host, copy);
  await assert.rejects(may(host), /up to date already/);
  await assert.rejects(make(host, copy), /up to date already/);
  await undoEdition(store, MAP, await library.versions());
  await assert.rejects(may(host), /owner took this update of the map back/);
  await assert.rejects(make(host, copy), /owner took this update of the map back/);
  await may(owner);
  assert.ok(await make(owner, copy), "the owner can change their mind");
});

test("a map that would change a lot is the owner's to send", async (t) => {
  const { make, add } = await world(t);
  const copy = await add(game(), 1);
  const led = (map) => ({ ...map, nations: Object.fromEntries(Object.entries(map.nations).map(([tag, nation]) => [tag, { ...nation, leaderName: "Someone else" }])) });
  await assert.rejects(make(host, copy, { change: led }), /3 nations have another leader.*owner/);
  const few = (map) => ({ ...map, nations: { AAA: map.nations.AAA } });
  await assert.rejects(make(host, copy, { change: few }), /nations are missing/);
  assert.ok(await make(owner, copy, { change: led }));
});

test("taking an update back takes its map along", async (t) => {
  const { store, library, make, state, live, add } = await world(t);
  const first = await make(host, await add(game(), 1), { now: 1000 });
  const changed = await add(game("AAA = { set_stability = 0.9 }"), 2);
  assert.equal((await state()).state, "old", "the library has something newer");
  assert.equal((await live()).id, first.id, "until then the last one stays");
  const second = await make(host, changed, { now: 2000 });
  assert.equal((await live()).id, second.id);

  // The owner takes the mod's update back: no new map needed.
  const versions = await library.versions();
  const undone = liveCopy(versions, "game");
  await library.saveVersion({ ...undone, liveAt: undefined, declinedAt: 3 });
  assert.equal((await live()).id, first.id);
  assert.equal((await state()).state, "current");
  // Also once its files went to make room.
  await library.saveVersion({ ...undone, liveAt: undefined, declinedAt: 3, files: [], focuses: { ...undone.focuses, files: [] } });
  assert.equal((await live()).id, first.id);
  await library.saveVersion(undone);
  assert.equal((await live()).id, second.id);

  // The owner takes only the map back: nobody makes the same one again.
  await undoEdition(store, MAP, await library.versions());
  assert.equal((await live()).id, first.id);
  assert.equal((await state()).state, "kept");
  await undoEdition(store, MAP, await library.versions());
  assert.equal(await live(), null, "as it came with the site");
  await assert.rejects(async () => undoEdition(store, MAP, await library.versions()), { status: 404 });
});

test("older editions go, but not those a page may still show", async (t) => {
  const { store, make, add } = await world(t);
  const first = await make(host, await add(game(), 1), { now: 1 });
  const like = async (letter, more) => {
    const saved = { ...first, id: letter.repeat(32), ...more };
    await store.save(saved, { nations: {} });
    return saved.id;
  };
  const left = async () => (await store.all()).map(({ id }) => id[0]).sort().join("");
  await store.remove(first.id);
  for (const [index, letter] of [..."abcde"].entries()) await like(letter, { addedAt: (index + 1) * DAY });
  const none = async () => [];
  await tidyMaps(store, none, 5 * DAY);
  assert.equal(await left(), "abcde", "b was only replaced two days ago");
  await tidyMaps(store, none, 5.5 * DAY);
  assert.equal(await left(), "bcde");
  await tidyMaps(store, async () => ["b".repeat(32)], 99 * DAY);
  assert.equal(await left(), "bcde", "what players see stays, however old");

  // Taken back one after the other: those that weren't are what is left to go back to.
  for (const letter of "cde") await like(letter, { addedAt: 9 * DAY, removedAt: 10 * DAY });
  await tidyMaps(store, none, 99 * DAY);
  assert.equal((await left()).length, 2);
  assert.match(await left(), /^b/);
});

test("players don't notice when the storage is slow or used up", async (t) => {
  const { store: { shelf }, make, add } = await world(t);
  const saved = await make(host, await add(game(), 1));
  let asked = 0;
  let list = (prefix) => shelf.list(prefix);
  const store = new SavedMapStore({ put: (...file) => shelf.put(...file), get: (key) => shelf.get(key), remove: (key) => shelf.remove(key), list: (prefix) => (asked++, list(prefix)) });
  const HOUR = DAY / 24;
  assert.equal((await store.find(saved.id, 0)).id, saved.id);

  list = () => new Promise(() => {});
  assert.equal((await store.find(saved.id, HOUR)).id, saved.id, "nobody waits for a storage that hangs");

  const other = new SavedMapStore({ get: (key) => shelf.get(key), list: (prefix) => (asked++, list(prefix)) });
  list = (prefix) => shelf.list(prefix);
  await other.all(0);
  list = async () => { throw new Error("used up"); };
  t.mock.method(console, "error", () => {});
  asked = 0;
  for (let i = 0; i < 20; i++) {
    assert.equal((await other.find(saved.id, HOUR + i)).id, saved.id);
    await new Promise(setImmediate);
  }
  assert.equal(asked, 1, "and it isn't asked again for every player");
  await assert.rejects(other.allNow(HOUR), /used up/, "nothing is tidied up on old knowledge");
});

test("a map saved while the list is being read stays on it", async (t) => {
  const { store: { shelf }, make, add } = await world(t);
  const saved = await make(host, await add(game(), 1));
  let finish = null;
  const store = new SavedMapStore({
    put: async () => {}, get: (key) => shelf.get(key),
    list: async (prefix) => {
      const found = await shelf.list(prefix);
      if (finish) await new Promise((resolve) => (finish = resolve));
      return found;
    },
  });
  await store.all(0);
  finish = () => {};
  await store.all(DAY);
  const id = "f".repeat(32);
  await store.relabel({ ...saved, id });
  while (finish.length === 0) await new Promise(setImmediate);
  finish();
  await new Promise(setImmediate);
  assert.deepEqual((await store.all(DAY)).map((map) => map.id).sort(), [saved.id, id].sort());
});

test("one person at a time makes a map", () => {
  const leases = new Leases();
  assert.equal(leases.take(MAP, host, 0), null);
  assert.equal(leases.take(MAP, { id: "3", name: "Another" }, 1), "Host");
  assert.equal(leases.take(MAP, host, 2), null, "the same one may start again");
  assert.equal(leases.holder(MAP, 3), "Host");
  assert.equal(leases.take(MAP, owner, 4), null, "some maps only the owner can send");
  leases.drop(MAP, host);
  assert.equal(leases.holder(MAP, 5), "Niko", "the one before is only done with their own");
  assert.equal(leases.take(MAP, host, DAY), null, "whoever closed the page holds nobody up");
  leases.drop(MAP, host);
  assert.equal(leases.holder(MAP, DAY), null);
});

test("the fixed names are those on the site's outlines", async () => {
  const read = async (file) => JSON.parse(await fs.readFile(new URL(file, import.meta.url), "utf8"));
  const all = await read("../src/data/nationNames.json");
  assert.deepEqual(Object.keys(all).sort(), [...BUILT_IN].sort());
  const land = { vanilla_1936: "vanilla", road_to_56_tk: "road_to_56", modern_md: "modern", modern_nv: "modern", modern_tfr: "modern" };
  const aliases = { modern_nv: NV_TAG_ALIASES, modern_tfr: TFR_TAG_ALIASES };
  for (const map of BUILT_IN) {
    const { features } = await read(`../public/maps/${land[map] ?? map}.geojson`);
    const drawn = new Map(features.filter(({ properties }) => properties.name !== "Void").map(({ properties }) => [aliases[map]?.[properties.tag] ?? properties.tag, properties.name]));
    assert.deepEqual(new Map(Object.entries(all[map])), new Map([...drawn].sort(([a], [b]) => (a < b ? -1 : 1))), map);
  }
});
