// Run from web\:  node --test tests/modUpdates.test.mjs
// Mod updates by any host: what counts at once, what GameMaster's owner is
// asked about first, taking an update back, and sending only what is new (2026-12-25).
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { buildCustomMap, openMapSource } from "../src/lib/mapReader/customMap.ts";
import { openFocusSource, readMapFocuses } from "../src/lib/mapReader/focusTexts.ts";
import { dlcsOf, GameFiles } from "../src/lib/mapReader/gameFiles.ts";
import { acceptFile, acceptVersion, decideOn, placeOf, setBlocked, tidyLibrary, undoUpdate, UploadMeter } from "../src/lib/modLibrary/libraryRequests.ts";
import { isSameName, serverDoubt } from "../src/lib/modLibrary/libraryReview.ts";
import { LocalLibraryStore } from "../src/lib/modLibrary/libraryStore.ts";
import { groupVersions, idOf, inLoadOrder, liveCopy, matchSaveMods, modsBelow, printOf, requestsIn } from "../src/lib/modLibrary/libraryTypes.ts";
import { makeNews, marksOf } from "../src/lib/modLibrary/modNews.ts";
import { makePack, openPack, planPack } from "../src/lib/modLibrary/modPack.ts";
import { fetchSteamMods, findOnSteam, searchSteam } from "../src/lib/modLibrary/steamUpdates.ts";
import { needsLook, suggestParent } from "../src/lib/modLibrary/updateMod.ts";
import { baseGame, memoryFolder, tga } from "./support/fakeGame.mjs";

const BYTES = new Uint8Array([1, 2, 3]);
const DAY = 24 * 3600_000;
const NOW = 1000 * DAY;
const print = (letter) => letter.repeat(64);
/** What is in a copy, such as "b2": its map part and its trees. */
const nameOf = (version) => printOf(version)[0] + (version.focuses ? printOf(version.focuses)[0] : "");
const owner = { id: "1", name: "Owner", guildId: "10", isOwner: true, doubt: null };
const host = { id: "2", name: "Host", guildId: "20", isOwner: false, doubt: null };
const other = { id: "3", name: "Other", guildId: "30", isOwner: false, doubt: null };
const steam = (updated, more = {}) => ({ name: "Big Mod", updated, size: 500, ...more });
const refused = (status, work) => assert.rejects(work, (error) => error.status === status);

async function library(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "mod-updates-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const store = new LocalLibraryStore(root);
  const sha = Buffer.from(await crypto.subtle.digest("SHA-256", BYTES)).toString("hex");
  const put = async (letter, name, who = owner) => {
    if ((await store.fileSize(placeOf(who.guildId, print(letter)), name)) === null) await acceptFile(store, who, new UploadMeter(), print(letter), name, BYTES, sha);
  };
  /** The question about a copy, such as "b2". */
  const entry = async (copy) => {
    const versions = await store.versions();
    return requestsIn(versions).find(({ id }) => nameOf(versions.find((version) => idOf(version) === id)) === copy)?.id ?? print("0");
  };
  let time = NOW;
  /** Send a version whose map part and trees have these letters. */
  const send = async (who, map, trees, answer, more = {}) => {
    await put(map, "texts-0", who);
    if (trees) await put(trees, "trees-0", who);
    const body = {
      fingerprint: print(map), name: "Big Mod", workshopId: "1234567", isGame: false, files: [{ name: "texts-0", size: 3 }], filesDate: NOW, size: 500,
      ...(trees && { focuses: { fingerprint: print(trees), files: [{ name: "trees-0", size: 3 }], filesDate: NOW, whole: true } }), ...more,
    };
    return acceptVersion(store, who, body, answer, more.now ?? ++time);
  };
  /** Which copy a server gets: its map part and its trees. */
  const seen = async (guildId) => {
    const [mod] = groupVersions(await store.versions(), new Map(), guildId);
    return mod ? nameOf(mod.versions[0]) : null;
  };
  return { store, send, seen, put, entry };
}

test("an update that is exactly Steam's counts for everyone at once", async (t) => {
  const { send, seen, store } = await library(t);
  await send(owner, "a", "1", steam(NOW - 9 * DAY));
  const { waiting, version } = await send(host, "b", "2", steam(NOW - DAY), { news: ["New focuses: Siam (3)", 5, " "] });
  assert.equal(waiting, null);
  assert.deepEqual([version.steamDate, version.news], [NOW - DAY, ["New focuses: Siam (3)"]]);
  assert.deepEqual([await seen("20"), await seen("99")], ["b2", "b2"]);
  assert.deepEqual(requestsIn(await store.versions()), []);
});

