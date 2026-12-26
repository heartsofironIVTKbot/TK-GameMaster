// Run from web\:  node --test tests/customMaps.test.mjs
// Finished maps: names nobody can mix up, what the server accepts and keeps,
// and what a game played on one carries (2026-12-23).
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { gunzipSync, gzipSync } from "node:zlib";
import { canonicalName, nationMatchKeys } from "../src/data/nationMatching.ts";
import { choiceOf, finishMap, packPictures, suggestNations, withChoices, withGameColors } from "../src/lib/customMaps/finishMap.ts";
import { canPlayCustomMaps, drawnMap, nationLists, readGameMap, slotOnMap } from "../src/lib/customMaps/gameMap.ts";
import { openSaved } from "../src/lib/customMaps/openSaved.ts";
import { nameClashes, nameProblem, uniqueNames } from "../src/lib/customMaps/nationNames.ts";
import { copiesOf, newerMods, forGame, mapAddress, MAX_NATIONS, pictureAddress, shownPicture } from "../src/lib/customMaps/savedMap.ts";
import { acceptMap, acceptPart, changeMap, mapsFor, retireMap, tidyMaps } from "../src/lib/customMaps/savedMapRequests.ts";
import { LocalShelf, SavedMapStore } from "../src/lib/customMaps/savedMapStore.ts";
import { buildCustomMap, openMapSource } from "../src/lib/mapReader/customMap.ts";
import { GameFiles } from "../src/lib/mapReader/gameFiles.ts";
import { ByteCache } from "../src/lib/modLibrary/byteCache.ts";
import { UploadMeter } from "../src/lib/modLibrary/libraryRequests.ts";
import { baseGame } from "./support/fakeGame.mjs";

const DAY = 24 * 60 * 60 * 1000;
const HOST = { id: "1", name: "Niko", guildId: "10" };
const OTHER = { id: "2", name: "Someone", guildId: "20" };
const here = (person, isStaff = false) => ({ ...person, isStaff });
const ID = "ab".repeat(16);
/** Only asked for the icons of focus trees; customMapTrees.test.mjs has some. */
const LIBRARY = { versions: async () => [] };

const webp = (size) => {
  const bytes = new Uint8Array(size);
  bytes.set(Buffer.from("RIFF"), 0);
  bytes.set(Buffer.from("WEBP"), 8);
  return bytes;
};

const map = await buildCustomMap(await openMapSource(await GameFiles.open(baseGame(), [])), null);

/** The map as a browser would send it. */
async function finished(change = () => {}, id = ID) {
  const { files, places } = await packPictures(map, async () => new Blob([webp(64)]));
  const about = {
    id, name: " Germany won ", date: map.date, mods: map.mods, nations: suggestNations(map),
    pictures: [...files].map(([name, blob]) => ({ name, size: blob.size })),
  };
  const sent = structuredClone({ about, ...finishMap(map, about, places) });
  change(sent);
  return { sent, files, body: new Uint8Array(gzipSync(JSON.stringify(sent))) };
}

async function withStore(work) {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "maps-"));
  try {
    const asked = [];
    const shelf = new LocalShelf(folder);
    const counted = { put: (...a) => shelf.put(...a), remove: (...a) => shelf.remove(...a), list: (...a) => (asked.push("list"), shelf.list(...a)), get: (key) => (asked.push(key), shelf.get(key)) };
    await work(new SavedMapStore(counted), { shelf, asked, reopen: () => new SavedMapStore(counted) });
  } finally {
    await fs.rm(folder, { recursive: true, force: true });
  }
}

async function save(store, { files, body }, person = HOST, now = Date.now(), id = ID) {
  for (const [name, blob] of files) await acceptPart(store, person, new UploadMeter(), id, name, new Uint8Array(await blob.arrayBuffer()));
  return acceptMap(store, LIBRARY, person, body, now);
}

