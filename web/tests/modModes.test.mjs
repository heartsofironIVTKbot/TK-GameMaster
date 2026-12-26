// Run from web\:  node --test tests/modModes.test.mjs
// Every approved main mod is a game mode by itself (docs/mod-modes.md):
// which mods, what the modes are called, and the map each is played on.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { forGame } from "../src/lib/customMaps/savedMap.ts";
import { suggestNations } from "../src/lib/customMaps/finishMap.ts";
import { makeTrees } from "../src/lib/customMaps/makeTrees.ts";
import { saveMap } from "../src/lib/customMaps/saveMap.ts";
import { acceptPart, mapsFor, retireMap } from "../src/lib/customMaps/savedMapRequests.ts";
import { LocalShelf, SavedMapStore } from "../src/lib/customMaps/savedMapStore.ts";
import { Leases, wantedFor } from "../src/lib/mapEditions/editions.ts";
import { modeMapId } from "../src/lib/mapEditions/editionTypes.ts";
import { buildCustomMap, openMapSource, startOf } from "../src/lib/mapReader/customMap.ts";
import { openFocusSource } from "../src/lib/mapReader/focusTexts.ts";
import { GameFiles } from "../src/lib/mapReader/gameFiles.ts";
import { MODS_WITH_MODE } from "../src/lib/mapVersions.ts";
import { UploadMeter } from "../src/lib/modLibrary/libraryRequests.ts";
import { LocalLibraryStore } from "../src/lib/modLibrary/libraryStore.ts";
import { acceptModeMap, choicesOn, keepAgreed, liveModeMaps, modeMapsInUse, modesOwnMods, modeStatesOf } from "../src/lib/modModes/modeMaps.ts";
import { modeLabel, modModeValue, readModMode } from "../src/lib/modModes/modMode.ts";
import { rowsToWrite } from "../src/lib/modModes/modeRows.ts";
import { withNamesNow } from "../src/lib/modModes/newNames.ts";
import { baseGame } from "./support/fakeGame.mjs";
import { pictureTools, putInLibrary, webpOf } from "./support/libraryCopies.mjs";
import { openSite } from "./support/siteLoader.mjs";

openSite();
const { validateSchedulePayload } = await import("../src/lib/scheduleValidation.ts");
const { formFromSettings } = await import("../src/components/schedule/setup/model.ts");
const { onDecision } = await import("../src/lib/modLibrary/decisions.ts");
const { baseModeOf, disabledModes, normalizeSettings } = await import("../src/lib/serverSettingsTypes.ts");

const MOD = "2265420196";
const MAP = modeMapId(MOD);
const owner = { id: "1", name: "Niko", guildId: "10", isOwner: true, doubt: null };
const host = { id: "2", name: "Host", guildId: "20", isOwner: false, doubt: null };

test("a mode is called like its mod", () => {
  for (const [name, label] of [
    ["Old World Blues", "Old World Blues"],
    ["Hearts of Iron IV: The Great War Redux", "The Great War Redux"],
    ["Führerreich: Legacy of the Great War", "Führerreich"],
    ["The Lord of the Rings - Hearts of Iron IV Conversion Mod", "The Lord of the Rings"],
    ["Red World [1.16] (beta)", "Red World"],
    ["Historical Roleplay", "Historic RP"],
    ["Lord of the Rings Mod", "Lord of the Rings"],
    ["Mod", "Mod"],
    ["()", "Mod"],
  ]) assert.equal(modeLabel(name), label, name);
  assert.ok(modeLabel("x".repeat(90)).length <= 40);
});

test("a mode's name says its label and branch, and GameMaster's own stay its own", () => {
  assert.deepEqual(readModMode(modModeValue("Roleplay", "Old World Blues")), { label: "Old World Blues", category: "Roleplay" });
  assert.deepEqual(readModMode("Historical (Führerreich)"), { label: "Führerreich", category: "Historical" });
  for (const value of ["Roleplay", "Roleplay (Millennium Dawn)", "Historical (Vanilla)", "Kaiserreich (FFA)", "TFR", "Other", "", null, "Roleplay (a) (b)"]) assert.equal(readModMode(value), null, String(value));
});

