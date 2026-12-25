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
import { Bucket, readBucketSettings, signRequest, UsedUpError } from "../src/lib/modLibrary/bucket.ts";
import { DiskCache } from "../src/lib/modLibrary/diskCache.ts";
import { libraryAccess } from "../src/lib/modLibrary/libraryAccess.ts";
import { acceptFile, acceptVersion, newId, placeOf, readRange, tidyLibrary, UploadMeter } from "../src/lib/modLibrary/libraryRequests.ts";
import { BucketLibraryStore, getLibraryStore, LocalLibraryStore } from "../src/lib/modLibrary/libraryStore.ts";
import { groupVersions, LIBRARY_LIMIT, liveCopy, matchSaveMods, PART_SIZE, PERSON_LIMIT } from "../src/lib/modLibrary/libraryTypes.ts";
import { compareMaps, describeChanges } from "../src/lib/modLibrary/mapChanges.ts";
import { DamagedPackError, makePack, openPack, planPack } from "../src/lib/modLibrary/modPack.ts";
import { fetchNeeded, fetchSteamMods } from "../src/lib/modLibrary/steamUpdates.ts";
import { baseGame, memoryFolder, saveText, tga, toBytes } from "./support/fakeGame.mjs";

const asIs = async (bytes) => bytes;
const textsOf = (parts) => [...parts].filter(([name]) => name.startsWith("texts-")).map(([, part]) => part);

