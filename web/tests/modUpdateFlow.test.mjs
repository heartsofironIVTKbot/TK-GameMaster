// Run from web\:  node --test tests/modUpdateFlow.test.mjs
// Dropping a mod's folder and pressing Update, from the browser's steps to the
// library's list, for hosts on several servers. Each test is something that
// went wrong once (review of 2026-12-25).
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { acceptFile, acceptVersion, decideOn, placeOf, setParent, tidyLibrary, undoUpdate, UploadMeter } from "../src/lib/modLibrary/libraryRequests.ts";
import { LocalLibraryStore } from "../src/lib/modLibrary/libraryStore.ts";
import { groupVersions, idOf, listed, liveCopy, modsBelow, packsOf, printOf, requestsIn } from "../src/lib/modLibrary/libraryTypes.ts";
import { checkMod, needsLook, sendMod } from "../src/lib/modLibrary/updateMod.ts";

const DAY = 24 * 3600_000;
const NOW = Date.now();
const print = (letter) => letter.repeat(64);
/** What is in a copy, such as "b2": its map part and its trees. */
const nameOf = (version) => printOf(version)[0] + printOf(version.focuses)[0];
const owner = { id: "1", name: "Owner", guildId: "10", isOwner: true, doubt: null };
const host = { id: "2", name: "Host", guildId: "20", isOwner: false, doubt: null };
const other = { id: "3", name: "Other", guildId: "30", isOwner: false, doubt: null };
const small = { id: "4", name: "Small", guildId: "40", isOwner: false, doubt: "Club is a small server (12 members)." };
const tiny = { id: "5", name: "Tiny", guildId: "50", isOwner: false, doubt: "Den is a small server (3 members)." };
const BIG = ["40 states change owner or disappear."];

/** A library with the game and version a1 of a mod, as the site stored them
 * before it asked Steam, unless `more` says otherwise. `days`: how long ago
 * Steam got the update that is out now. */
