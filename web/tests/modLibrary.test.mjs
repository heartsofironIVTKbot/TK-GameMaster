// Run from web\:  node --test tests/modLibrary.test.mjs
// The mod library: trimmed copies of mods, what changed between versions,
// the Steam check and what the server accepts (2026-12-23).
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { buildCustomMap, openMapSource } from "../src/lib/mapReader/customMap.ts";
import { GameFiles } from "../src/lib/mapReader/gameFiles.ts";
import { readSave } from "../src/lib/mapReader/saveData.ts";
import { Bucket, readBucketSettings, signRequest } from "../src/lib/modLibrary/bucket.ts";
import { acceptFile, acceptVersion, readRange } from "../src/lib/modLibrary/libraryRequests.ts";
import { BucketLibraryStore, getLibraryStore, LocalLibraryStore } from "../src/lib/modLibrary/libraryStore.ts";
import { groupVersions, matchSaveMods, PART_SIZE } from "../src/lib/modLibrary/libraryTypes.ts";
import { compareMaps, describeChanges } from "../src/lib/modLibrary/mapChanges.ts";
import { DamagedPackError, makePack, openPack, planPack } from "../src/lib/modLibrary/modPack.ts";
import { fetchSteamDates } from "../src/lib/modLibrary/steamUpdates.ts";
import { baseGame, memoryFolder, saveText, tga, toBytes } from "./support/fakeGame.mjs";

const asIs = async (bytes) => bytes;
const textsOf = (parts) => [...parts].filter(([name]) => name.startsWith("texts-")).map(([, part]) => part);

async function pack(folder, convert = asIs) {
  const plan = await planPack(folder);
  const parts = await makePack(folder, plan, convert);
  const readPart = async (name, start, size) => new Uint8Array(await parts.get(name).slice(start, start + size).arrayBuffer());
  return { plan, parts, readPart, open: () => openPack(plan.fingerprint, textsOf(parts), readPart) };
}

const mod = (changes = {}) =>
  memoryFolder("777", {
    "descriptor.mod": 'name = "Test Mod" remote_file_id = "7777777"',
    "common/ideas/more.txt": 'ideas = { country = { grim_nation = { picture = grim modifier = { stability_factor = -0.1 } } } }',
    "common/national_focus/tree.txt": "focus_tree = { }",
    "localisation/english/more_l_english.yml": 'l_english:\n grim_nation:0 "Grim Nation"\n',
    "localisation/french/more_l_french.yml": 'l_french:\n grim_nation:0 "Triste"\n',
    "interface/more.gfx": 'spriteTypes = { spriteType = { name = "GFX_grim" texturefile = "gfx/interface/odd/grim.dds" } }',
    "gfx/interface/odd/grim.dds": tga(4, 4),
    "gfx/interface/odd/button.dds": tga(4, 4),
    "gfx/flags/medium/DDD.tga": tga(41, 26),
    "gfx/flags/medium/AAA_neutrality.tga": tga(41, 26),
    "gfx/flags/AAA_neutrality.tga": tga(82, 52, [1, 2, 3]),
    ...changes,
  });

test("a trimmed copy gives exactly the same map as the mod's folder", async () => {
  const [game, extra] = await Promise.all([pack(baseGame()), pack(mod())]);
  const plain = await openMapSource(await GameFiles.open(baseGame(), [mod()]));
  const copied = await openMapSource(await GameFiles.open(await game.open(), [await extra.open()]));
  const save = readSave(toBytes(saveText({ mods: ["Test Mod"], countries: "" }).replace("proud_nation civ", "proud_nation grim_nation civ")));
  for (const situation of [null, save]) {
    const map = await buildCustomMap(copied, situation);
    assert.deepEqual(map, await buildCustomMap(plain, situation));
    for (const picture of map.pictures) {
      assert.deepEqual(await copied.files.read(picture), await plain.files.read(picture), picture);
      assert.ok((await copied.files.read(picture)).length > 0, picture);
    }
  }
  const { AAA, DDD } = (await buildCustomMap(copied, save)).nations;
  assert.equal(AAA.spirits.find((spirit) => spirit.id === "grim_nation").icon, "gfx/interface/odd/grim.dds");
  assert.equal(DDD.flag, "gfx/flags/medium/ddd.tga", "a flag that only exists small is kept");
});