async function pack(folder, convert = asIs) {
  const plan = await planPack(folder);
  const { parts } = await makePack(folder, plan, convert);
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

test("animated pictures are cut to one frame when a mod is added", async () => {
  const seen = [];
  const animated = mod({
    "interface/animated.gfx": 'spriteTypes = { frameAnimatedSpriteType = { name = "GFX_portrait_moving" texturefile = "gfx//leaders//aaa//moving.tga" noOfFrames = 3 } }',
    "gfx/leaders/AAA/moving.dds": tga(12, 4),
  });
  await pack(animated, async (bytes, frames) => {
    seen.push([bytes.length, frames]);
    return bytes;
  });
  assert.deepEqual(seen.filter(([, frames]) => frames !== 1), [[tga(12, 4).length, 3]]);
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
  const onSteam = (updated) => new Map([["1234567", { name: "Mod", updated, size: 1 }]]);
  const mods = groupVersions([old, version(), local, game], onSteam(100));
  assert.deepEqual(mods.map((entry) => [entry.key, entry.versions.length, entry.outdated]), [["game", 1, false], ["name:homemade", 1, false], ["1234567", 2, false]]);
  assert.equal(mods[2].name, "Mod", "an older copy added later does not become the current one");
  assert.equal(groupVersions([version()], onSteam(101))[0].outdated, true);
  assert.equal(groupVersions([version({ steamDate: 101 })], onSteam(101))[0].outdated, false, "Steam's own date goes before the files'");
  const { found, missing } = matchSaveMods(["old name", "Homemade ", "Unknown"], mods);
  assert.deepEqual([found.map((entry) => entry.key), missing], [["1234567", "name:homemade"], ["Unknown"]]);
});

test("Steam is asked for names, dates and sizes, and hidden mods are left out", async () => {
  const asked = [];
  const steam = async (url, { body }) => {
    const ids = [...body].filter(([key]) => key.startsWith("published")).map(([, id]) => id);
    asked.push(ids.length);
    return Response.json({ response: { publishedfiledetails: ids.map((id) => (id === "55555" ? { publishedfileid: id, result: 9 } : { publishedfileid: id, result: 1, time_updated: 5, title: ` Mod ${id} `, file_size: "123" })) } });
  };
  const many = Array.from({ length: 130 }, (_, index) => String(100000 + index));
  const mods = await fetchSteamMods([...many, "55555", "100000", "not a number"], steam);
  assert.deepEqual(asked, [100, 31]);
  assert.equal(mods.size, 130);
  assert.deepEqual(mods.get("100001"), { name: "Mod 100001", updated: 5000, size: 123 });
  assert.equal((await fetchSteamMods([], steam)).size, 0);
  const page = '<div class="panel">id=999999</div><div class="requiredItemsContainer" id="RequiredItems"><a href="https://steamcommunity.com/workshop/filedetails/?id=2790635823"></a><a href="x/filedetails/?id=820260968"></a></div><div class="panel"><a href="x/filedetails/?id=1234567"></a></div>';
  assert.deepEqual(await fetchNeeded("3342783457", async () => new Response(page)), ["2790635823", "820260968"]);
  assert.deepEqual(await fetchNeeded("820260968", async () => new Response("<html></html>")), []);
  await assert.rejects(fetchSteamMods(["100000"], async () => new Response("", { status: 503 })));
});

const settings = { keyId: "id", appKey: "secret", bucket: "my-bucket", endpoint: "s3.eu-central-003.backblazeb2.com" };

/** Backblaze in memory. `trouble` can answer instead, to play a bad day.
 * Like the real one it keeps what a file held before. */
function fakeBackblaze(trouble = () => null) {
  const files = new Map();
  const before = new Map();
  const version = (key) => `v${before.get(key)?.length ?? 0}-${key}`;
  const asked = [];
  const request = async (url, { method, headers, body }) => {
    asked.push(`${method} ${url.pathname}${url.search}`);
    const bad = trouble(asked.length);
    if (bad) return bad;
    assert.match(headers.authorization, /^AWS4-HMAC-SHA256 Credential=id\/\d{8}\/eu-central-003\/s3\/aws4_request, /);
    const key = decodeURIComponent(url.pathname).replace(/^\/my-bucket\/?/, "");
    if (method === "PUT") {
      if (files.has(key)) before.set(key, [...(before.get(key) ?? []), files.get(key)]);
      files.set(key, new Uint8Array(body));
      return new Response();
    }
    if (method === "DELETE") {
      assert.equal(url.searchParams.get("versionId"), version(key), "without a version, B2 only hides the file");
      const back = before.get(key)?.pop();
      if (back) files.set(key, back);
      else files.delete(key);
      return new Response(null, { status: 204 });
    }
    if (key === "") {
      const all = [...files.keys()].filter((name) => name.startsWith(url.searchParams.get("prefix"))).sort();
      const start = Number(url.searchParams.get("continuation-token") ?? 0);
      const some = all.slice(start, start + 2);
      const more = start + 2 < all.length;
      return new Response(`<ListBucketResult><IsTruncated>${more}</IsTruncated>${more ? `<NextContinuationToken>${start + 2}</NextContinuationToken>` : ""}${some
        .map((name) => `<Contents><Key>${name}</Key><Size>${files.get(name).length}</Size><ETag>&quot;${Buffer.from(files.get(name)).toString("base64").replaceAll("=", "")}&quot;</ETag><LastModified>2026-12-23T10:00:00.000Z</LastModified></Contents>`)
        .join("")}</ListBucketResult>`);
    }
    const bytes = files.get(key);
    if (!bytes) return new Response(null, { status: 404 });
    const range = /^bytes=(\d+)-(\d+)$/.exec(headers.range ?? "");
    if (method === "HEAD") return new Response(null, { headers: { "content-length": String(bytes.length), "x-amz-version-id": version(key) } });
    return new Response(range ? bytes.slice(Number(range[1]), Number(range[2]) + 1) : bytes, { status: range ? 206 : 200 });
  };
  return { files, asked, bucket: new Bucket(settings, request, async () => {}) };
}

async function tempDisk(t, limit = 1e9) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "mod-disk-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  return Object.assign(new DiskCache(root, limit), { folder: root });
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
  // B2's own words (2026-12-23), so that hosts are told to wait instead of to try again.
  const usedUp = fakeBackblaze(() => new Response(
    "<Error><Code>AccessDenied</Code><Message>Cannot download file, download bandwidth or transaction (Class B) cap exceeded. See the Caps &amp; Alerts page to increase your cap.</Message></Error>",
    { status: 403 },
  ));
  await assert.rejects(usedUp.bucket.get("a"), UsedUpError);
  await assert.rejects(usedUp.bucket.size("a"), UsedUpError);
});

