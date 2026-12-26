// Run from web\:  node --test tests/mapReader.test.mjs
// The custom map reader, tried on a tiny made-up game where every right
// answer is known (2026-12-23).
import assert from "node:assert/strict";
import { test } from "node:test";
import { isGame, openPickedFile, readDropped, sortPickedFiles } from "../src/lib/mapReader/browserFolder.ts";
import { buildCustomMap, openMapSource } from "../src/lib/mapReader/customMap.ts";
import { groupDoubts, needsLook } from "../src/lib/mapReader/doubts.ts";
import { GameFiles, isUsefulFile, readModInfo } from "../src/lib/mapReader/gameFiles.ts";
import { readPicture } from "../src/lib/mapReader/pictures.ts";
import { readSave, SaveFormatError } from "../src/lib/mapReader/saveData.ts";
import { toSiteMap } from "../src/lib/mapReader/siteShape.ts";
import { signedArea } from "../src/lib/mapReader/stateShapes.ts";
import { parseTextString } from "../src/lib/mapReader/textFormat.ts";
import { baseGame, definitionCsv, memoryFolder, provinceOf, provincesBmp, saveText, SQUARE, TEST_CODES, tga, toBinary, toBytes, WORLD } from "./support/fakeGame.mjs";

const read = (options) => readSave(toBytes(saveText(options)));
const openStack = async (mods = [], changes = {}) => openMapSource(await GameFiles.open(baseGame(changes), mods));
const kinds = (map, tag) => map.doubts.filter((doubt) => doubt.tag === tag).map((doubt) => doubt.kind);
const featureOf = (map, tag) => map.map.features.find((feature) => feature.properties.tag === tag);
/** Land minus holes must be this many squares of the drawing. Outlines are
 * smoothed by up to half a pixel, so on average a quarter along the way. */
function assertSquares(feature, expected) {
  const { tag } = feature.properties;
  let area = 0;
  let length = 0;
  for (const polygon of feature.geometry.coordinates) {
    for (const [index, ring] of polygon.entries()) {
      area += Math.abs(signedArea(ring)) * (index === 0 ? 1 : -1);
      for (let i = 1; i < ring.length; i++) length += Math.hypot(ring[i][0] - ring[i - 1][0], ring[i][1] - ring[i - 1][1]);
    }
  }
  const off = Math.abs(area - expected * SQUARE ** 2);
  assert.ok(off <= length / 4, `${tag}: ${area / SQUARE ** 2} squares instead of ${expected}`);
}

test("game text: comments, quotes, kinds of blocks and a stray bracket", () => {
  const root = parseTextString('\ufeffa = 1 # note } \nname = "x # \\"y\\" }" color = rgb { 1 2 3 } list = { A B } } after = yes a = 2 limit = { num > 3 }');
  assert.deepEqual(root.all("a"), ["1", "2"]);
  assert.equal(root.text("name"), 'x # "y" }');
  assert.deepEqual(root.block("color").items(), ["rgb", "1", "2", "3"]);
  assert.deepEqual(root.block("list").items(), ["A", "B"]);
  assert.equal(root.text("after"), "yes");
  assert.equal(root.block("limit").text("num"), ">3");
});

test("a save reads the same as text and as numbers", () => {
  const text = saveText({ mods: ["My Mod"] });
  const fromText = readSave(toBytes(text));
  const fromNumbers = readSave(toBinary(text), TEST_CODES);
  assert.equal(fromText.format, "text");
  assert.equal(fromNumbers.format, "binary");
  assert.deepEqual({ ...fromNumbers, format: null }, { ...fromText, format: null });
  assert.equal(fromText.date, "1938.4.21");
  assert.deepEqual(fromText.mods, ["My Mod"]);
  assert.equal(fromText.states.find((state) => state.id === 7).owner, null);
  assert.deepEqual([...fromText.countries.keys()], ["AAA", "CCC", "DDD"], "BBB lost all its land");
  assert.equal(fromText.countries.get("AAA").parties[0].leader.name, "AAA_boss");
});

