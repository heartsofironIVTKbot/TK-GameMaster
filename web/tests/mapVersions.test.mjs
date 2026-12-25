// Road to 56 comes plain and with TommyKay's sub-mods: which one a game gets,
// and that both are complete. Run: node --test tests/mapVersions.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { hasVersions, MAP_MODS, versionFor } from "../src/lib/mapVersions.ts";

const mod = (name, id) => ({ name, link: `https://steamcommunity.com/sharedfiles/filedetails/?id=${id}` });
const BASE = mod("Road to 56 Mod", "820260968");
const RP = mod("RT56 RP Sub-mod", "2790635823");
const TK = mod("RT56 TK Sub-mod", "3342783457");

test("a game's mods pick its version", () => {
  const pick = (...mods) => versionFor("road_to_56", mods);
  assert.deepEqual(pick(BASE), { id: "road_to_56", otherMods: [] });
  assert.deepEqual(pick(BASE, RP, TK), { id: "road_to_56_tk", otherMods: [] });
  assert.deepEqual(pick(TK, BASE), { id: "road_to_56_tk", otherMods: [] }, "it is made on top of the Roleplay one");
  assert.deepEqual(pick(BASE, RP), { id: "road_to_56", otherMods: ["RT56 RP Sub-mod"] }, "not all of TommyKay's");
  assert.deepEqual(pick(BASE, RP, TK, mod("Better maps", "111")), { id: "road_to_56_tk", otherMods: ["Better maps"] });
  assert.deepEqual(pick(), { id: "road_to_56", otherMods: [] }, "no list at all");
});

test("links come in several forms", () => {
  const pick = (link) => versionFor("road_to_56", [BASE, { name: "TK", link }]).id;
  assert.equal(pick("https://steamcommunity.com/workshop/filedetails/?l=english&id=3342783457"), "road_to_56_tk");
  assert.equal(pick("https://steamcommunity.com/sharedfiles/filedetails/?id=3342783457&searchtext=tommykay"), "road_to_56_tk");
  assert.equal(pick("https://steamcommunity.com/sharedfiles/filedetails/?id=33427834571"), "road_to_56", "another mod's number");
  assert.equal(pick("https://example.com/3342783457"), "road_to_56");
});

test("only Road to 56 has versions", () => {
  assert.ok(hasVersions("road_to_56"));
  for (const map of ["road_to_56_tk", "kaiserreich", "vanilla_1936", "custom:0", null]) assert.ok(!hasVersions(map), String(map));
});

const read = (file) => JSON.parse(fs.readFileSync(new URL(file, import.meta.url), "utf8"));
const land = read("../public/maps/road_to_56.geojson").features.map(({ properties }) => properties);

for (const map of Object.keys(MAP_MODS)) {
  test(`${map}: every nation on the map has its panel and its tree`, () => {
    const { nations, ideologies } = read(`../src/data/scenarios/${map}.json`);
    const trees = read(`../src/data/focusTrees/${map}.json`);
    const pictures = new Set(fs.readdirSync(new URL("../public/maps/nations/", import.meta.url)).map((file) => `/maps/nations/${file}`));
    assert.equal(Object.keys(nations).length, land.length);
    for (const { tag, name } of land) {
      const nation = nations[tag];
      assert.equal(nation?.name, name, `${tag} is called what players reserve`);
      assert.ok(trees[tag], `${tag} has a tree`);
      for (const value of [nation.stability, nation.warSupport, nation.ideology.rulingPartyShare]) assert.ok(value >= 0 && value <= 100, tag);
      assert.deepEqual(Object.keys(nation.ideology.breakdown).sort(), Object.keys(ideologies).sort(), tag);
      assert.ok(pictures.has(nation.flagUrl) && nation.leader.name, tag);
      for (const picture of [nation.leader.portraitUrl, ...nation.nationalSpirits.map(({ iconUrl }) => iconUrl)]) assert.ok(!picture || pictures.has(picture), `${tag}: ${picture}`);
      assert.doesNotMatch(nation.nationalSpirits.map((spirit) => spirit.name).join() + nation.leader.name, /[[\]§$£]/, `${tag}: leftover codes`);
    }
  });
}

test("the versions differ where the sub-mods do", () => {
  const [plain, tk] = Object.keys(MAP_MODS).map((map) => ({ panels: read(`../src/data/scenarios/${map}.json`).nations, trees: read(`../src/data/focusTrees/${map}.json`), map }));
  assert.notEqual(plain.panels.JAP.stability, tk.panels.JAP.stability);
  const count = ({ map, trees }, tag) => read(`../public/maps/focus/${map}/${trees[tag]}.json`).focuses.length;
  const other = land.filter(({ tag }) => count(plain, tag) !== count(tk, tag));
  assert.ok(other.length >= 20, `${other.length} nations have another number of focuses`);
});