test("a removed file doesn't come back as it was before", async () => {
  const { bucket, files } = fakeBackblaze();
  for (const byte of [1, 2, 3]) await bucket.put("map-list/a.json", new Uint8Array([byte]));
  await bucket.put("map-list/b.json", new Uint8Array([1]));
  await bucket.remove("map-list/a.json");
  assert.deepEqual([...files.keys()], ["map-list/b.json"]);
  await bucket.remove("map-list/a.json");
});

test("the bucket's list is only read again where it changed", async (t) => {
  const { bucket, asked, files } = fakeBackblaze();
  const store = new BucketLibraryStore(bucket, await tempDisk(t));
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
  const store = kind === "folder" ? new LocalLibraryStore(root) : new BucketLibraryStore(fakeBackblaze().bucket, await tempDisk(t));
  const print = "a".repeat(64);
  const bytes = new Uint8Array([1, 2, 3]);
  const sha = Buffer.from(await crypto.subtle.digest("SHA-256", bytes)).toString("hex");
  const body = { fingerprint: print, name: " Mod ", workshopId: "1234567", isGame: false, files: [{ name: "texts-0", size: 3 }], filesDate: 100 };
  const refused = (status, work) => assert.rejects(work, (error) => error.status === status);
  const niko = { id: "42", name: "Niko", guildId: "1" };
  const accept = (to, sent, now) => acceptVersion(to, { ...niko, isOwner: true, doubt: null }, sent, "hidden", now);
  const meter = new UploadMeter();

  assert.deepEqual(await store.versions(), []);
  await refused(424, accept(store, body, 1000));
  await refused(400, acceptFile(store, niko, meter, print, "texts-0", bytes, "0".repeat(64)));
  await refused(400, acceptFile(store, niko, meter, print, "texts-0", bytes, null));
  await refused(413, acceptFile(store, niko, meter, print, "texts-0", new Uint8Array(PART_SIZE + 1), sha));
  for (const [where, name] of [[print, "../versions.json"], [print, "texts-0/../x"], ["../" + print.slice(3), "texts-0"], [print, "notes"]]) {
    await refused(404, acceptFile(store, niko, meter, where, name, bytes, sha));
  }
  await acceptFile(store, niko, meter, print, "texts-0", bytes, sha);
  await refused(424, accept(store, { ...body, files: [{ name: "texts-0", size: 4 }] }, 1000));
  for (const wrong of [
    null, { ...body, fingerprint: "x" }, { ...body, name: " " }, { ...body, name: "x".repeat(201) }, { ...body, workshopId: "1; drop" }, { ...body, isGame: "yes" },
    { ...body, filesDate: "today" }, { ...body, files: [] }, { ...body, files: [{ name: "pictures-0", size: 3 }] }, { ...body, files: [body.files[0], body.files[0]] },
    { ...body, files: [{ name: "../x", size: 3 }] }, { ...body, files: [null] },
  ]) await refused(400, accept(store, wrong, 1000));
  assert.deepEqual(await store.versions(), []);

  const { version: added, added: isNew } = await accept(store, { ...body, filesDate: 5000 }, 1000);
  const place = (letter) => placeOf("1", letter.repeat(64));
  const isAt = { fingerprint: place("a"), print };
  assert.deepEqual(added, { ...body, ...isAt, id: newId({ ...body, ...isAt }), name: "Mod", filesDate: 1000, addedAt: 1000, liveAt: 1000, addedBy: niko }, "a clock running ahead is corrected");
  await refused(409, acceptFile(store, niko, meter, print, "texts-0", bytes, sha));
  assert.equal(isNew, true);
  const again = await accept(store, { ...body, name: "Renamed", filesDate: 1500 }, 2000);
  assert.deepEqual([again.version.filesDate, again.added], [1500, false]);
  assert.deepEqual(await store.versions(), [{ ...added, filesDate: 1500 }], "only the date of a known version moves");
  assert.equal((await accept(store, { ...body, filesDate: 5 }, 2000)).version.filesDate, 1500);
  assert.deepEqual([...(await store.readFile(place("a"), "texts-0", 1, 2))], [2, 3]);

  // Focus trees come along with a new version, or later with a known map: then
  // the two are a copy of their own.
  const pack = (letter, size = 3, filesDate = 100) => ({ fingerprint: letter.repeat(64), files: [{ name: "trees-0", size }], filesDate });
  await refused(424, accept(store, { ...body, focuses: pack("7") }, 2000));
  await acceptFile(store, niko, meter, "7".repeat(64), "trees-0", bytes, sha);
  await refused(424, accept(store, { ...body, focuses: pack("7", 4) }, 2000));
  for (const wrong of [null, {}, pack("x"), { ...pack("7"), files: [] }, { ...pack("7"), files: [{ name: "icons-0", size: 3 }] }, { ...pack("7"), files: body.files }, { ...pack("7"), filesDate: "x" }]) {
    await refused(400, accept(store, { ...body, focuses: wrong }, 2000));
  }
  assert.equal((await store.versions())[0].focuses, undefined);
  const stored = (letter) => ({ ...pack(letter), fingerprint: place(letter), print: letter.repeat(64) });
  const withTrees = await accept(store, { ...body, focuses: { ...pack("7"), more: 1 }, filesDate: 5 }, 2000);
  assert.deepEqual([withTrees.added, withTrees.trees], [true, true]);
  assert.deepEqual((await store.versions()).sort((a, b) => a.addedAt - b.addedAt), [
    { ...added, filesDate: 1500 }, { ...added, id: withTrees.version.id, filesDate: 5, addedAt: 2000, liveAt: 2000, focuses: stored("7") },
  ]);
  await refused(409, acceptFile(store, niko, meter, "7".repeat(64), "trees-0", bytes, sha));
  assert.equal(await store.fileSize(place("7"), "trees-0"), 3);
  await acceptFile(store, niko, meter, "8".repeat(64), "trees-0", bytes, sha);
  const treesOf = async (focuses, now) => {
    const { version, added, trees } = await accept(store, { ...body, filesDate: 1600, focuses }, now);
    return [liveCopy(await store.versions(), "1234567").focuses.print[0], version.focuses.print[0], added, trees];
  };
  assert.deepEqual(await treesOf(pack("8", 3, 110), 3001), ["8", "8", true, true], "other trees are another copy, and the old one stays for open pages");
  assert.deepEqual(await treesOf(pack("7", 3, 120), 3002), ["7", "7", false, false], "and back again, without sending them twice");

  const repacked = await accept(store, { ...body, focuses: pack("7", 4, 125) }, 3003);
  assert.deepEqual(repacked.version.focuses, stored("7"), "the stored files count");

  // Two hosts sending the same pack: browsers zip differently, so one at a time.
  const other = { ...niko, id: "43" };
  await acceptFile(store, niko, meter, "6".repeat(64), "trees-0", bytes, sha);
  await refused(423, acceptFile(store, other, meter, "6".repeat(64), "trees-0", bytes, sha));
  assert.equal(meter.mayStore(place("6"), other.id, Date.now() + 4 * 60_000), false);
  assert.equal(meter.mayStore(place("6"), other.id, Date.now() + 6 * 60_000), true, "the first one went away");

  // Two hosts at the same moment: neither undoes what the other one did.
  await acceptFile(store, niko, meter, "9".repeat(64), "trees-0", bytes, sha);
  await Promise.all([accept(store, { ...body, focuses: pack("9", 3, 130) }, 4000), accept(store, { ...body, focuses: pack("9", 3, 130), filesDate: 3500 }, 4001)]);
  const both = liveCopy(await store.versions(), "1234567");
  assert.deepEqual([both.focuses.print[0], both.filesDate], ["9", 3500]);

  const before = (await store.versions()).length;
  const more = ["b", "c", "d", "e"].map((letter) => version({ fingerprint: letter.repeat(64) }));
  await Promise.all(more.map((entry) => store.saveVersion(entry)));
  assert.equal((await store.versions()).length, before + 4, "several hosts adding at once lose nothing");
});