async function world(t, { days = 1, more = {} } = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "mod-flow-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const store = new LocalLibraryStore(root);
  const meter = new UploadMeter();
  // Time passes between two things people do.
  const { now } = Date;
  let time = NOW;
  Date.now = () => time;
  t.after(() => { Date.now = now; });
  let steam = { name: "Big Mod", updated: NOW - days * DAY, size: 500 };
  let user = owner;
  const mods = async (guildId = user.guildId) => groupVersions(await store.versions(), new Map([["1234567", steam]]), guildId);
  globalThis.window = { location: { origin: "http://site" } };
  globalThis.fetch = async (url, init = {}) => {
    const address = String(url).replace("http://site", "");
    const [, fingerprint, name] = /^\/api\/mod-library\/([0-9a-f]{64})\/([\w-]+)$/.exec(address) ?? [];
    try {
      if (init.method === "PUT") {
        await acceptFile(store, user, meter, fingerprint, name, new Uint8Array(await init.body.arrayBuffer()), init.headers["x-sha256"]);
        return Response.json({ ok: true });
      }
      if (init.method === "POST") {
        const { version, waiting } = await acceptVersion(store, user, JSON.parse(init.body), steam);
        return Response.json({ version: listed(version), waiting });
      }
      return Response.json({ mods: await mods() });
    } catch (error) {
      if (!error.status) throw error;
      return Response.json({ error: error.message }, { status: error.status });
    }
  };
  const seed = async (map, trees, fields) => {
    await store.putFile(print(map), "texts-0", new Uint8Array([1, 2, 3]));
    await store.putFile(print(trees), "trees-0", new Uint8Array([1, 2, 3]));
    await store.saveVersion({
      fingerprint: print(map), name: "Big Mod", workshopId: "1234567", isGame: false, files: [{ name: "texts-0", size: 3 }], filesDate: NOW - 20 * DAY, addedAt: NOW - 20 * DAY,
      focuses: { fingerprint: print(trees), files: [{ name: "trees-0", size: 3 }], filesDate: NOW - 20 * DAY, whole: true }, ...fields,
    });
  };
  await store.saveVersion({ fingerprint: print("f"), name: "Hearts of Iron IV", workshopId: null, isGame: true, files: [{ name: "texts-0", size: 3 }], filesDate: 1, addedAt: 1 });
  await seed("a", "1", more);

  /** Someone drops the folder and presses Update when there is something to
   * send. `copy`: letters of its map part and trees, such as "b2". */
  const drop = async (who, copy, { size = 500, big = [], onlyHere = false, contents = "abc" } = {}) => {
    user = who;
    time += 60_000;
    let planned;
    const reader = {
      planPack: async (_folder, focuses = false) =>
        (planned = { fingerprint: print(focuses ? copy[1] : copy[0]), name: "Big Mod", workshopId: "1234567", isGame: false, whole: focuses || undefined, filesDate: NOW - days * DAY, needs: [], focuses }),
      makePack: async (older) => ({ parts: new Map([[planned.focuses ? "trees-0" : "texts-0", new Blob([contents])]]), uses: older ? [older.fingerprint] : [] }),
      news: async (_folder, before) => ({ nations: [], lines: [`Compared with ${nameOf(before)}`], big }),
    };
    const found = { name: "1234567", descriptor: "", weigh: async () => size, open: async () => ({ name: "1234567", files: new Map() }) };
    const library = await mods();
    const checked = await checkMod(reader, found, { name: "Big Mod", workshopId: "1234567", replacePaths: [], dependencies: [] }, library, () => {}, onlyHere);
    if (checked.state === "old") return "old";
    // As useModUpdates does.
    if (checked.state === "same" && !needsLook(checked.mod)) return "same";
    const { waiting } = await sendMod(reader, checked, library, { onlyHere }, () => {});
    return checked.state === "same" ? "same" : waiting ? (waiting.onlyHere ? "only here" : waiting.reasons) : "live";
  };
  return {
    store, drop, mods,
    /** What a server uses. */
    seen: async (guildId) => {
      const mod = (await mods(guildId)).find(({ key }) => key === "1234567");
      return nameOf(mod.versions[0]);
    },
    mod: async (guildId) => (await mods(guildId)).find(({ key }) => key === "1234567"),
    requests: async () => {
      const versions = await store.versions();
      return requestsIn(versions).map(({ id }) => nameOf(versions.find((version) => idOf(version) === id)));
    },
    decide: async (copy, approve) => {
      const versions = await store.versions();
      const asked = requestsIn(versions).find(({ id }) => nameOf(versions.find((version) => idOf(version) === id)) === copy);
      return decideOn(store, asked?.id ?? print("0"), approve, (time += 60_000));
    },
    /** What everyone's map part holds. */
    contents: async () => {
      const { fingerprint, files } = liveCopy(await store.versions(), "1234567");
      return Buffer.from(await store.readFile(fingerprint, files[0].name, 0, files[0].size)).toString();
    },
    /** A page nobody wrote: the server gets exactly this. */
    post: (who, body, says = steam) => acceptVersion(store, who, body, says, (time += 60_000)),
    undo: () => undoUpdate(store, "1234567", (time += 60_000)),
    /** `days`: how long ago. Whoever drops the folder has it already. */
    steamUpdates: (days, more = {}) => (steam = { ...steam, updated: NOW - days * DAY, ...more }),
  };
}

test("a big change stays waiting, however often the same files are dropped", async (t) => {
  for (const more of [{}, { steamDate: NOW - 9 * DAY }]) {
    const { drop, seen, requests } = await world(t, { more });
    assert.deepEqual(await drop(host, "b2", { big: BIG }), BIG);
    assert.equal(await drop(host, "b2"), "same");
    assert.deepEqual([await seen("20"), await seen("99"), await requests()], ["b2", "a1", ["b2"]]);
    // Even from a browser that says nothing about it.
    assert.deepEqual(await drop(other, "b2"), BIG);
    assert.equal(await seen("99"), "a1");
  }
});

test("what waits for one server doesn't stop another one from sending the same update", async (t) => {
  const { drop, seen, requests } = await world(t);
  assert.deepEqual(await drop(small, "b2"), [small.doubt]);
  assert.equal(await seen("99"), "a1");
  assert.equal(await drop(host, "b2"), "live");
  assert.deepEqual([await seen("99"), await requests()], ["b2", []]);
});

test("a copy for one server only stands in nobody's way", async (t) => {
  const { drop, seen, requests } = await world(t);
  assert.equal(await drop(small, "b2", { size: 501 }), "old");
  assert.equal(await drop(small, "b2", { size: 501, onlyHere: true }), "only here");
  assert.deepEqual([await seen("40"), await seen("99"), await requests()], ["b2", "a1", []]);
  assert.equal(await drop(host, "b2"), "live");
  assert.equal(await seen("99"), "b2");
});