test("a copy leaves out what no map shows, but remembers which pictures exist", async () => {
  const { plan, open } = await pack(mod());
  const kept = [...plan.texts, ...plan.pictures].map((file) => file.path);
  for (const gone of ["common/national_focus/tree.txt", "localisation/french/more_l_french.yml", "gfx/interface/odd/button.dds", "gfx/flags/medium/AAA_neutrality.tga"]) {
    assert.equal(kept.includes(gone), false, gone);
  }
  assert.deepEqual(plan.otherPictures.sort(), ["gfx/flags/medium/AAA_neutrality.tga", "gfx/interface/odd/button.dds"]);
  const opened = await open();
  assert.ok(opened.files.includes("gfx/interface/odd/button.dds"));
  assert.equal((await opened.read("gfx/interface/odd/button.dds")).length, 0);
  assert.deepEqual(
    { ...opened.info, fingerprint: "" },
    { format: 1, name: "Test Mod", workshopId: "7777777", isGame: false, fingerprint: "" },
  );
  assert.equal((await planPack(baseGame())).isGame, true);
});

test("the same version always gets the same fingerprint, any change a new one", async () => {
  const fingerprint = async (folder) => (await planPack(folder)).fingerprint;
  const original = await fingerprint(mod());
  const shuffled = mod();
  shuffled.files = [...shuffled.files].reverse();
  assert.equal(await fingerprint(shuffled), original);
  assert.equal(await fingerprint(mod({ "common/national_focus/tree.txt": "changed", "gfx/interface/odd/button.dds": tga(8, 8) })), original);
  assert.notEqual(await fingerprint(mod({ "common/ideas/more.txt": "ideas = { }" })), original);
  assert.notEqual(await fingerprint(mod({ "gfx/flags/AAA_neutrality.tga": tga(82, 52, [1, 2, 4]) })), original, "a redrawn flag");
});

test("pictures are spread over parts and found again", async () => {
  const large = 3 * 1024 * 1024;
  const names = ["a", "b", "c", "d", "e"].map((name) => `gfx/leaders/${name}.dds`);
  const folder = memoryFolder("9", {
    "descriptor.mod": 'name = "Big"',
    ...Object.fromEntries(names.map((name, index) => [name, tga(2, 2, [index, 0, 0])])),
    "gfx/leaders/broken.dds": "not a picture",
  });
  const convert = async (bytes) => (bytes.length > 20 ? new Uint8Array(large).fill(bytes[20]) : null);
  const { parts, open } = await pack(folder, convert);
  assert.deepEqual([...parts.keys()].sort(), ["pictures-0", "pictures-1", "pictures-2", "texts-0"]);
  for (const part of parts.values()) assert.ok(part.size <= PART_SIZE);
  const opened = await open();
  for (const [index, name] of names.entries()) {
    const bytes = await opened.read(name);
    assert.equal(bytes.length, large);
    assert.ok(bytes[0] === index && bytes[large - 1] === index, name);
  }
  assert.ok(opened.files.includes("gfx/leaders/broken.dds"));
  assert.equal((await opened.read("gfx/leaders/broken.dds")).length, 0);
});

test("a damaged or swapped copy is refused", async () => {
  const [one, other] = await Promise.all([pack(mod()), pack(mod({ "common/ideas/more.txt": "ideas = { }" }))]);
  const [zipped] = textsOf(one.parts);
  const bytes = new Uint8Array(await zipped.arrayBuffer());
  const flipped = bytes.slice();
  flipped[Math.floor(bytes.length / 2)] ^= 1;
  const bad = [[], [new Blob([flipped])], [zipped.slice(0, bytes.length - 20)], [new Blob(["hello"])], textsOf(other.parts)];
  for (const [index, texts] of bad.entries()) {
    await assert.rejects(openPack(one.plan.fingerprint, texts, one.readPart), DamagedPackError, `case ${index}`);
  }
  assert.equal((await one.open()).name, "Test Mod");
});