test("a mod is downloaded once for everyone, in stretches", async (t) => {
  const { bucket, files, asked } = fakeBackblaze();
  const disk = await tempDisk(t);
  const print = "a".repeat(64);
  const pictures = Uint8Array.from({ length: 700_000 }, (_, index) => index % 251);
  const texts = Uint8Array.from({ length: 600_000 }, (_, index) => index % 7);
  files.set(`mods/${print}/pictures-0`, pictures).set(`mods/${print}/texts-0`, texts);
  const host = async (store) => {
    const places = [[0, 10], [5000, 6000], [262_000, 400], [699_990, 10], [300_000, 9]];
    const read = await Promise.all(places.map(([start, size]) => store.readFile(print, "pictures-0", start, size)));
    for (const [index, [start, size]] of places.entries()) assert.deepEqual(read[index], pictures.slice(start, start + size));
    assert.deepEqual(new Uint8Array(await store.readFile(print, "texts-0", 0, texts.length)), texts);
  };
  const store = new BucketLibraryStore(bucket, disk);
  await host(store);
  assert.equal(asked.length, 4, "three stretches of pictures, and the texts in one go");
  await host(store);
  await host(new BucketLibraryStore(bucket, new DiskCache(disk.folder, 1e9)));
  assert.equal(asked.length, 4, "nothing again, not for the next host and not after a restart");

  // Added again after it was removed, its pictures may lie elsewhere in the file.
  await store.removeFile(print, "pictures-0");
  await assert.rejects(store.readFile(print, "pictures-0", 0, 10), /gone/);
  await store.putFile(print, "pictures-0", new Uint8Array(20).fill(9));
  assert.deepEqual([...(await store.readFile(print, "pictures-0", 0, 3))], [9, 9, 9]);
});