test("anything unusual only counts on the host's own server until the owner says yes", async (t) => {
  const { send, seen, store, entry } = await library(t);
  await send(owner, "a", "1", steam(NOW - 9 * DAY));
  const why = async (who, map, answer, more) => {
    const { waiting, version } = await send(who, map, "1", answer, more);
    const versions = await store.versions();
    await store.unlist(version.id);
    assert.equal(nameOf(liveCopy(versions, "1234567")), "a1", "nobody else gets it");
    return waiting.reasons;
  };
  const fresh = steam(NOW - DAY);
  assert.match((await why(host, "b", { ...fresh, size: 499 }))[0], /not the same size as on Steam \(500 instead of 499 bytes\)/);
  assert.match((await why(host, "b", { ...fresh, name: "Something Else" }, { name: "Wrong Mod" }))[0], /calls itself "Wrong Mod", but on Steam this number is "Something Else"/);
  assert.match((await why(host, "b", steam(NOW - 9 * DAY)))[0], /no update since our copy/);
  assert.match((await why(host, "b", "hidden"))[0], /hidden on Steam/);
  assert.match((await why(host, "b", "down"))[0], /could not be asked/);
  assert.deepEqual(await why(host, "b", fresh, { big: ["3 nations disappear: A, B, C."] }), ["3 nations disappear: A, B, C."]);
  assert.deepEqual(await why({ ...host, doubt: "It is a small server (2 members)." }, "b", fresh), ["It is a small server (2 members)."]);

  await send(host, "b", "2", fresh, { big: ["40 states change owner or disappear."] });
  assert.deepEqual([await seen("20"), await seen("30"), await seen("10")], ["b2", "a1", "a1"]);
  const [request] = requestsIn(await store.versions());
  assert.deepEqual([request.id, request.isNew, request.addedBy.id], [await entry("b2"), false, "2"]);
  await send({ ...other, doubt: "New here." }, "b", "2", fresh);
  assert.deepEqual([await seen("30"), await seen("99")], ["b2", "a1"], "a second server with the same files has them too, no more");
  await decideOn(store, await entry("b2"), true, NOW + 20);
  assert.equal(await seen("99"), "b2");
  await refused(404, decideOn(store, await entry("b2"), false));
});

test("the owner's no is final, and an update can be taken back", async (t) => {
  const { send, seen, store, entry } = await library(t);
  await send(owner, "a", "1", steam(NOW - 9 * DAY));
  await refused(409, undoUpdate(store, "1234567"));
  await send(host, "b", "2", steam(NOW - 5 * DAY), { big: ["Too much."] });
  await decideOn(store, await entry("b2"), false);
  assert.equal(await seen("20"), "a1");
  await refused(409, send(host, "b", "2", steam(NOW - 5 * DAY)));

  await send(host, "c", "3", steam(NOW - 4 * DAY));
  assert.equal(await seen("99"), "c3");
  await undoUpdate(store, "1234567");
  assert.equal(await seen("99"), "a1");
  await refused(409, send(other, "c", "3", steam(NOW - 4 * DAY)));
  await send(other, "d", "3", steam(NOW - 3 * DAY));
  assert.equal(await seen("99"), "d3", "the next update is welcome again");
  await send(owner, "c", "3", steam(NOW - 2 * DAY));
  assert.equal(await seen("99"), "c3", "the owner may bring it back");
});

test("an update that only changes focus trees goes the same way", async (t) => {
  const { send, seen, store, entry } = await library(t);
  await send(owner, "a", "1", steam(NOW - 9 * DAY));
  await send(host, "a", "2", steam(NOW - 9 * DAY));
  assert.deepEqual([await seen("20"), await seen("99")], ["a2", "a1"], "Steam shows no update, so it waits");
  assert.equal(requestsIn(await store.versions())[0].id, await entry("a2"));
  await send(other, "a", "3", steam(NOW - DAY));
  assert.deepEqual([await seen("99"), await seen("20")], ["a3", "a3"], "older ones that waited are gone");
  await send({ ...host, doubt: "New here." }, "a", "2", steam(NOW - DAY / 2));
  assert.deepEqual([await seen("99"), await seen("20")], ["a3", "a2"]);
  await decideOn(store, await entry("a2"), false, NOW - DAY / 3);
  assert.equal(await seen("20"), "a3");
  await refused(409, send(host, "a", "2", steam(NOW - DAY / 2)));
  const { waiting } = await send(host, "a", "2", steam(NOW - DAY / 4));
  assert.deepEqual(waiting.reasons, ["GameMaster's owner took these files back before."], "Steam has them as a new update: that is asked again");
  await decideOn(store, await entry("a2"), false);
  await undoUpdate(store, "1234567");
  assert.equal(await seen("99"), "a1");
  await send(host, "a", "4", steam(NOW));
  assert.equal(await seen("99"), "a4");
});