test("names that could be mistaken for each other get their tag", () => {
  const names = uniqueNames([
    { tag: "GER", name: "Greater German Reich" }, { tag: "DDR", name: "Germany" }, { tag: "FRA", name: "France" },
    { tag: "VIC", name: "French Republic" }, { tag: "ZZA", name: "Free_City*" }, { tag: "ZZB", name: "Filler land" }, { tag: "ZZC", name: "  " },
  ]);
  assert.equal(names.get("GER"), "Greater German Reich", "a name of its own stays");
  assert.equal(names.get("DDR"), "Germany (DDR)");
  assert.equal(names.get("ZZA"), "Free City");
  assert.doesNotMatch(names.get("ZZB"), /^Filler/);
  assert.equal(names.get("ZZC"), "ZZC");
  const nations = [...names].map(([tag, name]) => ({ tag, name }));
  assert.deepEqual(nameClashes(nations), []);
  // What the site does everywhere: look a reservation up by its name.
  for (const { tag, name } of nations) {
    const holders = nations.filter((nation) => nationMatchKeys(nation.tag, nation.name, nation.name).has(canonicalName(name)));
    assert.deepEqual(holders.map((nation) => nation.tag), [tag]);
  }
});

test("the host starts with every nation playable and the strongest as majors", () => {
  const nations = suggestNations(map);
  const drawn = map.map.features.filter((feature) => feature.properties.slot_key !== null).map((feature) => feature.properties.tag);
  assert.deepEqual(nations.map((nation) => nation.tag).sort(), drawn.sort());
  assert.ok(nations.every((nation) => nation.playable));
  assert.equal(nations.filter((nation) => nation.major).length, Math.min(7, nations.length));
});

test("a colour the host picked is on the map players get, and only that one is kept", () =>
  withStore(async (store) => {
    const own = new Map(map.map.features.map(({ properties }) => [properties.tag, properties.color]));
    const paint = (sent, color) => { sent.about.nations[0].color = color; };
    const { tag } = suggestNations(map)[0];
    const colored = { ...map, map: finishMap(map, { id: ID, nations: suggestNations(map).map((nation) => (nation.tag === tag ? { ...nation, color: "#30437E" } : nation)) }, new Map()).map };
    const now = new Map(colored.map.features.map(({ properties }) => [properties.tag, properties.color]));
    assert.equal(now.get(tag), "#30437E");
    assert.deepEqual(colored.map.features.filter(({ properties }) => properties.painted).map(({ properties }) => properties.tag), [tag], "drawn exactly like that");
    for (const [other, color] of own) if (other !== tag) assert.equal(now.get(other), color, "the others keep the game's own");

    await save(store, await finished((sent) => paint(sent, "#30437E")));
    const [listed] = await mapsFor(store, here(HOST), []);
    assert.deepEqual(listed.nations.filter((nation) => "color" in nation).map((nation) => [nation.tag, nation.color]), [[tag, "#30437E"]], "making it again starts from these");
    const kept = JSON.parse(gunzipSync(await store.file(ID, "map")).toString());
    assert.deepEqual(kept.features.filter(({ properties }) => properties.painted).map(({ properties }) => properties.tag), [tag]);
    await assert.rejects(save(store, await finished((sent) => paint(sent, "red; }"), "cd".repeat(16)), HOST, Date.now(), "cd".repeat(16)), /color/);
  }));

test("the water the host picked is saved, listed and drawn", () =>
  withStore(async (store) => {
    assert.equal(finishMap(map, { id: ID, nations: suggestNations(map), water: "#1B3A5C" }, new Map()).map.water, "#1B3A5C");
    await save(store, await finished((sent) => { sent.about.water = "#1B3A5C"; }));
    assert.equal((await mapsFor(store, here(HOST), []))[0].water, "#1B3A5C", "making it again starts from it");
    assert.equal(JSON.parse(gunzipSync(await store.file(ID, "map")).toString()).water, "#1B3A5C");
    const other = "cd".repeat(16);
    await assert.rejects(save(store, await finished((sent) => { sent.about.water = "url(//x)"; }, other), HOST, Date.now(), other), /color/);
    await save(store, await finished((sent) => { sent.map.water = "#FFFFFF"; }, other), HOST, Date.now(), other);
    const plain = JSON.parse(gunzipSync(await store.file(other, "map")).toString());
    assert.ok(!("water" in plain) && plain.features.every(({ properties }) => !("painted" in properties)), "a map without colours is what it always was");
  }));