test("the disk keeps the most used files, inside its size", async (t) => {
  const disk = await tempDisk(t, 100);
  let loads = 0;
  const load = (size, value = 1) => async () => ((loads += 1), new Uint8Array(size).fill(value));
  await Promise.all(Array.from({ length: 10 }, () => disk.get("a", load(40))));
  assert.equal(loads, 1, "ten at once share one download");
  await disk.get("b", load(40));
  await disk.get("a", load(40));
  await disk.get("c", load(40));
  assert.deepEqual((await fs.readdir(disk.folder)).sort(), ["a", "c"], "b was used the least");
  assert.equal((await disk.get("huge", load(101))).length, 101);
  assert.deepEqual((await fs.readdir(disk.folder)).sort(), ["a", "c"], "too big to keep, but still answered");
  assert.equal(await disk.get("missing", async () => null), null);
  await assert.rejects(disk.get("bad", async () => { throw new Error("offline"); }), /offline/);
  assert.equal((await disk.get("bad", load(5))).length, 5, "a failed download isn't remembered");
  for (const name of ["../a", "a/b", ""]) assert.throws(() => disk.get(name, load(1)), /Not a name/);

  // Left by an earlier run: one cut short, one half written, and too much in all.
  await fs.writeFile(path.join(disk.folder, "a"), new Uint8Array(3));
  loads = 0;
  assert.equal((await disk.get("a", load(40))).length, 40);
  assert.equal(loads, 1, "a file of another size isn't trusted");
  await fs.writeFile(path.join(disk.folder, "d.123.tmp"), "half");
  const smaller = new DiskCache(disk.folder, 50);
  await smaller.get("e", load(1));
  const left = await fs.readdir(disk.folder);
  assert.ok(!left.some((name) => name.endsWith(".tmp")) && left.includes("e"));
  assert.ok((await Promise.all(left.map(async (name) => (await fs.stat(path.join(disk.folder, name))).size))).reduce((sum, size) => sum + size, 0) <= 50);
});