test("a host sees what an update changes", async () => {
  const labels = { "localisation/english/labels_l_english.yml": 'l_english:\n MODIFIER_STABILITY_FACTOR:0 "Stability"\n stability_factor:0 "Stability"\n' };
  const build = async (changes) => buildCustomMap(await openMapSource(await GameFiles.open(baseGame({ ...labels, ...changes }), [])), null);
  const before = await build();
  assert.deepEqual(describeChanges(compareMaps(before, await build())), []);
  const after = await build({
    "history/states/2-Two.txt": "state = { id = 2 name = \"STATE_2\" provinces = { 3 } history = { owner = AAA } }",
    "history/states/7-Seven.txt": "state = { id = 7 name = \"STATE_7\" provinces = { 8 9 } history = { owner = EEE } }",
    "common/country_tags/01_more.txt": 'EEE = "countries/EEE.txt"',
    "common/countries/EEE.txt": "color = { 1 2 3 }",
    "history/countries/EEE - Epsilon.txt": "capital = 7 set_politics = { ruling_party = neutrality } set_popularities = { neutrality = 100 }",
    "common/ideas/spirits.txt": "ideas = { country = { proud_nation = { picture = proud modifier = { stability_factor = 0.2 } } } economy = { law = yes civilian_economy = { default = yes } } }",
  });
  const changes = compareMaps(before, after);
  assert.deepEqual(changes.newNations.map((nation) => nation.tag), ["EEE"]);
  assert.deepEqual(changes.goneNations.map((nation) => nation.tag), ["BBB"]);
  assert.deepEqual(changes.states.map((state) => [state.id, state.before, state.after]), [[2, "Free State (BBB)", "Kingdom of Alpha"], [7, "nobody", "EEE"]]);
  assert.deepEqual([changes.newStates, changes.goneStates, changes.redrawn], [[], [], []]);
  const alpha = changes.nations.find((nation) => nation.tag === "AAA").changes;
  assert.deepEqual(alpha.find((change) => change.field === "Spirit changed"), { field: "Spirit changed", before: "Proud Nation", after: "Proud Nation" });
  assert.deepEqual(alpha.find((change) => change.field === "Stability"), { field: "Stability", before: "74%", after: "84%" });
  const lines = describeChanges(changes);
  assert.ok(lines.includes("1 new nation: EEE"));
  assert.ok(lines.includes("2 states changed owner: State 2 (Free State (BBB) → Kingdom of Alpha), State 7 (nobody → EEE)"));
});

const version = (fields) => ({
  fingerprint: "a".repeat(64), name: "Mod", workshopId: "1234567", isGame: false, files: [{ name: "texts-0", size: 3 }], filesDate: 100, addedAt: 1, ...fields,
});

test("the newest copy counts, and Steam's date tells when it is outdated", () => {
  const old = version({ fingerprint: "b".repeat(64), filesDate: 50, addedAt: 9, name: "Old Name" });
  const game = version({ fingerprint: "c".repeat(64), isGame: true, workshopId: null, name: "Hearts of Iron IV" });
  const local = version({ fingerprint: "d".repeat(64), workshopId: null, name: "Homemade" });
  const mods = groupVersions([old, version(), local, game], new Map([["1234567", 100]]));
  assert.deepEqual(mods.map((entry) => [entry.key, entry.versions.length, entry.outdated]), [["game", 1, false], ["name:homemade", 1, false], ["1234567", 2, false]]);
  assert.equal(mods[2].name, "Mod", "an older copy added later does not become the current one");
  assert.equal(groupVersions([version()], new Map([["1234567", 101]]))[0].outdated, true);
  const { found, missing } = matchSaveMods(["old name", "Homemade ", "Unknown"], mods);
  assert.deepEqual([found.map((entry) => entry.key), missing], [["1234567", "name:homemade"], ["Unknown"]]);
});

test("Steam is asked for dates only, and hidden mods are left out", async () => {
  const asked = [];
  const steam = async (url, { body }) => {
    const ids = [...body].filter(([key]) => key.startsWith("published")).map(([, id]) => id);
    asked.push(ids.length);
    return Response.json({ response: { publishedfiledetails: ids.map((id) => (id === "55555" ? { publishedfileid: id, result: 9 } : { publishedfileid: id, result: 1, time_updated: 5 })) } });
  };
  const many = Array.from({ length: 130 }, (_, index) => String(100000 + index));
  const dates = await fetchSteamDates([...many, "55555", "100000", "not a number"], steam);
  assert.deepEqual(asked, [100, 31]);
  assert.equal(dates.size, 130);
  assert.equal(dates.get("100001"), 5000);
  assert.equal((await fetchSteamDates([], steam)).size, 0);
  await assert.rejects(fetchSteamDates(["100000"], async () => new Response("", { status: 503 })));
});

const settings = { keyId: "id", appKey: "secret", bucket: "my-bucket", endpoint: "s3.eu-central-003.backblazeb2.com" };