test("the list follows the mods, and keeps what was decided", () => {
  const map = { id: "a".repeat(32), name: "x", nations: [], tags: [], majors: [], not_playable: [] };
  const mods = [{ key: "1", name: "Same: one" }, { key: "2", name: "Same: one" }];
  const first = rowsToWrite([], mods, () => null, 5);
  assert.deepEqual(first.map(({ mode, listed, map: played }) => [mode, listed, played]), [["Roleplay (Same: one)", true, null], ["Roleplay (Same: one 2)", true, null]]);
  assert.deepEqual(rowsToWrite(first, mods, () => null, 6), [], "nothing new, nothing to write");
  const moved = [{ ...first[0], listed: false }, { ...first[0], mode: "Historical (Same: one)" }, { ...first[1], listed: false }];
  assert.deepEqual(rowsToWrite(moved, mods, (key) => (key === "1" ? map : null), 7).map(({ mode, listed, map: played }) => [mode, listed, played?.id]),
    [["Roleplay (Same: one)", false, map.id], ["Historical (Same: one)", true, map.id]], "moved or taken off: it stays so");
  assert.deepEqual(rowsToWrite([{ ...first[0], map: { ...map, former: {} } }], [], () => map, 8).map(({ map: played }) => played), [null], "its mod is gone");
});

test("no mod's mode takes the name of one of GameMaster's", () => {
  const mods = [{ key: "1", name: "Millennium Dawn: A Modern Day Mod [Beta]" }, { key: "2", name: "KAISERREICH (legacy)" }, { key: "3", name: "Millennium Dawn - Another Modern Day" }];
  const modes = rowsToWrite([], mods, () => null, 5).map(({ mode }) => mode);
  assert.deepEqual(modes, ["Roleplay (Millennium Dawn 2)", "Roleplay (KAISERREICH 2)", "Roleplay (Millennium Dawn 3)"]);
  for (const mode of modes) assert.ok(readModMode(mode), mode);
});

test("presets follow when a nation is called something else", () => {
  const map = (nations, tags) => ({ id: "a".repeat(32), name: "x", nations, tags, majors: [], not_playable: [] });
  const stored = (rows) => JSON.parse(JSON.stringify(rows));
  const mods = [{ key: "1", name: "World" }];
  let [row] = stored(rowsToWrite([], mods, () => map(["Alpha", "Beta", "Gamma"], ["AAA", "BBB", "CCC"]), 1));
  assert.deepEqual(rowsToWrite([row], mods, () => map(["Alpha", "Beta", "Gamma"], ["AAA", "BBB", "CCC"]), 2), [], "the same map: nothing to write");
  for (const next of [map(["First", "Beta"], ["AAA", "BBB"]), map(["The First", "Beta"], ["AAA", "BBB"])]) [row] = stored(rowsToWrite([row], mods, () => next, 3));
  const preset = {
    layout: [{ id: "a", name: "Us", enabled: true, builtin: false, tiers: [{ label: null, nations: ["Alpha", "Gamma", "Beta"] }] }],
    nation_locks: [{ label: "Later", nations: ["First"] }], colors: { Alpha: "#30437E", Gamma: "#000000" }, water: "#1B3A5C",
  };
  const now = withNamesNow(preset, row.map, row.map.former);
  assert.deepEqual([now.layout[0].tiers[0].nations, now.nation_locks[0].nations, now.colors, now.water], [["The First", "Beta"], ["The First"], { "The First": "#30437E" }, "#1B3A5C"]);
});

test("an answer of the owner that couldn't be used is tried again", async () => {
  const [asked, tries] = [[], []];
  globalThis.__siteDb = { query: async (_, [since]) => (asked.push(since), [[{ 1: 1 }]]) };
  await assert.rejects(onDecision(async () => { throw new Error("no storage"); }));
  await onDecision(async () => (tries.push("failed"), false));
  await onDecision(async () => (tries.push("worked"), true));
  await onDecision(async () => true);
  assert.deepEqual(tries, ["failed", "worked"]);
  assert.ok(asked[0] === asked[1] && asked[1] === asked[2] && asked[3] > asked[2], "it asks from the same moment until it worked");
});