test("a mod is found on Steam by the name a save gives it", async () => {
  const mods = {
    "1000001": ["Releasable RP States", 13021], "1000002": ["Releasable RP States", 3], "1000003": ["Releasable RP States Russian Localisation", 90000],
    "1000004": ["The Great War Redux", 50], "1000005": ["RELEASABLE  RP-STATES", 99999, 220], "1000006": ["Kaiserredux 2", 5],
  };
  const asked = [];
  const steam = async (address, options) => {
    asked.push(address);
    if (address.startsWith("https://steamcommunity.com/")) return new Response(Object.keys(mods).map((id) => `<a href="https://steamcommunity.com/sharedfiles/filedetails/?id=${id}&searchtext=x">`).join(""));
    const ids = [...options.body].filter(([key]) => key.startsWith("publishedfileids")).map(([, id]) => id);
    return Response.json({ response: { publishedfiledetails: ids.map((id) => ({ publishedfileid: id, result: 1, title: mods[id][0], subscriptions: mods[id][1], consumer_app_id: mods[id][2] ?? 394360, visibility: id === "1000004" ? 0 : 3, time_updated: 5, file_size: "7" })) } });
  };
  assert.deepEqual(await searchSteam("releasable rp states", steam), { id: "1000001", name: "Releasable RP States", updated: 5000, size: 7, unlisted: true }, "the one most people have, and only of this game");
  assert.match(asked[0], /appid=394360&searchtext=releasable\+rp\+states/);
  assert.equal((await searchSteam("The Great War Redux - 1.19.*", steam)).id, "1000004", "without the version");
  assert.equal(await searchSteam("Kaiserredux", steam), null, "a number can be part of the name");
  assert.equal(await searchSteam("Something else", steam), null);
  assert.equal(await searchSteam("Nothing", async () => new Response("no hits")), null);
  assert.deepEqual([...(await fetchSteamMods(["1000004"], steam))], [["1000004", { name: "The Great War Redux", updated: 5000, size: 7 }]]);

  const before = asked.length;
  await Promise.all([findOnSteam("The Great War Redux", steam, 0), findOnSteam("the great war redux ", steam, 1000)]);
  assert.equal(asked.length, before + 2, "asked once for everyone");
  await assert.rejects(findOnSteam("Down", async () => new Response("", { status: 503 }), 0));
  assert.equal(await findOnSteam("Down", steam, 1), null, "Steam being down is not remembered");
});

test("sub-mods load after what they go on top of, whatever they are called", () => {
  const mod = (key, name, parent, size) => ({ key, name, parent, isGame: false, versions: [{ name, fingerprint: key, files: [{ name: "texts-0", size }] }] });
  const [other, addition, main, rp, tk] = [mod("5", "A sub-mod", "2", 1), mod("4", "Releasable RP States", null, 20), mod("1", "The Road to 56", null, 98), mod("2", "The Road to 56 RP", "1", 7), mod("3", "TommyKay R56RP Submod", "2", 4)];
  const library = [other, addition, main, rp, tk];
  const order = (mods) => inLoadOrder(mods, library).map(({ key }) => key).join("");
  assert.equal(order(library), "12534", "an addition that names nothing comes after the big mod it changes");
  assert.equal(order([addition, main]), "14", "nothing is added");
  assert.equal(order([other, main]), "15");

  const steamId = (name) => (name === "The Road to 56 - 1.21.*" ? "1" : undefined);
  const { found, missing } = matchSaveMods(["Releasable RP States", "The Road to 56 - 1.21.*", "Something else"], library, steamId);
  assert.deepEqual([found, missing], [[addition, main], ["Something else"]], "also under the name of another version");
});

test("the DLCs of a copy of the game, wherever it keeps them", () => {
  const dlcs = (...files) => [...dlcsOf(files)].sort();
  assert.deepEqual(dlcs("common/a.txt", "dlc/DLC043_b/common/x.txt", "integrated_dlc/dlc018_a/gfx/x.dds", "dlc/dlc018_a/gfx/y.dds"), ["dlc018_a", "dlc043_b"]);
  assert.deepEqual(dlcs("dlc/readme.txt", "gfx/dlc/x/y.dds"), []);
});