test("a map is saved, and players get exactly what was on the host's screen", () =>
  withStore(async (store, { asked, reopen }) => {
    const made = await finished();
    const saved = await save(store, made);
    assert.equal(saved.name, "Germany won");
    assert.deepEqual(saved.addedBy, HOST);
    const fresh = reopen();
    assert.deepEqual(await fresh.find(ID), saved);
    const read = async (name) => JSON.parse(gunzipSync(await fresh.file(ID, name)).toString());
    assert.deepEqual(await read("map"), made.sent.map);
    assert.deepEqual(await read("nations"), made.sent.scenario);
    for (const { name, slot_key: slot } of made.sent.map.features.map((feature) => feature.properties)) if (slot !== null) assert.equal(slot, name);

    const flag = Object.values(made.sent.scenario.nations).map((nation) => nation.flagUrl).find(Boolean);
    const place = flag.slice(pictureAddress(ID, "").length);
    assert.equal((await fresh.picture(saved, place)).length, 64);
    for (const wrong of ["pictures-0:0:99999999", "pictures-1:0:10", "../x", "pictures-0:0:0"]) assert.equal(await fresh.picture(saved, wrong), null, wrong);

    const flags = await fresh.flags(ID);
    assert.deepEqual(flags, Object.fromEntries(Object.entries(made.sent.scenario.nations).map(([tag, nation]) => [tag, shownPicture(nation.flagUrl)])), "from where Cloudflare keeps them");
    assert.deepEqual(await fresh.flags("cd".repeat(16)), {}, "a map that is gone has no flags");

    asked.length = 0;
    for (let player = 0; player < 50; player += 1) {
      await fresh.flags(ID);
      await fresh.find(ID);
      await fresh.file(ID, "map");
      await fresh.picture(saved, place);
      await fresh.find("cd".repeat(16));
    }
    assert.deepEqual(asked, [], "fifty players cost no storage reads, nor do made-up maps");
  }));

test("a saved map can't be replaced", () =>
  withStore(async (store) => {
    const made = await finished();
    await save(store, made);
    await assert.rejects(acceptMap(store, LIBRARY, OTHER, made.body), { status: 409 });
    await assert.rejects(acceptPart(store, OTHER, new UploadMeter(), ID, "pictures-0", webp(20)), { status: 409 });
  }));

test("only sound maps are taken", () =>
  withStore(async (store) => {
    const refused = async (what, change, message) => {
      const { files, body } = await finished(change);
      for (const [name, blob] of files) await acceptPart(store, HOST, new UploadMeter(), ID, name, new Uint8Array(await blob.arrayBuffer()));
      await assert.rejects(acceptMap(store, LIBRARY, HOST, body), (error) => error.status === 400 && message.test(error.message), what);
    };
    const first = (sent) => Object.values(sent.scenario.nations)[0];
    await refused("a picture from elsewhere", (sent) => (first(sent).flagUrl = "https://example.com/x.png"), /picture/);
    await refused("a script as a picture", (sent) => (first(sent).leader.portraitUrl = "javascript:alert(1)"), /picture/);
    await refused("a strange color", (sent) => (sent.map.features[0].properties.color = "url(#x)"), /color/);
    await refused("no name", (sent) => (sent.about.name = "  "), /name/);
    await refused("nobody to play", (sent) => sent.about.nations.forEach((nation) => (nation.playable = false)), /playable/);
    await refused("a name twice", (sent) => (sent.about.nations[1].name = sent.about.nations[0].name), /name/);
    await refused("a co-op's name", (sent) => (sent.about.nations[0].name = "France_coop"), /GameMaster keeps/);
    await refused("a nation that isn't drawn", (sent) => sent.about.nations.push({ tag: "XYZ", name: "Nowhere", playable: true, major: false }), /damaged|drawn/);
    await refused("a drawing with holes in it", (sent) => (sent.map.features[0].geometry.coordinates = [[[["a", 1]]]]), /damaged/);
    await refused("a world without a size", (sent) => (sent.map.world_bounds = [0, 0, 0, 512]), /damaged/);
    await refused("a resource in a strange color", (sent) => (Object.values(sent.scenario.resources)[0].color = "red;"), /color/);
    await refused("too many nations", (sent) => (sent.about.nations = Array.from({ length: MAX_NATIONS + 1 }, (_, n) => ({ tag: `A${n}`, name: `N${n}`, playable: true }))), /damaged/);
    await assert.rejects(acceptMap(store, LIBRARY, HOST, new Uint8Array([1, 2, 3])), { status: 400 });
    assert.deepEqual(await store.all(), []);
  }));