test("a changed game keeps groups a preset gave it", () => {
  const map = { id: "a".repeat(32), name: "x", nations: ["Alpha", "Beta", "Gamma"], tags: ["AAA", "BBB", "CCC"], majors: ["Alpha"], mode: "Roleplay (World)" };
  const groups = (majors, minors) => [{ name: "Majors", tiers: [{ label: null, nations: majors }] }, { name: "Minors", tiers: [{ label: null, nations: minors }] }];
  const layoutOf = (nation_layout) => formFromSettings({
    mode: map.mode, game_timestamp: 1_798_336_400, announce_timestamp: 1_798_250_000, logging_mode: "Casual", major_lock_level: "Trusted", minor_lock_level: "All Users",
    automated_unlocks: {}, nation_locks: [], custom_map: map, not_playable: [], nation_layout,
  }, "Asia/Tbilisi").layout;
  assert.equal(layoutOf(groups(["Alpha"], ["Beta", "Gamma"])), null, "the map's own majors and minors");
  assert.deepEqual(layoutOf(groups(["Alpha", "Beta"], ["Gamma"])), groups(["Alpha", "Beta"], ["Gamma"]));
});

const TREE = "focus_tree = { id = generic default = yes focus = { id = GEN_army x = 0 y = 0 cost = 5 completion_reward = { add_stability = 0.1 } } }";
const game = (note = "") => baseGame({ "common/national_focus/generic.txt": TREE, "history/general/note.txt": note });

async function world(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "modes-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const store = new SavedMapStore(new LocalShelf(path.join(root, "maps")));
  const library = new LocalLibraryStore(path.join(root, "mods"));
  await putInLibrary(library, [game()], { more: { liveAt: 1 } });
  /** What a host's browser does with the library's copy. */
  const make = async (user, { folder }, choose = (nations) => nations) => {
    const source = await openMapSource(await GameFiles.open(folder, []));
    const map = await buildCustomMap(source, null);
    const trees = await makeTrees(source, await openFocusSource(source.files ?? (await GameFiles.open(folder, [])), true), null, startOf(source), pictureTools());
    const reader = { trees: async () => ({ trees, without: [] }), treeFiles: (places) => trees.finish(places), picture: async () => new Blob([webpOf("m", 64)]) };
    let saved = null;
    globalThis.fetch = async (address, { body }) => {
      const bytes = new Uint8Array(await body.arrayBuffer());
      const [, id, part] = /^\/api\/custom-maps\/(\w+)\/([\w-]+)$/.exec(address) ?? [];
      try {
        if (id) return Response.json(await acceptPart(store, user, new UploadMeter(), id, part, bytes));
        assert.equal(address, `/api/map-editions/${MAP}`);
        saved = await acceptModeMap(store, library, user, MAP, bytes);
        return Response.json({ ok: true });
      } catch (error) {
        if (!error.status) throw error;
        return Response.json({ error: error.message }, { status: error.status });
      }
    };
    const { madeFrom } = wantedFor(MAP, await library.versions(), user.guildId);
    await saveMap(reader, map, "Old World Blues", choose(suggestNations(map)), "1 January 1936", () => {}, { edition: { map: MAP, madeFrom } });
    return saved;
  };
  const add = async (more = {}, note = "the mod") => (await putInLibrary(library, [game(note)], { more: { name: "Old World Blues", workshopId: MOD, isGame: false, parent: null, liveAt: 1, ...more } }))[0];
  const states = async (guildId = host.guildId) => modeStatesOf(await store.all(), await library.versions(), new Leases(), guildId);
  const live = async () => liveModeMaps(await store.all(), await library.versions());
  return { store, library, make, add, states, live };
}

test("only approved main mods without a mode of GameMaster's are one", async (t) => {
  const { library, add } = await world(t);
  const [builtIn] = MODS_WITH_MODE;
  await add({}, "main");
  await add({ workshopId: "11", name: "A sub-mod", parent: MOD }, "sub");
  await add({ workshopId: "12", name: "An add-on", parent: "any" }, "addon");
  await add({ workshopId: builtIn, name: "Has one" }, "has one");
  await add({ workshopId: null, name: "Not on Steam" }, "no steam");
  await add({ workshopId: "13", name: "New", liveAt: undefined, waiting: { reasons: ["It is new here."], since: 2 }, servers: { [host.guildId]: 2 }, addedBy: { id: host.id, name: host.name, guildId: host.guildId } }, "new");
  assert.deepEqual(modesOwnMods(await library.versions()).map(({ key }) => key), [MOD]);
  assert.ok(modesOwnMods(await library.versions(), host.guildId).some(({ key }) => key === "13"), "its server can already make the map");
});