test("the game itself, blocked people, and copies for one server only", async (t) => {
  const { send, seen, store } = await library(t);
  const game = { isGame: true, workshopId: null, name: "Hearts of Iron IV" };
  await refused(403, send(host, "e", null, "hidden", game));
  assert.equal((await send(owner, "e", null, "hidden", game)).waiting, null);
  await store.unlist(idOf((await store.versions())[0]));
  await send(owner, "a", "1", steam(NOW - 9 * DAY));
  const { waiting } = await send(host, "b", "2", steam(NOW - 9 * DAY, { size: 1 }), { onlyHere: true });
  assert.equal(waiting.onlyHere, true);
  assert.deepEqual([await seen("20"), await seen("99"), requestsIn(await store.versions())], ["b2", "a1", []]);
  await setBlocked(store, { id: "2", name: "Host" }, true);
  await refused(403, send(host, "c", "3", steam(NOW)));
  await setBlocked(store, { id: "2", name: "Host" }, false);
  assert.equal((await send(host, "c", "3", steam(NOW))).waiting, null);
});

test("copies from before Steam was asked don't stay on top of newer ones", async (t) => {
  const { send, seen, store } = await library(t);
  // Its files reached that PC a day after Steam's update.
  await store.saveVersion({ fingerprint: print("a"), name: "Big Mod", workshopId: "1234567", isGame: false, files: [], filesDate: NOW - DAY, addedAt: 1 });
  await send(host, "b", "2", steam(NOW - 2 * DAY));
  assert.equal(await seen("99"), "b2");
});

test("names, new servers and what a sub-mod goes on top of", async (t) => {
  assert.ok(isSameName("The Great War Redux - 1.19.*", "The Great War Redux"));
  assert.ok(isSameName("Their Finest Bruh (TFB) ", "Their Finest Bruh (TFB)"));
  assert.equal(isSameName("Road to 56", "Kaiserreich"), false);
  const server = (more) => serverDoubt({ name: "Club", isHome: false, since: (NOW - 90 * DAY) / 1000, members: 400, ...more }, NOW);
  assert.equal(server({}), null);
  assert.match(server({ members: 2 }), /small server \(2 members\)/);
  assert.match(server({ since: (NOW - 3 * DAY) / 1000 }), /new to GameMaster \(3 days\)/);
  assert.equal(server({ members: 2, isHome: true }), null);

  const version = (workshopId, name, more) => ({ fingerprint: print(workshopId[0]), name, workshopId, isGame: false, files: [], filesDate: 1, addedAt: 1, ...more });
  const mods = groupVersions([version("820260968", "The Road to 56"), version("2790635823", "The Road to 56 RP"), version("3342783457", "TommyKay R56RP Submod"), version("1111111", "Flags", { parent: "game" })]);
  const parents = Object.fromEntries(mods.map(({ name, parent }) => [name, parent]));
  assert.deepEqual(parents, { "The Road to 56": null, "The Road to 56 RP": "820260968", "TommyKay R56RP Submod": "2790635823", Flags: "game" });
  assert.deepEqual(modsBelow("3342783457", mods).map(({ key }) => key), ["820260968", "2790635823"]);
  assert.equal(suggestParent(["820260968", "2790635823"], [], mods), "2790635823");
  assert.equal(suggestParent([], ["the road to 56"], mods), "820260968");
  assert.equal(suggestParent(["55555"], ["Unknown"], mods), null);
  assert.equal(needsLook(mods[0]), true, "its trees aren't there yet");

  const { send, store } = await library(t);
  await send(owner, "a", "1", steam(NOW - 9 * DAY), { parent: "game" });
  await refused(400, send(host, "b", "2", steam(NOW), { parent: "4242424" }));
  assert.equal((await send(host, "b", "2", steam(NOW), { parent: null })).waiting, null);
  assert.equal(liveCopy(await store.versions(), "1234567").parent, "game", "only the owner changes that");
});