/** Backblaze in memory. `trouble` can answer instead, to play a bad day. */
function fakeBackblaze(trouble = () => null) {
  const files = new Map();
  const asked = [];
  const request = async (url, { method, headers, body }) => {
    asked.push(`${method} ${url.pathname}${url.search}`);
    const bad = trouble(asked.length);
    if (bad) return bad;
    assert.match(headers.authorization, /^AWS4-HMAC-SHA256 Credential=id\/\d{8}\/eu-central-003\/s3\/aws4_request, /);
    const key = decodeURIComponent(url.pathname).replace(/^\/my-bucket\/?/, "");
    if (method === "PUT") {
      files.set(key, new Uint8Array(body));
      return new Response();
    }
    if (key === "") {
      const all = [...files.keys()].filter((name) => name.startsWith(url.searchParams.get("prefix"))).sort();
      const start = Number(url.searchParams.get("continuation-token") ?? 0);
      const some = all.slice(start, start + 2);
      const more = start + 2 < all.length;
      return new Response(`<ListBucketResult><IsTruncated>${more}</IsTruncated>${more ? `<NextContinuationToken>${start + 2}</NextContinuationToken>` : ""}${some
        .map((name) => `<Contents><Key>${name}</Key><Size>${files.get(name).length}</Size><ETag>&quot;${Buffer.from(files.get(name)).toString("base64").replaceAll("=", "")}&quot;</ETag></Contents>`)
        .join("")}</ListBucketResult>`);
    }
    const bytes = files.get(key);
    if (!bytes) return new Response(null, { status: 404 });
    const range = /^bytes=(\d+)-(\d+)$/.exec(headers.range ?? "");
    if (method === "HEAD") return new Response(null, { headers: { "content-length": String(bytes.length) } });
    return new Response(range ? bytes.slice(Number(range[1]), Number(range[2]) + 1) : bytes, { status: range ? 206 : 200 });
  };
  return { files, asked, bucket: new Bucket(settings, request, async () => {}) };
}