test("unknown fields and missing pictures", () =>
  withStore(async (store) => {
    const extra = await finished((sent) => {
      sent.scenario.nations[Object.keys(sent.scenario.nations)[0]].html = "<script>";
      sent.scenario.__proto__ = {};
    });
    await save(store, extra);
    assert.doesNotMatch(gunzipSync(await store.file(ID, "nations")).toString(), /html|<script/);
    const other = await finished(() => {}, "cd".repeat(16));
    await assert.rejects(acceptMap(store, LIBRARY, HOST, other.body), { status: 409 }, "its pictures never arrived");
  }));

test("who sees and removes a map", () =>
  withStore(async (store) => {
    await save(store, await finished());
    const seen = async (person, guilds) => (await mapsFor(store, here(person), guilds)).map((entry) => [entry.name, entry.removable]);
    assert.deepEqual(await seen(HOST, []), [["Germany won", true]]);
    assert.deepEqual(await seen(OTHER, ["10"]), [["Germany won", false]]);
    assert.deepEqual(await seen(OTHER, ["20"]), []);
    assert.equal("guildId" in (await mapsFor(store, here(HOST), []))[0], false);
    await assert.rejects(retireMap(store, here(OTHER, true), ID), { status: 403 }, "staff of another server");
    await assert.rejects(retireMap(store, here({ ...OTHER, guildId: "10" }), ID), { status: 403 });
    await retireMap(store, here({ ...OTHER, guildId: "10" }, true), ID);
    assert.deepEqual(await seen(HOST, ["10"]), []);
    assert.ok(await store.file(ID, "map"), "games played on it still have it");
  }));

test("a map of the first day can be made again once a mod has an update", () =>
  withStore(async (store) => {
    const print = (digit) => digit.repeat(64);
    const mod = (key, digit, trees) => ({ key, isGame: key === "game", versions: [{ fingerprint: print(digit), files: [], ...(trees && { focuses: { fingerprint: print(trees), files: [] } }) }] });
    const [game, main, other] = [mod("game", "a", "b"), mod("820260968", "c", "d"), mod("1", "e")];
    const recipe = { mods: ["820260968"], copies: copiesOf([game, main].map((entry) => entry.versions[0])) };
    await save(store, await finished((sent) => Object.assign(sent.about, { recipe })));
    const [listed] = await mapsFor(store, here(HOST), []);
    assert.deepEqual(listed.recipe, recipe);
    assert.equal(newerMods(listed, [game, other, main]), null, "nothing newer");
    const newer = mod("820260968", "f", "d");
    assert.deepEqual(newerMods(listed, [game, other, newer]), [game, newer], "without the mods it doesn't use");
    assert.deepEqual(newerMods(listed, [game, mod("820260968", "c", "9")]).length, 2, "only its focus trees are newer");
    assert.equal(newerMods(listed, [game, other]), null, "its mod is no longer there");
    assert.equal(newerMods({}, [game, newer]), null, "made from a save");
    for (const wrong of [{ mods: "820260968", copies: [] }, { mods: [], copies: ["../x"] }, { mods: [], copies: [7] }]) {
      const { body } = await finished((sent) => Object.assign(sent.about, { recipe: wrong }), "ef".repeat(16));
      await assert.rejects(acceptMap(store, LIBRARY, HOST, body), { status: 400 });
    }
  }));