test("a mode's map: made, played on, made again with what was chosen", async (t) => {
  const { store, library, make, add, states, live } = await world(t);
  const copy = await add();
  assert.deepEqual((await states()).map(({ map, mod, state, waiting }) => [map, mod, state, waiting]), [[MAP, "Old World Blues", "old", false]]);
  assert.equal((await live()).size, 0, "no map yet: nobody can pick the mode");

  const saved = await make(host, copy);
  const played = (await live()).get(MOD);
  assert.equal(played.id, saved.id);
  assert.equal((await states())[0].state, "current");
  assert.ok(forGame(played).map.nations.length > 0);
  assert.ok(Object.keys((await store.scenario(saved.id)).trees.places).length > 0, "with focus trees");
  assert.deepEqual(modeMapsInUse(await store.all(), await library.versions()), [saved.id], "tidying up leaves it");
  assert.ok(await store.text(saved.id, "map"), "a mod's borders come along");

  // The copies it was made from can go to make room, once players had it.
  const later = [{ ...(await library.versions()).find(({ workshopId }) => workshopId === MOD), id: "newer", print: "newer", fingerprint: "newer", focuses: undefined }];
  assert.equal(liveModeMaps(await store.all(), later).size, 0, "nobody knows whether these copies were ever fine");
  await keepAgreed(store, (await live()).values());
  assert.equal(liveModeMaps(await store.all(), later).get(MOD).id, saved.id);
  assert.equal(liveModeMaps(await store.all(), [...later, { ...copy.version, declinedAt: 5, liveAt: undefined }]).size, 0, "taken back by the owner: gone");

  // It belongs to no host.
  const staff = { id: host.id, guildId: host.guildId, isStaff: true };
  assert.deepEqual(await mapsFor(store, staff, [host.guildId]), []);
  await assert.rejects(retireMap(store, staff, saved.id), { status: 404 });
  assert.deepEqual((await choicesOn(store, library, MAP)).nations, saved.nations);
  await assert.rejects(make(host, copy), /up to date already/);
});

test("nobody makes one for a sub-mod, or without being trusted", async (t) => {
  const { make, add, store } = await world(t);
  const copy = await add();
  await assert.rejects(make({ ...host, doubt: "Club is a small server (12 members)." }, copy), /Club is a small server/);
  assert.ok(await make(owner, copy));
  const sub = await world(t);
  await assert.rejects(sub.make(host, await sub.add({ parent: "820260968" })));
  assert.deepEqual(await sub.store.all(), []);
  assert.equal((await store.all()).length, 1);
});

test("a game is scheduled on one, without what its map can't do yet", () => {
  const now = 1_798_250_000;
  const problems = (more) => {
    const checked = validateSchedulePayload({
      mode: "Roleplay (Old World Blues)", game_timestamp: now + 86_400, announce_timestamp: now, day: "Sunday", week: "2026-12-21", timezone: "Asia/Tbilisi", logging_mode: "Casual",
      major_lock_level: "Trusted", minor_lock_level: "All Users", nation_locks: [], reminder_enabled: false, ...more,
    }, now);
    return checked.ok ? [] : checked.issues.map(({ message }) => message);
  };
  assert.deepEqual(problems({}), []);
  assert.match(problems({ add_on: "randomizer" }).join(), /can't use the Casino yet/);
  assert.match(problems({ wanted: true }).join(), /can't be Wanted games yet/);
  assert.match(problems({ mode: "Roleplay (" }).join(), /Pick a game mode/);
});

test("servers have them on, where there is a channel to announce in", () => {
  const own = [{ value: "Roleplay (Old World Blues)", label: "Old World Blues", category: "Roleplay" }, { value: "Historical (Führerreich)", label: "Führerreich", category: "Historical" }];
  const settings = normalizeSettings({ modes: { "Roleplay (Millennium Dawn)": { enabled: true, announcement_channel: "222222222222222222" } }, mod_modes_off: [" Old World Blues ", "", 5] });
  assert.equal(baseModeOf(settings, "RP")?.key, "Roleplay (Millennium Dawn)");
  const off = (change) => disabledModes({ ...settings, ...change }, own).filter((mode) => own.some(({ value }) => value === mode));
  assert.deepEqual(settings.mod_modes_off, ["Old World Blues", "5"]);
  assert.deepEqual(off({}), own.map(({ value }) => value), "one turned off, the other without a channel");
  assert.deepEqual(off({ mod_modes_off: [] }), [own[1].value]);
  assert.deepEqual(off({ mod_modes_off: [], branches: { ...settings.branches, RP: { ...settings.branches.RP, enabled: false } } }), own.map(({ value }) => value));
});