test("without a usable disk every file still arrives", async (t) => {
  const { folder } = await tempDisk(t);
  await fs.writeFile(path.join(folder, "file"), "not a folder");
  const warned = t.mock.method(console, "warn", () => {});
  const disk = new DiskCache(path.join(folder, "file"), 100);
  for (const name of ["a", "a", "b"]) assert.equal((await disk.get(name, async () => new Uint8Array(4))).length, 4);
  await disk.forget("a");
  assert.equal(warned.mock.callCount(), 1, "said once, not for every file");
});

test("hosts and mod developers of any server get in, nobody else", () => {
  const server = (id, more = {}) => ({ id, isHost: false, roleIds: new Set(["10"]), developerRoles: ["77"], ...more });
  const developer = { roleIds: new Set(["10", "77"]) };
  assert.equal(libraryAccess([], "1"), null);
  assert.equal(libraryAccess([server("1"), server("2", { developerRoles: [] })], "1"), null, "a member without either role");
  assert.deepEqual(libraryAccess([server("1", { isHost: true })], "1"), { guildId: "1", as: "host" });
  assert.deepEqual(libraryAccess([server("1", developer)], "1"), { guildId: "1", as: "developer" });
  assert.equal(libraryAccess([server("1", { roleIds: new Set(["77"]), developerRoles: [] })], "1"), null, "another server's role number means nothing here");
  assert.deepEqual(libraryAccess([server("1", { isHost: true, ...developer })], "1"), { guildId: "1", as: "host" });
  // The log goes to the server picked in the header, if they count there.
  assert.deepEqual(libraryAccess([server("1", { isHost: true }), server("2", developer)], "2"), { guildId: "2", as: "developer" });
  assert.deepEqual(libraryAccess([server("1"), server("2", developer)], "1"), { guildId: "2", as: "developer" });
});

test("the library stays inside the free storage", async (t) => {
  const { bucket, files } = fakeBackblaze();
  const store = new BucketLibraryStore(bucket, await tempDisk(t));
  const niko = { id: "42", name: "Niko", guildId: "1" };
  const bytes = new Uint8Array([1, 2, 3]);
  const sha = Buffer.from(await crypto.subtle.digest("SHA-256", bytes)).toString("hex");
  const send = (meter, print = "a") => acceptFile(store, niko, meter, print.repeat(64), "texts-0", bytes, sha);

  const meter = new UploadMeter();
  assert.ok(meter.add("42", PERSON_LIMIT - 2, 0));
  assert.equal(meter.add("42", 3, 1000), false, "too much for one day");
  assert.ok(meter.add("43", 3, 1000), "others are not affected");
  assert.ok(meter.add("42", 3, 25 * 3600_000), "a day later it is fine again");
  meter.add("42", PERSON_LIMIT - 1);
  await assert.rejects(send(meter), (error) => error.status === 429);

  // Pretend sizes: the list says how big a file is.
  const parts = store.parts.bind(store);
  const big = new Map([["mods/f/x", LIBRARY_LIMIT - 2]]);
  store.parts = async () => [...(await parts()), ...[...big.values()].map((size) => ({ fingerprint: "f".repeat(64), name: "texts-0", size, putAt: Date.now() }))];
  await assert.rejects(send(new UploadMeter()), (error) => error.status === 507);
  assert.equal(files.size, 0, "nothing was stored");
  big.clear();
  await send(new UploadMeter());
  assert.equal(files.size, 1);
});