test("a name the host picks can't be mistaken for another nation's", () => {
  const nations = [{ tag: "GER", name: "German Reich" }, { tag: "FRA", name: "France" }, { tag: "XYZ", name: "Osterland" }];
  const problem = (tag, name) => nameProblem(tag, name, nations);
  for (const [tag, name] of [["GER", "Germany"], ["FRA", "Vichy France"], ["XYZ", "Österreich"], ["GER", "Kaiser's Reich (1914)"]]) assert.equal(problem(tag, name), null, name);
  assert.match(problem("FRA", "Germany"), /German Reich/, "the same nation by another name");
  assert.match(problem("FRA", "german empire"), /German Reich/);
  assert.match(problem("XYZ", "France"), /France/);
  assert.match(nameProblem("FRA", "Osterland", [{ tag: "GER", name: "Bavaria" }, ...nations.slice(2)]), /Osterland/);
  assert.match(nameProblem("FRA", "Germany", [{ tag: "GER", name: "Bavaria" }]), /Bavaria/, "the site still knows its tag as Germany");
  for (const wrong of ["", "x".repeat(61), "**Bold**", "@everyone", "Two  spaces", "Filler nation", "Россия", "<#123>"]) assert.ok(problem("XYZ", wrong), wrong);
  for (const name of uniqueNames([{ tag: "AAA", name: "Filler land" }, { tag: "BBB", name: `${"x".repeat(49)}😀` }, { tag: "CCC", name: "A_b*c" }]).values()) {
    assert.equal(nameProblem("ZZZ", name, []), null, "names the site makes itself always pass");
  }
});

test("what the host decided is kept when the map is made again", () => {
  const game = suggestNations(map);
  const [first, second] = game;
  const chosen = new Map([[first.tag, { playable: false, major: false, name: "Atlantis", color: "#112233" }], [second.tag, { playable: true, major: true, name: second.name }]]);
  const now = withChoices(game, chosen);
  assert.deepEqual(now[0], { ...first, playable: false, major: false, name: "Atlantis", gameName: first.name, color: "#112233" });
  assert.ok(!("gameName" in now[1]), "the game's own name is no choice");
  assert.deepEqual(now.slice(2), game.slice(2));
  assert.deepEqual(withChoices(game, new Map(now.map((nation) => [nation.tag, choiceOf(nation)]))), now, "and once more");
  const taken = withChoices(game, new Map([[first.tag, { playable: true, major: false, name: second.name }]]));
  assert.deepEqual([taken[0].name, "gameName" in taken[0]], [first.name, false], "the mod has a nation of that name by now");
});

const NEW = "cd".repeat(16);
const asked = (saved, change = () => {}) => {
  const sent = structuredClone({ name: saved.name, water: saved.water ?? null, nations: saved.nations });
  change(sent);
  return sent;
};
const opened = async (store, id, name) => JSON.parse(await store.text(id, name));