test("requests to the bucket are signed the way Amazon documents it", () => {
  const empty = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
  const key = { keyId: "AKIAIOSFODNN7EXAMPLE", appKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY", region: "us-east-1" };
  const headers = { host: "examplebucket.s3.amazonaws.com", "x-amz-content-sha256": empty, "x-amz-date": "20130524T000000Z" };
  const sign = (url, more = {}) => signRequest(key, { method: "GET", url: new URL(url), headers: { ...headers, ...more } });
  assert.match(sign("https://examplebucket.s3.amazonaws.com/test.txt", { range: "bytes=0-9" }), /Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41$/);
  assert.match(sign("https://examplebucket.s3.amazonaws.com/?max-keys=2&prefix=J"), /Signature=34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7$/);
});

test("the bucket's settings: all, none, or a clear complaint", () => {
  const env = { B2_LIBRARY_KEY_ID: "id", B2_LIBRARY_APP_KEY: " secret ", B2_LIBRARY_BUCKET: "my-bucket", B2_LIBRARY_ENDPOINT: "https://s3.eu-central-003.backblazeb2.com/" };
  assert.deepEqual(readBucketSettings(env), settings);
  assert.equal(readBucketSettings({}), null);
  assert.throws(() => readBucketSettings({ ...env, B2_LIBRARY_APP_KEY: "" }), /missing: B2_LIBRARY_APP_KEY$/);
  assert.throws(() => readBucketSettings({ ...env, B2_LIBRARY_ENDPOINT: "evil.example" }), /not a Backblaze address/);
});

test("the bucket on a bad day: tries again, then says so without details", async () => {
  const busy = fakeBackblaze((count) => (count < 3 ? new Response("", { status: 503 }) : null));
  await busy.bucket.put("a", new Uint8Array([1]));
  assert.equal(busy.asked.length, 3);
  const offline = fakeBackblaze(() => { throw new TypeError("fetch failed"); });
  await assert.rejects(offline.bucket.get("a"), /could not be reached/);
  assert.equal(offline.asked.length, 4);
  const denied = fakeBackblaze(() => new Response("<Error><Code>AccessDenied</Code><Message>key 0012345</Message></Error>", { status: 403 }));
  await assert.rejects(denied.bucket.list("versions/"), { message: "The mod library's storage refused to list (403, AccessDenied)" });
  assert.equal(denied.asked.length, 1, "a refusal is final");
});

test("the bucket's list is only read again where it changed", async () => {
  const { bucket, asked, files } = fakeBackblaze();
  const store = new BucketLibraryStore(bucket);
  assert.equal(await store.saveCodes(), null);
  files.set("save-codes.json", new TextEncoder().encode('{"20000":"date"}'));
  assert.deepEqual(await store.saveCodes(), { 20000: "date" });
  const all = ["a", "b", "c"].map((letter) => version({ fingerprint: letter.repeat(64) }));
  for (const entry of all) await store.saveVersion(entry);
  assert.deepEqual(await store.versions(), all, "also past the first page");
  asked.length = 0;
  await store.versions();
  assert.equal(asked.length, 2, "two pages of the list, no entries");
  assert.equal(await store.fileSize("a".repeat(64), "texts-0"), 3);
  assert.equal(asked.length, 2, "sizes of listed files are known");
  assert.equal(await store.fileSize("a".repeat(64), "texts-1"), null);
  await store.saveVersion({ ...all[1], filesDate: 7 });
  assert.equal((await store.versions())[1].filesDate, 7);
});

for (const kind of ["folder", "bucket"]) test(`the server only stores whole, honest, new versions (${kind})`, async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "mod-library-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const store = kind === "folder" ? new LocalLibraryStore(root) : new BucketLibraryStore(fakeBackblaze().bucket);
  const print = "a".repeat(64);
  const bytes = new Uint8Array([1, 2, 3]);
  const sha = Buffer.from(await crypto.subtle.digest("SHA-256", bytes)).toString("hex");
  const body = { fingerprint: print, name: " Mod ", workshopId: "1234567", isGame: false, files: [{ name: "texts-0", size: 3 }], filesDate: 100 };
  const refused = (status, work) => assert.rejects(work, (error) => error.status === status);

  assert.deepEqual(await store.versions(), []);
  await refused(409, acceptVersion(store, body, 1000));
  await refused(400, acceptFile(store, print, "texts-0", bytes, "0".repeat(64)));
  await refused(400, acceptFile(store, print, "texts-0", bytes, null));
  await refused(413, acceptFile(store, print, "texts-0", new Uint8Array(PART_SIZE + 1), sha));
  for (const [where, name] of [[print, "../versions.json"], [print, "texts-0/../x"], ["../" + print.slice(3), "texts-0"], [print, "notes"]]) {
    await refused(404, acceptFile(store, where, name, bytes, sha));
  }
  await acceptFile(store, print, "texts-0", bytes, sha);
  await refused(409, acceptVersion(store, { ...body, files: [{ name: "texts-0", size: 4 }] }, 1000));
  for (const wrong of [
    null, { ...body, fingerprint: "x" }, { ...body, name: " " }, { ...body, name: "x".repeat(201) }, { ...body, workshopId: "1; drop" }, { ...body, isGame: "yes" },
    { ...body, filesDate: "today" }, { ...body, files: [] }, { ...body, files: [{ name: "pictures-0", size: 3 }] }, { ...body, files: [body.files[0], body.files[0]] },
    { ...body, files: [{ name: "../x", size: 3 }] }, { ...body, files: [null] },
  ]) await refused(400, acceptVersion(store, wrong, 1000));
  assert.deepEqual(await store.versions(), []);

  const added = await acceptVersion(store, { ...body, filesDate: 5000 }, 1000);
  assert.deepEqual(added, { ...body, name: "Mod", filesDate: 1000, addedAt: 1000 }, "a clock running ahead is corrected");
  await refused(409, acceptFile(store, print, "texts-0", bytes, sha));
  assert.equal((await acceptVersion(store, { ...body, name: "Renamed", filesDate: 1500 }, 2000)).filesDate, 1500);
  assert.deepEqual(await store.versions(), [{ ...added, filesDate: 1500 }], "only the date of a known version moves");
  assert.equal((await acceptVersion(store, { ...body, filesDate: 5 }, 2000)).filesDate, 1500);
  assert.deepEqual([...(await store.readFile(print, "texts-0", 1, 2))], [2, 3]);

  const more = ["b", "c", "d", "e"].map((letter) => version({ fingerprint: letter.repeat(64) }));
  await Promise.all(more.map((entry) => store.saveVersion(entry)));
  assert.equal((await store.versions()).length, 5, "several hosts adding at once lose nothing");
});

test("pieces of a file, and nothing at all on the live site", () => {
  assert.deepEqual(readRange("bytes=0-9", 100), { start: 0, end: 9 });
  assert.deepEqual(readRange("bytes=90-", 100), { start: 90, end: 99 });
  assert.deepEqual(readRange("bytes=90-500", 100), { start: 90, end: 99 });
  for (const wrong of ["bytes=100-120", "bytes=9-3", "bytes=-5", "bytes=0-1,5-6", "items=0-1", ""]) assert.equal(readRange(wrong, 100), null, wrong);
  const before = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  assert.equal(getLibraryStore(), null);
  if (before === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = before;
});