test("an update only brings the pictures that are new, and they outlive older copies", async (t) => {
  const mod = (more) => memoryFolder("777", {
    "descriptor.mod": 'name = "Test Mod" remote_file_id = "7777777"',
    ...Object.fromEntries(["AAA", "BBB", "CCC"].map((tag, index) => [`gfx/flags/${tag}.tga`, tga(82, 52, [index, 0, 0])])),
    ...more,
  });
  const store = (await library(t)).store;
  const converted = [];
  const add = async (folder, older, versions = []) => {
    const plan = await planPack(folder);
    converted.length = 0;
    const { parts, uses } = await makePack(folder, plan, async (bytes) => (converted.push(1), bytes), undefined, older);
    for (const [name, part] of parts) await store.putFile(placeOf(owner.guildId, plan.fingerprint), name, new Uint8Array(await part.arrayBuffer()));
    const body = {
      fingerprint: plan.fingerprint, name: plan.name, workshopId: plan.workshopId, isGame: false, filesDate: NOW + versions.length, size: 1,
      files: [...parts].map(([name, part]) => ({ name, size: part.size })), uses,
    };
    const { version } = await acceptVersion(store, owner, body, "hidden", NOW + 100);
    const texts = parts.has("texts-0") ? [parts.get("texts-0")] : [];
    return { version, open: () => openPack(version.fingerprint, texts, (part, start, size, holder) => store.readFile(holder, part, start, size), printOf(version)) };
  };
  const first = await add(mod({}), null);
  assert.equal(converted.length, 3);
  const second = await add(mod({ "gfx/flags/BBB.tga": tga(82, 52, [9, 9, 9]), "gfx/flags/DDD.tga": tga(82, 52, [7, 7, 7]) }), await first.open(), [1]);
  assert.equal(converted.length, 2, "one redrawn, one new");
  const third = await add(mod({ "gfx/flags/BBB.tga": tga(82, 52, [9, 9, 9]) }), await second.open(), [1, 2]);
  assert.equal(converted.length, 0);
  assert.deepEqual(third.version.files.map(({ name }) => name), ["texts-0"]);
  assert.deepEqual(third.version.uses.map(({ fingerprint }) => fingerprint).sort(), [first.version.fingerprint, second.version.fingerprint].sort());
  const opened = await third.open();
  assert.deepEqual(await opened.read("gfx/flags/AAA.tga"), new Uint8Array(tga(82, 52, [0, 0, 0])));
  assert.deepEqual(await opened.read("gfx/flags/BBB.tga"), new Uint8Array(tga(82, 52, [9, 9, 9])));
  // The first copy is gone from the list, but not the pictures others show.
  await store.unlist(idOf(first.version));
  await tidyLibrary(store, new Set(), Date.now() + 9 * DAY);
  assert.deepEqual(await opened.read("gfx/flags/AAA.tga"), new Uint8Array(tga(82, 52, [0, 0, 0])));
  assert.equal(await store.fileSize(first.version.fingerprint, "texts-0"), null);
  await refused(409, acceptVersion(store, owner, { ...third.version, fingerprint: print("f"), uses: [print("e")] }, "hidden", NOW));
});

test("GameMaster sees by itself what an update changes, and what is big about it", async () => {
  const read = async (changes) => {
    const files = await GameFiles.open(baseGame(changes), []);
    const source = await openMapSource(files);
    return [await buildCustomMap(source, null), marksOf((await readMapFocuses(source, await openFocusSource(files), null, "1936.1.1.12")).nations)];
  };
  const tree = (focuses) => ({
    "common/national_focus/alpha.txt": `focus_tree = { id = alpha country = { factor = 0 modifier = { add = 10 tag = AAA } } ${focuses} }`,
  });
  const focus = (id, cost, x) => `focus = { id = ${id} cost = ${cost} x = ${x} y = 0 completion_reward = { add_political_power = 10 } }`;
  const [before, treesBefore] = await read(tree(focus("one", 10, 0) + focus("two", 10, 2)));
  const same = makeNews(before, before, [treesBefore, treesBefore]);
  assert.deepEqual(same, { nations: [], lines: [], big: [] });
  const [after, treesAfter] = await read({
    ...tree(focus("one", 10, 4) + focus("two", 5, 2) + focus("three", 10, 0)),
    "history/states/2-Two.txt": 'state = { id = 2 name = "STATE_2" provinces = { 3 } history = { owner = AAA } }',
  });
  const news = makeNews(before, after, [treesBefore, treesAfter], new Set([after.nations.AAA.flag]));
  const alpha = news.nations.find(({ tag }) => tag === "AAA");
  assert.ok(["nation", "trees", "map"].every((topic) => alpha.topics.includes(topic)), alpha.topics.join());
  assert.ok(alpha.lines.includes("1 new focus, 1 focus changed"), alpha.lines.join("; "));
  assert.ok(alpha.lines.includes("Gets State 2") && alpha.lines.includes("New flag"));
  assert.deepEqual(news.nations[0].is, "gone");
  assert.ok(news.lines.includes("New focuses: Kingdom of Alpha (1)"));
  assert.match(news.big[0], /^1 nation disappears: /);
  assert.ok(news.big.some((line) => /one of the strongest nations, gets a new flag/.test(line)));
});