test("changing a saved map makes a copy that takes its place", () =>
  withStore(async (store, { reopen }) => {
    const recipe = { mods: ["820260968"], copies: ["a".repeat(64)] };
    const old = await save(store, await finished((sent) => Object.assign(sent.about, { recipe })));
    const [before, contents] = [await opened(store, ID, "map"), await opened(store, ID, "nations")];
    const [{ tag, name: gameName }, other] = old.nations;
    const own = before.features.find((entry) => entry.properties.tag === tag).properties.color;

    const { saved, older } = await changeMap(store, here(HOST), [], ID, asked(old, (sent) => {
      sent.name = "Atlantis rises";
      sent.water = "#1B3A5C";
      Object.assign(sent.nations[0], { name: "Atlantis", color: "#30437E" });
      sent.nations[1].playable = false;
    }), NEW, 5);
    assert.equal(older, "replaced");
    assert.deepEqual((await mapsFor(store, here(HOST), [])).map((entry) => [entry.id, entry.name]), [[NEW, "Atlantis rises"]]);
    assert.deepEqual(saved.nations[0], { ...old.nations[0], name: "Atlantis", gameName, color: "#30437E", gameColor: own });
    assert.deepEqual([saved.recipe, saved.date, saved.partsOf, saved.nations[1].major], [recipe, old.date, ID, false]);

    const [drawn, now] = [await opened(store, NEW, "map"), await opened(store, NEW, "nations")];
    const feature = drawn.features.find((entry) => entry.properties.tag === tag).properties;
    assert.deepEqual([feature.name, feature.slot_key, feature.color, feature.painted, drawn.water], ["Atlantis", "Atlantis", "#30437E", true, "#1B3A5C"]);
    assert.deepEqual(drawn.features.map((entry) => entry.geometry), before.features.map((entry) => entry.geometry));
    assert.deepEqual([await opened(store, ID, "map"), await opened(store, ID, "nations")], [before, contents], "games on the older one don't notice");

    const fresh = reopen();
    const flag = now.nations[other.tag].flagUrl;
    assert.ok(flag.startsWith(mapAddress(NEW)));
    assert.equal((await fresh.picture(await fresh.find(NEW), flag.slice(pictureAddress(NEW, "").length))).length, 64, "the pictures are the first one's");
    assert.deepEqual([...new Set((await store.stored()).filter((file) => file.id === NEW).map((file) => file.name))].sort(), ["map", "nations"]);

    // And back: the game's own name, color and water.
    const back = "ef".repeat(16);
    const again = await changeMap(store, here(HOST), [], NEW, asked(saved, (sent) => {
      sent.water = null;
      sent.nations[0].name = gameName;
      delete sent.nations[0].color;
      sent.nations[1].playable = true;
      sent.nations[1].major = other.major;
    }), back);
    assert.equal(again.saved.partsOf, ID, "not the copy in between");
    assert.deepEqual(again.saved.nations, old.nations);
    assert.deepEqual(await opened(store, back, "map"), before);
    assert.deepEqual(JSON.parse((await store.text(back, "nations")).replaceAll(back, ID)), contents);
  }));

test("who changes a map, and what is refused", () =>
  withStore(async (store) => {
    const old = await save(store, await finished());
    const [first, second] = old.nations;
    const change = (person, guilds, edit, id = ID) => changeMap(store, person, guilds, id, asked(old, edit), NEW);
    await assert.rejects(change(here(OTHER), ["20"]), { status: 404 }, "not a map of their servers");
    await assert.rejects(change(here(HOST), [], () => {}, "9".repeat(32)), { status: 404 });
    for (const [message, edit] of [
      [/close/, (sent) => (sent.nations[0].name = second.name)],
      [/signs/, (sent) => (sent.nations[0].name = "@everyone")],
      [/keeps/, (sent) => (sent.nations[0].name = "Filler")],
      [/color/, (sent) => (sent.nations[0].color = "red;")],
      [/color/, (sent) => (sent.water = "url(//x)")],
      [/name/, (sent) => (sent.name = " ")],
      [/playable/, (sent) => sent.nations.forEach((nation) => (nation.playable = false))],
      [/list/, (sent) => sent.nations.shift()],
      [/drawn|damaged/, (sent) => sent.nations.push({ tag: "XYZ", name: "Nowhere", playable: true })],
      [/damaged/, (sent) => (sent.nations = "all")],
    ]) await assert.rejects(change(here(HOST), [], edit), (error) => error.status === 400 && message.test(error.message), String(edit));
    await assert.rejects(changeMap(store, here(HOST), [], ID, null, NEW), { status: 400 });
    assert.equal((await store.all()).length, 1, "nothing was saved");

    // Another host of that server gets a map of their own, and the older one stays.
    const { saved, older } = await change({ ...here(OTHER), guildId: "10" }, ["10"], (sent) => (sent.nations[0].gameName = "Made up"));
    assert.deepEqual([older, saved.addedBy.name, saved.nations[0].name, "gameName" in saved.nations[0]], ["stays", "Someone", first.name, false]);
    assert.equal((await mapsFor(store, here(HOST), ["10"])).length, 2);
  }));