test("the owner's no reaches whoever tries again, and the owner can bring it back", async (t) => {
  const { drop, seen, decide, undo } = await world(t);
  await drop(host, "b2", { big: BIG });
  await decide("b2", false);
  await assert.rejects(drop(other, "b2"), /GameMaster's owner took this copy back/);
  assert.equal(await drop(owner, "b2"), "live");
  await undo();
  await assert.rejects(drop(host, "b2"), /took this copy back/);
  assert.equal(await seen("99"), "a1");
});

test("a server can stay on an older copy until the next update, or go back earlier", async (t) => {
  const { drop, seen, mod, steamUpdates } = await world(t);
  assert.equal(await drop(host, "b2"), "live");
  // Its own copy is one the library has already: nothing is sent, but it counts there.
  assert.equal(await drop(other, "a1", { size: 400 }), "old");
  assert.equal(await drop(other, "a1", { size: 400, onlyHere: true }), "only here");
  assert.deepEqual([await seen("30"), await seen("99"), (await mod("30")).own, (await mod("99")).own], ["a1", "b2", true, false]);
  assert.equal(await drop(other, "b2"), "same");
  assert.deepEqual([await seen("30"), (await mod("30")).own], ["b2", false]);
  // One nobody else has.
  assert.equal(await drop(other, "c3", { size: 400, onlyHere: true }), "only here");
  assert.equal(await seen("30"), "c3");
  steamUpdates(0);
  assert.equal(await drop(host, "d4"), "live");
  assert.deepEqual([await seen("30"), await seen("99")], ["d4", "d4"]);
});

test("newer focus trees for everyone replace older ones that still wait", async (t) => {
  const { drop, seen, requests, steamUpdates, decide } = await world(t, { days: 3 });
  assert.equal(await drop(host, "a1"), "same");
  assert.deepEqual(await drop(small, "a2"), ["Steam shows no update since our copy of " + new Date(NOW - 3 * DAY).toLocaleDateString("en-GB", { timeZone: "UTC" }).replaceAll("/", ".") + ", but the files are different.", small.doubt]);
  steamUpdates(1);
  assert.equal(await drop(host, "a3"), "live");
  assert.deepEqual([await seen("40"), await seen("99"), await requests()], ["a3", "a3", []]);
  await assert.rejects(decide("a2", true), (error) => error.status === 404);
});

test("a server whose focus trees wait can send the next update, compared with the right copy", async (t) => {
  const { drop, seen, steamUpdates, mod, decide } = await world(t, { days: 3 });
  assert.equal(await drop(host, "b1"), "live");
  steamUpdates(2);
  assert.deepEqual(await drop(small, "b2"), [small.doubt]);
  assert.deepEqual([await seen("40"), (await mod("40")).live.focuses.fingerprint[0]], ["b2", "1"]);
  steamUpdates(1);
  assert.deepEqual(await drop(small, "c3"), [small.doubt]);
  assert.equal((await mod("40")).versions[0].news[0], "Compared with b1");
  assert.equal(await seen("40"), "c3");
  await decide("c3", true);
  assert.equal(await seen("99"), "c3");
});

test("two servers can wait with different focus trees", async (t) => {
  const { store, drop, seen, requests, decide } = await world(t);
  await drop(small, "a2");
  await drop(tiny, "a3");
  assert.deepEqual([await seen("40"), await seen("50"), await seen("99"), (await requests()).sort()], ["a2", "a3", "a1", ["a2", "a3"]]);
  // Its next ones take the place of the ones before.
  await drop(small, "a4");
  assert.deepEqual([await seen("40"), (await requests()).sort()], ["a4", ["a3", "a4"]]);
  await decide("a3", true);
  assert.equal(await seen("99"), "a3");
  const kept = new Set((await store.versions()).flatMap(packsOf).map((pack) => printOf(pack)[0]));
  await tidyLibrary(store, new Set(), NOW + 9 * DAY);
  assert.ok(kept.has("3") && kept.has("4"));
  assert.notEqual(await store.fileSize(placeOf(small.guildId, print("4")), "trees-0"), null);
});

test("any server can say that a mod is still up to date", async (t) => {
  const { drop, mod } = await world(t, { more: { steamDate: NOW - 9 * DAY } });
  assert.equal((await mod("40")).outdated, true);
  assert.equal(await drop(small, "a1"), "same");
  assert.equal((await mod("40")).outdated, false);
});

test("an update everyone has already passed by is no question any more", async (t) => {
  const { drop, requests, steamUpdates, undo } = await world(t, { days: 3 });
  await drop(host, "b2", { big: BIG });
  assert.deepEqual(await requests(), ["b2"]);
  steamUpdates(1);
  assert.equal(await drop(other, "c3"), "live");
  assert.deepEqual(await requests(), []);
  // Unless the newer one is taken back.
  await undo();
  assert.deepEqual(await requests(), ["b2"]);
});

test("pictures that newer copies still show can't be replaced", async (t) => {
  const { store } = await world(t);
  const first = liveCopy(await store.versions(), "1234567");
  await store.saveVersion({ ...first, fingerprint: print("b"), uses: [{ fingerprint: placeOf(host.guildId, print("c")), files: [{ name: "pictures-0", size: 3 }] }] });
  const sha = Buffer.from(await crypto.subtle.digest("SHA-256", new Uint8Array([9]))).toString("hex");
  const send = (letter) => acceptFile(store, host, new UploadMeter(), print(letter), "pictures-0", new Uint8Array([9]), sha);
  await assert.rejects(send("c"), (error) => error.status === 410);
  await send("d");
});

test("the owner can correct what a mod goes on top of", async (t) => {
  const { store, mods } = await world(t);
  const first = liveCopy(await store.versions(), "1234567");
  await store.saveVersion({ ...first, fingerprint: print("e"), name: "Small Mod", workshopId: "7654321", parent: null });
  await setParent(store, "7654321", "1234567");
  assert.deepEqual(modsBelow("7654321", await mods()).map(({ key }) => key), ["1234567"]);
  await assert.rejects(setParent(store, "7654321", "7654321"), (error) => error.status === 400);
  await assert.rejects(setParent(store, "game", null), (error) => error.status === 400);
});

test("each server's focus trees are a copy of their own, with a yes and no of their own", async (t) => {
  const { drop, seen, requests, decide, undo } = await world(t, { more: { steamDate: NOW - 9 * DAY } });
  assert.deepEqual(await drop(small, "b2", { big: BIG }), [...BIG, small.doubt]);
  assert.equal(await drop(tiny, "b9", { size: 777, onlyHere: true }), "only here");
  assert.deepEqual([await seen("40"), await seen("50"), await requests()], ["b2", "b9", ["b2"]]);
  await decide("b2", true);
  assert.deepEqual([await seen("99"), await seen("50")], ["b2", "b2"], "and an update for everyone is for everyone");
  await undo();
  assert.deepEqual([await seen("99"), await requests()], ["a1", []], "never something nobody said yes to");
});

test("undo passes over what never was for everyone", async (t) => {
  const { drop, seen, undo, decide, steamUpdates } = await world(t, { days: 5, more: { steamDate: NOW - 9 * DAY } });
  await drop(small, "b2");
  steamUpdates(4);
  assert.equal(await drop(host, "b3"), "live");
  await undo();
  assert.equal(await seen("99"), "a1");
  // The next update may bring the same map with better trees, without a question.
  steamUpdates(3);
  assert.equal(await drop(host, "b4"), "live");
  steamUpdates(2);
  await drop(host, "c5", { big: BIG });
  await decide("c5", false);
  steamUpdates(1);
  assert.equal(await drop(owner, "c6"), "live");
  await undo();
  assert.equal(await seen("99"), "b4");
});

test("an author who goes back to an older copy is asked about like anyone", async (t) => {
  const { drop, seen, mod, requests, decide, undo, steamUpdates } = await world(t, { days: 3, more: { steamDate: NOW - 9 * DAY } });
  assert.equal(await drop(host, "b2"), "live");
  steamUpdates(2);
  assert.deepEqual(await drop(host, "a1", { big: BIG }), BIG);
  assert.deepEqual([await seen("20"), await seen("99"), await requests()], ["a1", "b2", ["a1"]]);
  // While that waits, everyone can still go back to it by undoing the last one.
  await undo();
  assert.deepEqual([await seen("99"), await requests()], ["a1", []]);
  steamUpdates(1);
  assert.deepEqual(await drop(small, "a3"), [small.doubt]);
  await decide("a3", true);
  assert.deepEqual([await seen("99"), (await mod("99")).outdated], ["a3", false]);
});

test("a yes to newer focus trees leaves no older ones behind", async (t) => {
  const { drop, seen, requests, decide, steamUpdates } = await world(t, { days: 3, more: { steamDate: NOW - 9 * DAY } });
  await drop(small, "a2");
  steamUpdates(2);
  await drop(tiny, "a3");
  await decide("a3", true);
  assert.deepEqual([await seen("40"), await seen("99"), await requests()], ["a3", "a3", []]);
  // The other way round, the newer ones keep waiting.
  steamUpdates(1);
  await drop(small, "b4");
  steamUpdates(0);
  await drop(tiny, "b5");
  await decide("b4", true);
  assert.deepEqual([await seen("50"), await seen("99"), await requests()], ["b5", "b4", ["b5"]]);
});

test("what the owner brings back is welcome again from everyone", async (t) => {
  const { drop, seen, mod, undo } = await world(t, { more: { steamDate: NOW - 9 * DAY } });
  assert.equal(await drop(host, "a2"), "live");
  await undo();
  assert.equal(await drop(owner, "a2"), "live");
  assert.equal(await drop(other, "a1", { size: 777, onlyHere: true }), "only here");
  assert.equal(await drop(other, "a2"), "same");
  assert.deepEqual([await seen("30"), (await mod("30")).own], ["a2", false]);
});

test("a copy of one's own can become everyone's, and be given up again", async (t) => {
  const { drop, seen, mod, steamUpdates } = await world(t, { days: 3, more: { steamDate: NOW - 9 * DAY } });
  // A mod's developer tries the next version before it is on Steam.
  assert.equal(await drop(host, "b2", { size: 777, onlyHere: true }), "only here");
  steamUpdates(2, { size: 777 });
  assert.equal(await drop(host, "b2", { size: 777 }), "live");
  assert.deepEqual([await seen("99"), (await mod("99")).outdated], ["b2", false]);

  steamUpdates(1);
  assert.deepEqual(await drop(small, "c3", { size: 777 }), [small.doubt]);
  assert.equal(await drop(small, "b2", { size: 400, onlyHere: true }), "same");
  assert.equal(await seen("40"), "b2", "back on everyone's, also while its own waits");
});

test("the next update ends every copy of one's own", async (t) => {
  const { drop, seen, mod, steamUpdates } = await world(t, { days: 5, more: { steamDate: NOW - 9 * DAY } });
  await drop(small, "b2");
  assert.equal(await drop(other, "a5", { size: 400, onlyHere: true }), "only here");
  assert.equal(await drop(other, "b2"), "live");
  assert.deepEqual([await seen("30"), (await mod("30")).own], ["b2", false]);
  // Also one that only changes focus trees.
  assert.equal(await drop(other, "c4", { size: 400, onlyHere: true }), "only here");
  steamUpdates(4);
  assert.equal(await drop(host, "b6"), "live");
  assert.equal(await seen("30"), "b6");
});

test("the owner can try out what they said no to, and it still is a no", async (t) => {
  const { drop, seen, requests, undo, steamUpdates } = await world(t, { more: { steamDate: NOW - 9 * DAY } });
  assert.equal(await drop(host, "b2"), "live");
  await undo();
  assert.equal(await drop(owner, "b2", { onlyHere: true }), "only here");
  assert.deepEqual([await seen("10"), await seen("99")], ["b2", "a1"]);
  await assert.rejects(drop(host, "b2"), /took this copy back/);
  // The author publishes the same files once more.
  steamUpdates(-1);
  const again = ["GameMaster's owner took these files back before."];
  assert.deepEqual(await drop(host, "b2"), again);
  assert.deepEqual(await drop(other, "b2"), again);
  assert.deepEqual([await seen("30"), await seen("99"), await requests()], ["b2", "a1", ["b2"]]);
});

test("files that wait for a small server go live once a bigger one has them", async (t) => {
  const { drop, seen, requests } = await world(t, { more: { steamDate: NOW - 9 * DAY } });
  await drop(host, "b2", { onlyHere: true });
  assert.deepEqual(await drop(small, "b2"), [small.doubt]);
  assert.equal(await drop(host, "b2"), "live");
  assert.deepEqual([await seen("99"), await requests()], ["b2", []]);
});

test("a choice that an update ended doesn't come back when others send the same files", async (t) => {
  const { drop, seen, steamUpdates } = await world(t, { days: 3, more: { steamDate: NOW - 9 * DAY } });
  assert.equal(await drop(other, "c1", { size: 400, onlyHere: true }), "only here");
  assert.equal(await drop(host, "b1"), "live");
  steamUpdates(2);
  assert.deepEqual(await drop(small, "c1"), [small.doubt]);
  assert.deepEqual([await seen("30"), await seen("40"), await seen("99")], ["b1", "c1", "b1"]);
});

test("making room never takes what a server uses or the owner is asked about", async (t) => {
  const { store, drop, seen, requests, steamUpdates } = await world(t, { days: 5, more: { steamDate: NOW - 9 * DAY } });
  await drop(host, "b2");
  steamUpdates(4);
  await drop(host, "c3");
  steamUpdates(3);
  await drop(host, "d4");
  await drop(other, "a1", { size: 400, onlyHere: true });
  steamUpdates(2);
  await drop(small, "e5");
  const parts = await store.parts();
  store.parts = async () => [...parts, { fingerprint: print("0"), name: "texts-0", size: 9e9, putAt: Date.now() }];
  const removed = (await tidyLibrary(store)).map((version) => printOf(version)[0]);
  assert.deepEqual(removed, ["b"]);
  assert.deepEqual([await seen("30"), await seen("40"), await seen("99"), await requests()], ["a1", "e5", "d4", ["e5"]]);
});

// What the server does with things our own page would never send.
const letters = (map, trees, more = {}) => ({
  fingerprint: map, name: "Big Mod", workshopId: "1234567", isGame: false, files: [{ name: "texts-0", size: 3 }], filesDate: NOW, size: 500,
  focuses: { fingerprint: trees, files: [{ name: "trees-0", size: 3 }], filesDate: NOW, whole: true }, ...more,
});
async function upload(store, who, body) {
  const bytes = new Uint8Array([7, 7, 7]);
  const sha = Buffer.from(await crypto.subtle.digest("SHA-256", bytes)).toString("hex");
  for (const [print, name] of [[body.fingerprint, "texts-0"], [body.focuses.fingerprint, "trees-0"]]) await acceptFile(store, who, new UploadMeter(), print, name, bytes, sha);
}

test("no numbers a page makes up can take the place of something in the library", async (t) => {
  const { store, post } = await world(t);
  const before = await store.versions();
  for (const { fingerprint } of before) {
    const body = letters(fingerprint.slice(0, 32) + "0".repeat(32), fingerprint.slice(32) + "0".repeat(32), { onlyHere: true });
    await upload(store, tiny, body);
    await post(tiny, body);
  }
  await tidyLibrary(store);
  const after = await store.versions();
  for (const version of before) assert.deepEqual(after.find((other) => idOf(other) === idOf(version)), version);
  for (const [letter, name] of [["a", "texts-0"], ["1", "trees-0"]]) {
    assert.deepEqual([...await store.readFile(print(letter), name, 0, 3)], [1, 2, 3], "and its files are what they were");
  }
});

test("files that one server sent never become another server's", async (t) => {
  const { drop, contents, seen, requests, decide } = await world(t, { more: { steamDate: NOW - 9 * DAY } });
  assert.equal(await drop(tiny, "b2", { onlyHere: true, contents: "bad" }), "only here");
  assert.deepEqual(await drop(small, "b2", { contents: "two" }), [small.doubt]);
  assert.equal(await drop(host, "b2", { contents: "yes" }), "live");
  assert.deepEqual([await contents(), await seen("50"), await requests()], ["yes", "b2", []]);
  // Also when the owner is asked: about the files of the server known best.
  const other = await world(t, { more: { steamDate: NOW - 9 * DAY } });
  await other.drop(tiny, "b2", { contents: "bad" });
  assert.deepEqual(await other.drop(host, "b2", { big: BIG, contents: "yes" }), BIG);
  assert.deepEqual(await other.requests(), ["b2"], "one question for the same update");
  await other.decide("b2", true);
  assert.equal(await other.contents(), "yes");
  assert.deepEqual(await other.requests(), []);
  assert.equal(await decide("b2", true).catch(({ status }) => status), 404);
});

test("a no is for everyone who sent the same", async (t) => {
  const { drop, seen, requests, decide } = await world(t, { more: { steamDate: NOW - 9 * DAY } });
  await drop(small, "b2");
  await drop(tiny, "b2");
  assert.deepEqual([await seen("40"), await seen("50"), await requests()], ["b2", "b2", ["b2"]]);
  await decide("b2", false);
  assert.deepEqual([await seen("40"), await seen("50"), await requests()], ["a1", "a1", []]);
  await assert.rejects(drop(host, "b2"), /took this copy back/);
});

test("files sent under another mod's number stay that mod's", async (t) => {
  const { store, drop, post, seen } = await world(t, { more: { steamDate: NOW - 9 * DAY } });
  assert.equal(await drop(host, "b2"), "live");
  const mine = { name: "My Tiny Mod", updated: NOW, size: 77 };
  const body = letters(print("a"), print("1"), { name: "My Tiny Mod", workshopId: "7654321", size: 77 });
  await upload(store, host, body);
  await post(host, body, mine);
  assert.equal(await seen("99"), "b2");
  assert.equal(liveCopy(await store.versions(), "7654321"), null, "and a new mod is asked about");
});

test("only the owner changes what a mod goes on top of", async (t) => {
  const { store, post, mod } = await world(t);
  const [game] = await store.versions();
  await store.saveVersion({ ...game, fingerprint: print("e"), name: "Main Mod", workshopId: "7654321", isGame: false });
  const body = letters(print("a"), print("1"), { parent: "7654321" });
  await post(tiny, body);
  assert.equal((await mod("99")).parent, null);
  await post(owner, body);
  assert.equal((await mod("99")).parent, "7654321");
});

test("making room doesn't forget what the owner said no to", async (t) => {
  const { store, drop, seen, undo, steamUpdates } = await world(t, { days: 3, more: { steamDate: NOW - 9 * DAY } });
  await drop(host, "b2");
  await undo();
  const parts = await store.parts();
  const { parts: real } = store;
  store.parts = async () => [...parts, { fingerprint: print("0"), name: "texts-0", size: 9e9, putAt: Date.now() }];
  assert.deepEqual((await tidyLibrary(store)).map(nameOf), ["b2"]);
  store.parts = real;
  assert.equal(await store.fileSize(placeOf(host.guildId, print("b")), "texts-0"), null, "its files are gone");
  await assert.rejects(drop(host, "b2"), /took this copy back/);
  await assert.rejects(drop(other, "b2"), /took this copy back/);
  steamUpdates(-1);
  assert.deepEqual(await drop(host, "b2", { contents: "new" }), ["GameMaster's owner took these files back before."]);
  assert.deepEqual([await seen("20"), await seen("99")], ["b2", "a1"]);
});

test("taking an update back also ends the question a smaller server asked about it", async (t) => {
  const { drop, seen, requests, undo } = await world(t, { more: { steamDate: NOW - 9 * DAY } });
  assert.deepEqual(await drop(small, "b2"), [small.doubt]);
  assert.equal(await drop(host, "b2"), "live");
  await undo();
  assert.deepEqual([await seen("40"), await seen("99"), await requests()], ["a1", "a1", []]);
});

test("a server's own copy can be sent again after half of it was taken back", async (t) => {
  const { drop, seen, undo, contents } = await world(t, { more: { steamDate: NOW - 9 * DAY } });
  await drop(host, "b2", { contents: "bad" });
  assert.equal(await drop(other, "b3", { onlyHere: true }), "only here");
  await undo();
  assert.deepEqual([await seen("30"), await seen("99")], ["b3", "a1"]);
  assert.equal(await drop(other, "b3", { contents: "own" }), "live");
  assert.deepEqual([await seen("99"), await contents()], ["b3", "own"], "with its own files, not those that were taken back");
});

test("a mod is up to date again once anyone confirms it, whatever others were asked", async (t) => {
  const { drop, mod, steamUpdates } = await world(t, { more: { steamDate: NOW - 9 * DAY } });
  assert.deepEqual(await drop(host, "b2", { big: BIG }), BIG);
  assert.equal(await drop(owner, "b2"), "live");
  steamUpdates(-1);
  assert.equal((await mod("99")).outdated, true);
  assert.equal(await drop(small, "b2"), "same");
  assert.equal((await mod("99")).outdated, false);
});