test("a damaged or wrong file is refused, never half read", () => {
  // The last line is a checksum; everything up to there is needed.
  const text = toBytes(saveText());
  for (let length = 7; length < text.length - 32; length += 13) {
    assert.throws(() => readSave(text.subarray(0, length)), /stops before its end/, `text cut to ${length} of ${text.length} bytes`);
  }
  const numbers = toBinary(saveText());
  for (let length = 7; length < numbers.length - 32; length += 13) {
    assert.throws(() => readSave(numbers.subarray(0, length), TEST_CODES), SaveFormatError, `numbers cut to ${length} of ${numbers.length} bytes`);
  }
  assert.throws(() => readSave(numbers), /can't be read right now/, "without the list of codes");
  assert.throws(() => readSave(toBytes("PK\u0003\u0004 zipped")), /Unzip it/);
  assert.throws(() => readSave(toBytes("a holiday photo")), /not a Hearts of Iron IV save/);
  assert.throws(() => readSave(new Uint8Array()), SaveFormatError);
});

test("random bytes in a save never hang or crash the reader", () => {
  const whole = toBinary(saveText());
  let seed = 7;
  const random = (below) => (seed = (seed * 48271) % 2147483647) % below;
  for (let round = 0; round < 400; round++) {
    const broken = whole.slice();
    for (let i = 0; i < 4; i++) broken[7 + random(broken.length - 7)] = random(256);
    try {
      readSave(broken, TEST_CODES);
    } catch (error) {
      assert.ok(error instanceof SaveFormatError, `${error.stack}`);
    }
  }
});

test("mods stack like in the game", async () => {
  const child = memoryFolder("2", {
    "descriptor.mod": 'name = "Child" dependencies = { "Parent" } replace_path = "history/units"',
    "common/ideas/a.txt": "child",
  });
  const parent = memoryFolder("1", {
    "descriptor.mod": 'name = "Parent" remote_file_id = "123"',
    "common/ideas/a.txt": "parent",
    "Common/Ideas/B.txt": "parent",
    "history/units/x.txt": "parent",
    "history/units/deep/y.txt": "parent",
  });
  const base = memoryFolder("base", {
    "common/ideas/a.txt": "base",
    "common/ideas/c.txt": "base",
    "dlc/dlc001_x/common/ideas/c.txt": "dlc",
    "integrated_dlc/dlc002_y/common/ideas/c.txt": "older dlc",
  });
  const files = await GameFiles.open(base, [child, parent]);
  const text = async (path) => new TextDecoder().decode((await files.read(path)) ?? new Uint8Array());
  assert.deepEqual(files.mods.map((mod) => mod.name), ["Parent", "Child"], "a mod comes after the mod it needs");
  assert.equal(await text("common/ideas/a.txt"), "child");
  assert.equal(await text("common/ideas/b.txt"), "parent", "capital letters do not matter");
  assert.equal(await text("common/ideas/c.txt"), "dlc");
  assert.equal(files.has("history/units/x.txt"), false, "replace_path empties the folder");
  assert.equal(files.has("history/units/deep/y.txt"), true, "but not the folders inside it");
  assert.equal(files.mods[0].workshopId, "123");
});

test("a mod that doesn't say its Workshop number has it from Steam's folder", async () => {
  const numberOf = async (folder, descriptor) => (await readModInfo(memoryFolder(folder, { "descriptor.mod": descriptor }))).workshopId;
  assert.equal(await numberOf("1826643372", 'name = "Equestria at War"'), "1826643372");
  assert.equal(await numberOf("1826643372", 'name = "Copy" remote_file_id = "7777777"'), "7777777", "its own word goes first");
  assert.equal(await numberOf("my mod", 'name = "Homemade"'), null);
  assert.equal(await numberOf("1936", 'name = "Homemade"'), null, "a year is not a number of Steam's");
});

test("picking a folder of mods gives one entry per mod", async () => {
  const file = (path) => ({ name: path.split("/").pop(), webkitRelativePath: path, size: 10, text: async () => "inside" });
  const several = await sortPickedFiles([
    file("394360/111/descriptor.mod"), file("394360/111/common/ideas/a.txt"), file("394360/111/music/loud.ogg"),
    file("394360/222/descriptor.mod"), file("394360/not-a-mod/common/ideas/a.txt"),
  ]);
  assert.deepEqual(await Promise.all(several.map(async (folder) => [folder.name, folder.descriptor, await folder.weigh(), [...(await folder.open()).files.keys()]])), [
    ["111", "inside", 30, ["descriptor.mod", "common/ideas/a.txt"]],
    ["222", "inside", 10, ["descriptor.mod"]],
  ]);
  const [one, ...none] = await sortPickedFiles([file("111/descriptor.mod"), file("111/gfx/flags/AAA.tga")]);
  assert.deepEqual([one.name, (await one.open()).files.size, none.length], ["111", 2, 0]);
  const names = async (...paths) => (await sortPickedFiles(paths.map(file))).map(({ name, descriptor }) => [name, descriptor]);
  assert.deepEqual(await names("workshop/content/394360/111/descriptor.mod", "workshop/content/281990/333/descriptor.mod"), [["111", "inside"]], "one of Steam's folders above it");
  assert.deepEqual(await names("Hearts of Iron IV/map/provinces.bmp", "Hearts of Iron IV/common/defines/00_defines.lua"), [["Hearts of Iron IV", null]]);
  assert.deepEqual(await names("Hearts of Iron IV/save games/a.hoi4", "Hearts of Iron IV/settings.txt"), [], "the one in Documents");
});

test("dropped folders are walked without opening what a map never needs", async () => {
  const listed = [];
  const file = (name) => ({ name, isFile: true, isDirectory: false, file: (done) => done({ name, size: 10, text: async () => "inside" }) });
  const folder = (name, inside) => ({
    name, isFile: false, isDirectory: true,
    createReader: () => {
      listed.push(name);
      // Like a real browser: a few at a time, then nothing.
      const left = [...inside];
      return { readEntries: (done) => done(left.splice(0, 2)) };
    },
  });
  const mod = (name) => folder(name, [file("descriptor.mod"), folder("common", [folder("ideas", [file("a.txt"), file("b.txt"), file("c.txt")])]), folder("music", [file("a.ogg")])]);
  const game = folder("Hearts of Iron IV", [
    file("hoi4.exe"), folder("sound", [file("a.wav")]), folder("map", [file("provinces.bmp"), file("heightmap.bmp")]),
    folder("common", [folder("defines", [file("00_defines.lua")])]), folder("gfx", [folder("models", [file("a.dds")]), folder("flags", [file("A.tga")])]),
  ]);
  const { folders: found, saves } = await readDropped(
    [game, mod("111"), folder("394360", [mod("222"), folder("junk", [file("a.txt")]), file("loose.txt")]), file("my.hoi4"), file("photo.png")],
  );
  assert.deepEqual(found.map(({ name, descriptor }) => [name, descriptor]), [["Hearts of Iron IV", null], ["111", "inside"], ["222", "inside"]]);
  assert.equal(listed.includes("ideas"), false, "nothing is opened before it is wanted");
  let counted = 0;
  const folders = await Promise.all(found.map((entry) => entry.open((files) => (counted += files))));
  assert.deepEqual(folders.map(isGame), [true, false, false]);
  assert.deepEqual([...folders[0].files.keys()].sort(), ["common/defines/00_defines.lua", "gfx/flags/A.tga", "map/provinces.bmp"]);
  assert.equal(folders[1].files.size, 4);
  assert.ok(counted >= 3 + 4 + 4);
  assert.deepEqual(saves.map((save) => save.name), ["my.hoi4"]);
  for (const name of ["sound", "models", "music"]) assert.equal(listed.includes(name), false, `${name} was opened`);
  assert.equal(await found[1].weigh(), 50, "Steam counts the music too");
  assert.equal(await (await openPickedFile(folders[1].files.get("descriptor.mod"))).text(), "inside");
  // One folder too high up, and the wrong ones.
  const names = async (...dropped) => (await readDropped(dropped)).folders.map(({ name, descriptor }) => [name, descriptor]);
  const workshop = folder("workshop", [folder("content", [folder("281990", [mod("333")]), folder("394360", [mod("222")])])]);
  const common = folder("common", [folder("Stellaris", [folder("common", []), folder("map", [])]), game]);
  for (const dropped of [workshop, folder("steamapps", [common, workshop]), folder("Steam", [folder("steamapps", [common, workshop])])]) {
    assert.deepEqual(await names(dropped), [["222", "inside"]], dropped.name);
  }
  assert.deepEqual(await names(common), [["Hearts of Iron IV", null]]);
  assert.deepEqual(await names(folder("Hearts of Iron IV", [folder("save games", []), folder("mod", [])])), [], "the one in Documents");
});

test("only files a map can need are kept", () => {
  for (const path of ["common/ideas/a.txt", "gfx/hoi4tgw_portraits/a.dds", "map/provinces.bmp", "dlc/dlc028/gfx/flags/a.tga", "localisation/replace/a.yml"]) {
    assert.equal(isUsefulFile(path), true, path);
  }
  for (const path of ["music/a.ogg", "gfx/models/a.dds", "gfx/loadingscreens/a.dds", "hoi4.exe", "map/heightmap.bmp", "sound/common/a.txt"]) {
    assert.equal(isUsefulFile(path), false, path);
  }
});

test("a save becomes a map: land, names, leaders, flags, numbers", async () => {
  const source = await openStack();
  const map = await buildCustomMap(source, read());
  assert.deepEqual(map.map.features.map((feature) => feature.properties.tag), ["AAA", "CCC", "DDD", "VOID"]);
  const { AAA, CCC, DDD } = map.nations;
  assert.equal(AAA.name, "Kingdom of Alpha");
  assert.equal(AAA.leaderName, "King Alf");
  assert.equal(AAA.flag, "gfx/flags/aaa_neutrality.tga");
  assert.equal(AAA.portrait, "gfx/leaders/aaa/boss.dds");
  assert.deepEqual(AAA.ideology, { key: "neutrality", name: "Non-Aligned", share: 60, breakdown: { neutrality: 60, democratic: 40 } });
  // 50 base + 10 spirit + 5 leader + 60% × 15 for the ruling party.
  assert.equal(AAA.stability, 74);
  assert.equal(AAA.warSupport, 35);
  assert.equal(AAA.industry.civilianFactories, 1 + 2 + 4);
  assert.deepEqual(AAA.spirits.map((spirit) => [spirit.name, spirit.description, spirit.icon]), [
    ["Proud Nation", "We are proud.", "gfx/interface/ideas/proud.dds"],
  ]);
  assert.equal(CCC.name, "Free State", "color codes are taken out");
  assert.equal(CCC.portrait, null);
  assert.ok(kinds(map, "CCC").includes("lost-portrait"));
  assert.equal(DDD.leaderName, "");
  assert.ok(kinds(map, "DDD").includes("no-leader"));
  assert.match(map.doubts.find(({ kind, tag }) => kind === "no-flag" && tag === "DDD").details[0], /no flag in `gfx\/flags` called .*`DDD`/);
  assert.deepEqual(featureOf(map, "VOID").properties, { tag: "VOID", name: "Void", slot_key: null, color: "#4b5563" });
});

test("shapes cover exactly the land they should", async () => {
  const map = await buildCustomMap(await openStack(), read());
  const count = (wanted) => [...WORLD.join("")].filter((letter) => wanted.includes(letter)).length;
  for (const [tag, provinces] of [["AAA", "abd"], ["CCC", "cf"], ["DDD", "e"], ["VOID", "gh"]]) {
    const feature = featureOf(map, tag);
    assertSquares(feature, count(provinces));
    for (const ring of feature.geometry.coordinates.flat()) {
      assert.deepEqual(ring[0], ring.at(-1), "outlines are closed");
      const corners = ring.slice(0, -1).map(String);
      assert.equal(new Set(corners).size, corners.length, `${tag}: an outline passes no point twice`);
    }
  }
  assert.equal(featureOf(map, "VOID").geometry.coordinates.length, 2, "two islands");
  const heights = featureOf(map, "AAA").geometry.coordinates.flat(2).map(([, y]) => y);
  assert.deepEqual([Math.min(...heights), Math.max(...heights)], [3 * SQUARE, 6 * SQUARE], "north is up");
  const [x, y] = map.capitals.AAA;
  assert.ok(x > SQUARE && x < 3 * SQUARE && y > 4 * SQUARE && y < 6 * SQUARE, "the capital lies in its own province, counted from the bottom");
});

/** A world of just AAA (province a) and BBB (province b, if drawn). */
async function drawTwo(rows) {
  const only = (letter) => `state = { id = ${letter === "a" ? 1 : 2} provinces = { ${provinceOf(letter, rows)} } history = { owner = ${letter === "a" ? "AAA" : "BBB"} } }`;
  const empty = Object.fromEntries([3, 4, 5, 6, 7].map((id) => [`history/states/${id}-${["Three", "Four", "Five", "Six", "Seven"][id - 3]}.txt`, ""]));
  const source = await openStack([], {
    ...empty,
    "map/definition.csv": definitionCsv(rows), "map/provinces.bmp": provincesBmp(rows),
    "history/states/1-One.txt": only("a"), "history/states/2-Two.txt": rows.join("").includes("b") ? only("b") : "",
  });
  return buildCustomMap(source, null);
}

test("land inside other land leaves a hole", async () => {
  const map = await drawTwo(["~~~~~", "~aaa~", "~aba~", "~aaa~", "~~~~~"]);
  assert.equal(featureOf(map, "AAA").geometry.coordinates[0].length, 2);
  assertSquares(featureOf(map, "AAA"), 8);
  assertSquares(featureOf(map, "BBB"), 1);
});

test("a lake that touches the sea at one corner does not tangle the outline", async () => {
  for (const rows of [
    ["~~~~~", "~aaa~", "~a~a~", "~aa~~", "~~~~~"],
    ["~~~~~", "~~aa~", "~a~a~", "~aaa~", "~~~~~"],
    ["~~~~~", "~~a~~", "~a~a~", "~~a~~", "~~~~~"],
  ]) {
    const feature = featureOf(await drawTwo(rows), "AAA");
    assertSquares(feature, rows.join("").replaceAll("~", "").length);
    for (const ring of feature.geometry.coordinates.flat()) {
      const corners = ring.slice(0, -1).map(String);
      assert.equal(new Set(corners).size, corners.length, `${rows.join("/")}: an outline passes no point twice`);
    }
  }
});

test("two starts on one day are told apart by the hour", async () => {
  const source = await openStack([], {
    "common/bookmarks/36.txt": 'bookmarks = { bookmark = { name = "WHOLE" date = 1936.1.1.12 default = yes } bookmark = { name = "WEST" date = 1936.1.1.20 } bookmark = { name = "LATER" date = 1939.8.14.12 } }',
    "history/states/2-Two.txt": 'state = { id = 2 name = "STATE_2" provinces = { ' + provinceOf("b") + " } history = { owner = BBB 1936.1.1.20 = { owner = AAA } } }",
  });
  assert.deepEqual(source.startDates.map(({ date }) => date), ["1936.1.1.12", "1936.1.1.20", "1939.8.14"]);
  assert.ok(featureOf(await buildCustomMap(source, null), "BBB"), "at noon the other start hasn't happened");
  assert.equal(featureOf(await buildCustomMap(source, null, "1936.1.1.20"), "BBB"), undefined);
});

test("without a save the mod's own opening is played", async () => {
  const source = await openStack();
  assert.deepEqual(source.startDates, [
    { name: "THE_START", date: "1936.1.1", isDefault: true },
    { name: "LATER", date: "1939.8.14", isDefault: false },
  ]);
  const early = await buildCustomMap(source, null);
  assert.equal(early.date, "1936.1.1");
  assert.equal(early.nations.AAA.stability, 74);
  assert.equal(early.nations.AAA.warSupport, 25, "an else inside its if");
  assert.equal(early.nations.AAA.resources.steel, 13, "10 in the ground, infrastructure adds 15% per level");
  assert.equal(early.nations.CCC.overlord, "AAA");
  assert.ok(kinds(early, null).includes("no-save"));
  assertSquares(featureOf(early, "BBB"), 4);
  const late = await buildCustomMap(source, null, "1939.8.14");
  assert.equal(late.nations.AAA.stability, 100, "90 + 10 + 5 + 9 stops at 100");
  // State 4 changes hands in January 1939.
  assertSquares(featureOf(late, "BBB"), 6);
});

test("a nation has its real spirit, not also the one that stands in for it, and always a ruling party", async () => {
  const beta = "capital = 2 set_popularities = { democratic = 20 neutrality = 80 } recruit_character = BBB_boss set_stability = 0.5 add_ideas = proud_nation";
  const nationsOf = async (changes) => (await buildCustomMap(await openMapSource(await GameFiles.open(baseGame(changes), [])), null)).nations;
  const { BBB, AAA } = await nationsOf({
    "history/countries/BBB - Beta.txt": `${beta} add_ideas = { crisis_fake empire } add_dynamic_modifier = { modifier = crisis_modifier } add_dynamic_modifier = { modifier = empire_unseen }`,
    "common/ideas/crisis.txt": "ideas = { country = { crisis_fake = { modifier = { stability_factor = -0.2 } } empire = { } } }",
    "common/dynamic_modifiers/crisis.txt": "crisis_modifier = { icon = GFX_idea_crisis stability_factor = -0.2 } empire_unseen = { }",
    "localisation/english/crisis_l_english.yml": 'l_english:\n crisis_fake:0 "Economic Crisis"\n crisis_modifier:0 "Economic Crisis"\n empire:0 "Empire"\n empire_unseen:0 "Empire"\n',
  });
  assert.deepEqual(BBB.spirits.map(({ id }) => id), ["proud_nation", "empire", "crisis_modifier"]);
  assert.equal(BBB.ideology.name, AAA.ideology.name, "neutrality, as its file names no ruling party");
  assert.match(BBB.leaderName, /./);
  assert.equal((await nationsOf({ "history/countries/BBB - Beta.txt": beta })).BBB.stability - BBB.stability, 20, "it counts once");
});

test("the order files are listed in changes nothing", async () => {
  // The leader's picture is given by name only, and three countries have it.
  const copies = Object.fromEntries(["zzz", "bbb", "aaa"].map((tag) => [`gfx/leaders/${tag}/shared.dds`, tga(4, 4)]));
  const base = baseGame(copies);
  const text = saveText().replace("gfx/leaders/aaa/boss.dds", "shared.dds").replace("gfx/leaders/ccc/boss.dds", "shared.dds");
  const maps = [];
  for (const files of [base.files, base.files.toReversed()]) {
    const source = await openMapSource(await GameFiles.open({ ...base, files }, []));
    maps.push(await buildCustomMap(source, readSave(toBytes(text))));
  }
  assert.equal(maps[0].nations.AAA.portrait, "gfx/leaders/aaa/shared.dds", "a country's own folder comes first");
  assert.equal(maps[0].nations.CCC.portrait, "gfx/leaders/aaa/shared.dds");
  assert.deepEqual(maps[1], maps[0]);
});

test("no two nations share a name", async () => {
  const map = await buildCustomMap(await openStack(), null);
  assert.equal(map.nations.BBB.name, "Free State (BBB)");
  assert.equal(map.nations.CCC.name, "Free State (CCC)");
  assert.equal(featureOf(map, "BBB").properties.slot_key, "Free State (BBB)");
});

test("colors: the game's own, unless neighbors would look the same", async () => {
  const map = await buildCustomMap(await openStack(), null);
  const color = (tag) => featureOf(map, tag).properties.color.toLowerCase();
  assert.equal(color("AAA"), "#c82828");
  assert.equal(color("BBB"), "#283cc8");
  assert.notEqual(color("DDD"), "#2a3ecb", "DDD touches BBB and was nearly the same blue");
  assert.ok(map.neighbors.DDD.includes("BBB") && map.neighbors.BBB.includes("DDD"), "hosts are warned about neighbors that look alike");
  assert.ok(Object.values(map.neighbors).flat().every((tag) => map.nations[tag]), "empty land is nobody's neighbor");
  assert.notEqual(color("CCC"), "#0ac80a", "a puppet wears a shade of its overlord's color");
  const parts = [1, 3, 5].map((at) => parseInt(color("CCC").slice(at, at + 2), 16));
  assert.ok(parts[0] > parts[1] * 1.5 && parts[0] > parts[2] * 1.5, `${color("CCC")} is still red`);
});

test("a mod's own rules count", async () => {
  const mod = memoryFolder("1", {
    "descriptor.mod": 'name = "Rules"',
    "common/defines/zz.lua": "NDefines.NCountry.BASE_STABILITY_PARTY_POPULARITY_FACTOR = 0\n-- NDefines.NCountry.BASE_STABILITY_PARTY_POPULARITY_FACTOR = 0.9",
  });
  const map = await buildCustomMap(await openStack([mod]), read({ mods: ["Rules"] }));
  assert.equal(map.nations.AAA.stability, 65);
  assert.deepEqual(map.mods, ["Rules"]);
});

test("a host is told what does not add up", async () => {
  const mod = memoryFolder("1", { "descriptor.mod": 'name = "Extra"' });
  const map = await buildCustomMap(await openStack([mod]), read({ mods: ["Missing One"], owners: { 99: "AAA" } }));
  const [missing, extra, changed] = groupDoubts(map.doubts);
  assert.deepEqual([missing.kind, missing.doubts[0].lines], ["missing-mods", ["Missing One"]]);
  assert.deepEqual([extra.kind, extra.doubts[0].lines], ["extra-mods", ["Extra"]]);
  assert.match(changed.about, /disagree about one state /);
  assert.match(changed.details.join(), /in the save, but not in `history\/states`: `99`/);
  await assert.rejects(
    async () => openMapSource(await GameFiles.open(memoryFolder("Documents", { "common/a.txt": "" }), [])),
    /game folder is the one called/,
  );
});

test("a spirit without a name is traced to the mod and the file", async () => {
  const idea = (id) => `ideas = { country = {\n# ${id} = { }\n\t${id} = { picture = proud } } }`;
  const parent = memoryFolder("1", {
    "descriptor.mod": 'name = "Parent"',
    "common/ideas/parent.txt": idea("AAA_old_pride"),
    "localisation/english/AAA_l_english.yml": '\ufeffl_english:\n AAA_old_pride:0 "Old Pride"\n',
  });
  const child = memoryFolder("2", {
    "descriptor.mod": 'name = "Child" dependencies = { "Parent" }',
    "common/ideas/child.txt": `${idea("AAA_new_pride")} ${idea("Glory")} ${idea("AAA_masses").replace("picture", 'name = "Army of the Masses" picture')}`,
    "localisation/english/AAA_l_english.yml": '\ufeffl_english:\n AAA_other:0 "Other"\n',
  });
  const save = read({ mods: ["Parent", "Child"] });
  save.countries.get("AAA").ideas.push("AAA_old_pride", "AAA_new_pride", "Glory", "AAA_masses");
  const map = await buildCustomMap(await openStack([parent, child]), save);
  const { lines, details } = map.doubts.find(({ kind }) => kind === "spirit-name");
  assert.deepEqual(lines, ['Here: "Old pride". In the game: `AAA_old_pride`', 'Here: "New pride". In the game: `AAA_new_pride`'], "the game shows Glory as Glory too");
  assert.equal(map.nations.AAA.spirits.at(-1).name, "Army of the Masses", "a name written out in the idea itself");
  assert.deepEqual(details, [
    "`AAA_old_pride`: made in `common/ideas/parent.txt` (Parent). Parent has a name for it in `localisation/english/AAA_l_english.yml`, but Child replaces that file and leaves this line out.",
    "`AAA_new_pride`: made in `common/ideas/child.txt` (Child). No English text file has a line for `AAA_new_pride`.",
  ]);
  assert.equal(map.doubts.filter(({ kind }) => kind === "spirit-name").some(needsLook), false, "nothing a host can do about it");
});

test("the same thing on many nations is said once", () => {
  const war = (tag) => ({ kind: "war", tag, details: ["same", tag] });
  const groups = groupDoubts([war("AAA"), { kind: "spirit-name", tag: "AAA", lines: ["a", "b"] }, war("BBB"), { kind: "no-name", tag: "CCC" }, { kind: "spirit-name", tag: "BBB", lines: ["c"] }]);
  assert.deepEqual(groups.map(({ kind, title }) => [kind, title]), [
    ["no-name", "A nation has no name"], ["spirit-name", "3 national spirits have no name in the game"], ["war", "2 nations are at war"],
  ]);
  assert.deepEqual(groups[2].details, ["same", "AAA", "BBB"]);
});

test("the finished map fits the live site", async () => {
  const custom = await buildCustomMap(await openStack(), read());
  const site = toSiteMap(custom, (path) => `/custom/${path}`, { flag: (tag) => `no-flag-${tag}`, portrait: (name, tag) => `no-face-${tag}` });
  const xs = site.map.features.flatMap((feature) => feature.geometry.coordinates.flat(2)).map(([x]) => x);
  const scale = 1408 / (WORLD[0].length * SQUARE);
  assert.ok(Math.abs(Math.min(...xs) - SQUARE * scale) < 0.01);
  assert.ok(Math.abs(site.capitals.AAA[0] - custom.capitals.AAA[0] * scale) < 0.01, "capitals move along with the land");
  const { AAA, DDD } = site.scenario.nations;
  assert.equal(AAA.flagUrl, "/custom/gfx/flags/aaa_neutrality.tga");
  assert.equal(AAA.nationalSpirits[0].iconUrl, "/custom/gfx/interface/ideas/proud.dds");
  assert.equal("icon" in AAA.nationalSpirits[0], false);
  assert.deepEqual(AAA.ideology.breakdown, { democratic: 40, fascism: 0, communism: 0, neutrality: 60 });
  assert.equal(DDD.flagUrl, "no-flag-DDD");
  assert.equal(DDD.leader.portraitUrl, "no-face-DDD");
});

test("a world of its own brings its regions, resources and size", async () => {
  const source = await openStack([], {
    "map/definition.csv": definitionCsv(WORLD, { a: 2, d: 2, c: 3, f: 1, e: 4 }),
    "map/continent.txt": "continents = { europe west_coast empty unused }",
    "common/resources/00_resources.txt": "resources = { water = { icon_frame = 1 } aluminium = { icon_frame = 2 } scrap_metal = { icon_frame = 3 } }",
    "history/states/1-One.txt": `state = { id = 1 provinces = { ${provinceOf("a")} } resources = { water = 7 aluminium = 3 steel = 9 } history = { owner = AAA } }`,
    "localisation/english/world_l_english.yml": 'l_english:\n europe:0 "Equus"\n empty:0 "None"\n PRODUCTION_MATERIALS_WATER:0 "£res Clean Water"\n country_resource_aluminium:0 "Mithril"\n',
  });
  const map = await buildCustomMap(source, null);
  const regions = Object.fromEntries(map.map.features.map(({ properties }) => [properties.tag, properties.region]));
  assert.deepEqual(regions, {
    AAA: "West coast", // Where its capital is. The mod gives it no name.
    BBB: "Equus",
    CCC: "Equus", // Its capital is on the "None" continent.
    DDD: "Unused",
    VOID: undefined,
  });
  assert.deepEqual(map.resources, { water: "Clean Water", aluminum: "Mithril", scrap_metal: "Scrap metal" });
  assert.deepEqual(map.nations.AAA.resources, { water: 7, aluminum: 3, scrap_metal: 0 });

  const site = toSiteMap(map, (path) => path, { flag: () => "", portrait: () => "" });
  assert.deepEqual(site.map.world_bounds, [0, 0, 1408, +((1408 * 7) / 9).toFixed(3)], "the sea around the land counts too");
  const [x] = site.map.open_at;
  assert.equal(Math.round(x), Math.round((1408 * 4) / 9), "it opens on the land people own, left of the middle");
  const colors = Object.values(site.scenario.resources).map(({ color }) => color);
  assert.equal(new Set(colors).size, colors.length, "every resource has its own color");

  const usual = await buildCustomMap(await openStack(), null);
  assert.deepEqual(Object.keys(usual.resources), ["oil", "aluminum", "rubber", "tungsten", "steel", "chromium", "coal"]);
});

test("of an animated picture only the first frame is kept", () => {
  const strip = tga(6, 2, [0, 0, 255]);
  // The first of three frames is red.
  for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]]) strip.set([0, 0, 255, 255], 18 + (y * 6 + x) * 4);
  const { pixels } = readPicture(strip, 3);
  assert.deepEqual([pixels.width, pixels.height], [2, 2]);
  assert.deepEqual([...pixels.data], [255, 0, 0, 255, 255, 0, 0, 255, 255, 0, 0, 255, 255, 0, 0, 255]);
  assert.equal(readPicture(strip).pixels.width, 6);
  // 48 frames of 156 side by side, as Old World Blues has them.
  const wide = new Uint8Array(18 + 7488 * 2 * 4);
  wide.set([0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 7488 & 255, 7488 >> 8, 2, 0, 32, 8]);
  assert.equal(readPicture(wide, 48).pixels.width, 156);
});