test("a changed map stays with the hosts who had it, also when two people change it", () =>
  withStore(async (store) => {
    const old = await save(store, await finished());
    const seen = async () => (await mapsFor(store, here(OTHER), ["10"])).map((entry) => entry.id).sort();
    const elsewhere = { ...here(HOST), guildId: "20" };
    const first = await changeMap(store, elsewhere, [], ID, asked(old), NEW);
    assert.deepEqual([first.older, first.saved.addedBy], ["replaced", HOST], "its maker is looking at another server");
    assert.deepEqual(await seen(), [NEW]);
    const late = await changeMap(store, here(HOST), [], ID, asked(old), "ef".repeat(16));
    assert.equal(late.older, "gone", "from a page that was still open: nobody loses their work");
    assert.deepEqual(await seen(), [NEW, "ef".repeat(16)].sort());
  }));

test("a saved map opens for changing as it was made", () =>
  withStore(async (store) => {
    const paint = (sent) => {
      sent.about.water = "#1B3A5C";
      sent.about.nations = withGameColors(map, sent.about.nations.map((nation, index) => (index === 0 ? { ...nation, color: "#30437E" } : nation)));
      const { features } = finishMap(map, sent.about, new Map()).map;
      sent.map = { ...sent.map, features };
    };
    const saved = await save(store, await finished(paint));
    const shown = openSaved(saved, await opened(store, ID, "map"), await opened(store, ID, "nations"));
    assert.deepEqual(shown.map.features.map(({ properties }) => [properties.tag, properties.color, "painted" in properties]), map.map.features.map(({ properties }) => [properties.tag, properties.color, false]), "the game's own colours");
    assert.ok(!("water" in shown.map));
    assert.deepEqual(shown.neighbors, Object.fromEntries(saved.nations.map(({ tag }) => [tag, map.neighbors[tag]])));
    for (const { tag } of saved.nations) assert.equal(shown.nations[tag].spirits.length, map.nations[tag].spirits.length);
  }));

test("a colour is saved with the game's own, for changing it back later", () => {
  const nations = suggestNations(map).map((nation, index) => (index === 0 ? { ...nation, color: "#30437E" } : nation));
  const own = map.map.features.find(({ properties }) => properties.tag === nations[0].tag).properties.color;
  assert.deepEqual(withGameColors(map, nations), [{ ...nations[0], gameColor: own }, ...nations.slice(1)]);
});

test("tidying keeps the pictures a changed copy still shows", () =>
  withStore(async (store) => {
    const old = await save(store, await finished());
    const first = await changeMap(store, here(HOST), [], ID, asked(old), NEW);
    const last = "ef".repeat(16);
    await changeMap(store, here(HOST), [], NEW, asked(first.saved), last);
    const kept = async () => [...new Set((await store.stored()).map((file) => file.id))].sort();
    await tidyMaps(store, async () => [], Date.now() + 61 * DAY);
    assert.deepEqual(await kept(), [ID, last].sort(), "the copy in between is gone");
    const saved = await store.find(last);
    const flag = Object.values((await store.scenario(last)).nations).map((nation) => nation.flagUrl).find(Boolean);
    assert.ok(await store.picture(saved, flag.slice(pictureAddress(last, "").length)));
    await retireMap(store, here(HOST), last, Date.now() + 61 * DAY);
    await tidyMaps(store, async () => [], Date.now() + 130 * DAY);
    await tidyMaps(store, async () => [], Date.now() + 130 * DAY);
    assert.deepEqual(await kept(), [], "and with the last one, the first");
  }));