for (const kind of ["folder", "bucket"]) test(`tidying removes what is left over, and old copies only when space runs low (${kind})`, async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "mod-library-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const { bucket, files } = fakeBackblaze();
  const store = kind === "folder" ? new LocalLibraryStore(root) : new BucketLibraryStore(bucket, await tempDisk(t));
  const put = async (letter, more) => {
    await store.putFile(letter.repeat(64), "texts-0", new Uint8Array([1, 2, 3]));
    if (more) await store.saveVersion(version({ fingerprint: letter.repeat(64), files: [{ name: "texts-0", size: 3 }], ...more }));
  };
  // Four copies of one mod, the only copy of another, and one never listed.
  for (const [index, letter] of ["a", "b", "c", "d"].entries()) await put(letter, { workshopId: "1234567", filesDate: index + 1 });
  await put("e", { workshopId: "7654321", filesDate: 0 });
  await put("f");
  // The trees of a alone, those b and c share, some d had before, and e's that
  // went missing.
  const trees = (letter) => ({ fingerprint: letter.repeat(64), files: [{ name: "trees-0", size: 3 }], filesDate: 1 });
  for (const letter of ["1", "2", "3", "4"]) await store.putFile(letter.repeat(64), "trees-0", new Uint8Array([1, 2, 3]));
  for (const [letter, now, before] of ["a1", "b2", "c2", "d43", "e5"]) {
    const known = (await store.versions()).find((entry) => entry.fingerprint[0] === letter);
    await store.saveVersion({ ...known, focuses: trees(now), ...(before && { earlier: [trees(before)] }) });
  }
  const left = async () => [...new Set((await store.parts()).map((part) => part.fingerprint[0]))].sort().join("");
  const putAt = (await store.parts())[0].putAt;

  assert.deepEqual(await tidyLibrary(store, new Set(), putAt + 1000), []);
  assert.equal(await left(), "1234abcdef", "someone may still be sending f");
  assert.equal((await store.versions()).find((entry) => entry.fingerprint[0] === "e").focuses, undefined, "so that they can be sent again");
  assert.deepEqual(await tidyLibrary(store, new Set(), putAt + 2 * 86400_000), []);
  assert.equal(await left(), "1234abcde");

  const real = store.parts.bind(store);
  store.parts = async () => (await real()).map((part) => ({ ...part, size: part.fingerprint[0] === "e" ? LIBRARY_LIMIT : part.size }));
  const removed = await tidyLibrary(store, new Set(), putAt + 2 * 86400_000);
  assert.deepEqual(removed.map((entry) => entry.fingerprint[0]), ["a", "b"], "the two newest of a mod always stay");
  assert.equal(await left(), "24cde", "c still has the trees it shared with b, d only its newest");
  assert.deepEqual((await store.versions()).map((entry) => entry.fingerprint[0]).sort(), ["c", "d", "e"]);
  if (kind === "bucket") assert.equal(files.size, 8, "three copies, their three list entries and two packs of trees");
});

test("pieces of a file, and a switched-off library without storage on the live site", () => {
  assert.deepEqual(readRange("bytes=0-9", 100), { start: 0, end: 9 });
  assert.deepEqual(readRange("bytes=90-", 100), { start: 90, end: 99 });
  assert.deepEqual(readRange("bytes=90-500", 100), { start: 90, end: 99 });
  for (const wrong of ["bytes=100-120", "bytes=9-3", "bytes=-5", "bytes=0-1,5-6", "items=0-1", ""]) assert.equal(readRange(wrong, 100), null, wrong);
  const before = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  for (const name of Object.keys(process.env).filter((key) => key.startsWith("B2_LIBRARY_"))) delete process.env[name];
  assert.equal(getLibraryStore(), null);
  if (before === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = before;
});