test("pictures: TGA and DDS in the kinds mods use", () => {
  const pixel = (bytes, x = 0, y = 0) => {
    const picture = readPicture(bytes);
    assert.equal(picture?.kind, "pixels");
    const at = (y * picture.pixels.width + x) * 4;
    return [...picture.pixels.data.subarray(at, at + 4)];
  };
  assert.deepEqual(pixel(tga(3, 2, [200, 30, 40, 128])), [200, 30, 40, 128]);

  // Packed: two repeated red pixels, then a blue and a green one.
  const packed = new Uint8Array([0, 0, 10, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 2, 0, 24, 0, 0x81, 0, 0, 255, 0x01, 255, 0, 0, 0, 255, 0]);
  assert.deepEqual(pixel(packed, 1, 1), [255, 0, 0, 255], "rows run from the bottom up");
  assert.deepEqual(pixel(packed, 0, 0), [0, 0, 255, 255]);
  assert.deepEqual(pixel(packed, 1, 0), [0, 255, 0, 255]);

  const dds = (code, bits, masks, body) => {
    const bytes = new Uint8Array(128 + body.length);
    const view = new DataView(bytes.buffer);
    bytes.set(toBytes("DDS "));
    view.setUint32(12, 4, true);
    view.setUint32(16, 4, true);
    view.setUint32(80, code ? 4 : masks[3] ? 0x41 : 0x40, true);
    if (code) bytes.set(toBytes(code), 84);
    view.setUint32(88, bits, true);
    masks.forEach((mask, index) => view.setUint32(92 + index * 4, mask, true));
    bytes.set(body, 128);
    return bytes;
  };
  const raw = new Uint8Array(64);
  raw.set([10, 20, 30, 40]);
  assert.deepEqual(pixel(dds(null, 32, [0xff0000, 0xff00, 0xff, 0xff000000], raw)), [30, 20, 10, 40]);
  // Red and blue, with the first pixel in between.
  assert.deepEqual(pixel(dds("DXT1", 0, [0, 0, 0, 0], [0x00, 0xf8, 0x1f, 0x00, 2, 0, 0, 0])), [170, 0, 85, 255]);
  assert.deepEqual(pixel(dds("DXT5", 0, [0, 0, 0, 0], [200, 100, 1, 0, 0, 0, 0, 0, 0x00, 0xf8, 0x1f, 0x00, 0, 0, 0, 0])), [255, 0, 0, 100]);
  assert.equal(readPicture(dds("DXT5", 0, [0, 0, 0, 0], [200, 100])), null, "a cut-off picture");
  assert.equal(readPicture(new Uint8Array()), null);
  assert.deepEqual(readPicture(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0])), { kind: "ready", type: "image/png" }, "a PNG called .dds");
});