test("tidying keeps what games need", () =>
  withStore(async (store, { shelf, reopen }) => {
    await save(store, await finished());
    await shelf.put(`maps/${"cd".repeat(16)}/pictures-0`, webp(20));
    await tidyMaps(store, async () => []);
    assert.equal((await store.stored()).length, 4, "someone may still be sending these");
    await tidyMaps(store, async () => [], Date.now() + 2 * DAY);
    assert.deepEqual([...new Set((await store.stored()).map((file) => file.id))], [ID]);
    await retireMap(store, here(HOST), ID);
    await tidyMaps(store, async () => [], Date.now() + 30 * DAY);
    assert.equal((await store.stored()).length, 3);
    await tidyMaps(store, async () => [], Date.now() + 61 * DAY);
    assert.deepEqual(await store.stored(), []);
    assert.deepEqual(await reopen().all(), []);
  }));

test("the map a game carries", () =>
  withStore(async (store) => {
    const saved = await save(store, await finished((sent) => {
      sent.about.nations[0].playable = false;
    }));
    const { map: game, notPlayable } = forGame(saved);
    assert.deepEqual(notPlayable, [saved.nations[0].name]);
    assert.ok(!game.nations.includes(notPlayable[0]) && !game.majors.includes(notPlayable[0]));
    assert.deepEqual(readGameMap(JSON.stringify(game)), game);
    assert.deepEqual(readGameMap(game), game);
    for (const none of [null, undefined, "null", "", "{", {}, { ...game, id: "x" }, { ...game, tags: [] }]) assert.equal(readGameMap(none), null);

    const [tag, name] = [game.tags[0], game.nations[0]];
    assert.equal(slotOnMap(game, tag, "whatever the map calls it"), name);
    assert.equal(slotOnMap(game, null, tag), name);
    assert.equal(slotOnMap(game, null, name), name);
    assert.equal(slotOnMap(game, tag, `${name}_coop_2`), `${name}_coop_2`);
    assert.equal(slotOnMap(game, null, "_FILL_Bob"), "_FILL_Bob");
    assert.equal(slotOnMap(game, saved.nations[0].tag, saved.nations[0].name), null, "not playable");
    assert.equal(slotOnMap(game, "XYZ", "Nowhere"), null);
    const lists = nationLists(game);
    assert.deepEqual([...lists.majors, ...lists.minors].sort(), [...game.nations].sort());
    assert.deepEqual(drawnMap(game).majorTags.map((major) => game.nations[game.tags.indexOf(major)]).sort(), [...game.majors].sort());
    assert.ok(canPlayCustomMaps("1434977277115891725") && canPlayCustomMaps("341585283881631744") && !canPlayCustomMaps("999999999999999999"));
  }));

test("the memory cache stays inside its size and shares reads", async () => {
  const cache = new ByteCache(100);
  let reads = 0;
  const load = (size) => async () => ((reads += 1), new Uint8Array(size));
  await Promise.all(Array.from({ length: 10 }, () => cache.get("a", load(40))));
  assert.equal(reads, 1);
  await cache.get("b", load(40));
  await cache.get("a", load(40));
  await cache.get("c", load(40));
  assert.equal(reads, 3);
  await cache.get("a", load(40));
  assert.equal(reads, 3, "b was used the least, so it went first");
  await cache.get("b", load(40));
  assert.equal(reads, 4);
  assert.equal(await cache.get("gone", async () => null), null);
});

test("the usual majors are suggested unless they are weak", () => {
  const nation = (tag, civilianFactories) => [tag, { tag, name: `Land ${tag}`, industry: { civilianFactories, militaryFactories: 0, navalDockyards: 0 } }];
  const strong = Array.from({ length: 14 }, (_, n) => nation(`S${n + 10}`, 90 - n));
  const nations = Object.fromEntries([...strong, nation("GER", 200), nation("ITA", 80.5), nation("FRA", 3)]);
  const features = Object.keys(nations).map((tag) => ({ properties: { tag } }));
  const majors = suggestNations({ map: { features }, nations }).filter((entry) => entry.major).map((entry) => entry.tag).sort();
  assert.deepEqual(majors, ["GER", "ITA", "S10", "S11", "S12", "S13", "S14"]);
});
