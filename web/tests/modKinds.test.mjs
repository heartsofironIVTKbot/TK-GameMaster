import assert from "node:assert/strict";
import test from "node:test";
import { ANY_MOD, kindOf, kindsOn, KNOWN_MODS } from "../src/lib/modKinds.ts";
import { groupVersions, inLoadOrder, requestsIn, storedParent } from "../src/lib/modLibrary/libraryTypes.ts";
import { looksExtra, suggestParent } from "../src/lib/modLibrary/updateMod.ts";

const steam = (id, name) => ({ name, link: `https://steamcommunity.com/sharedfiles/filedetails/?id=${id}&searchtext=x` });
const version = (workshopId, name, more = {}) => ({
  fingerprint: workshopId.padStart(64, "0"), name, workshopId, isGame: false, filesDate: 1, addedAt: 1, files: [{ name: "texts-0", size: 10 }], ...more,
});

test("every mod on a game's list says what it is", () => {
  const list = [steam("820260968", "Road to 56 Mod"), steam("2790635823", "RT56 RP Sub-mod"), steam("3274762952", "Releasable"), steam("99999999", "Unknown"), { name: "Rules", link: "https://example.com/?id=820260968" }];
  assert.deepEqual(kindsOn(list).map((mod) => mod?.text ?? null), ["Main mod", "Sub-mod of Road to 56 Mod", "Add-on", null, null]);
  assert.deepEqual(kindsOn(list.slice(1, 2)), [{ id: "2790635823", kind: "sub", text: "Sub-mod of The Road to 56", lacks: "The Road to 56" }], "its main mod isn't on the list");
  assert.equal(kindsOn(list)[1].lacks, null);
  const known = { ...KNOWN_MODS, 5555555: { name: "Small", parent: "name:big one", parentName: "Big one" }, 6666666: { name: "Flags", parent: "game" }, 7777777: { name: "Lost", parent: "4444444" } };
  assert.deepEqual(kindsOn([steam("5555555", "S"), steam("6666666", "F"), steam("7777777", "L")], known).map(({ text, lacks }) => [text, lacks]),
    [["Sub-mod of Big one", "Big one"], ["Sub-mod of the plain game", null], ["Sub-mod", null]]);
  for (const { parent } of Object.values(KNOWN_MODS)) assert.ok(kindOf(parent) !== "sub" || KNOWN_MODS[parent], "sub-mods name a mod from the list");
});

test("what a new mod is, is recognised from its files", () => {
  const files = ["common/country_tags/x.txt", "history/countries/AKA - Alaska.txt", "map/buildings.txt"];
  assert.equal(looksExtra({ replacePaths: [] }, files), true);
  assert.equal(looksExtra({ replacePaths: ["history/states"] }, files), false);
  assert.equal(looksExtra({ replacePaths: [] }, [...files, "map/definition.csv"]), false);
  assert.equal(looksExtra({ replacePaths: [] }, [...files, "history/states/1-France.txt"]), false);
  const library = groupVersions([version("820260968", "The Road to 56")]);
  assert.equal(suggestParent([], ["The Road to 56"], library, true), "820260968", "it names its mod: a sub-mod");
  assert.equal(suggestParent(["2680562221"], [], library, true), ANY_MOD);
  assert.equal(suggestParent([], [], library, false), null);
  assert.equal(suggestParent([], [], library, true, "3780172444"), "3350890356", "known, although the mod it's made for isn't there");
  assert.equal(suggestParent([], [], library, true, "2777392649"), null, "a known main mod with few files");
});

test("add-ons load last, and those from before there were any are known", () => {
  const library = groupVersions([
    version("3274762952", "Releasable RP States", { parent: null, files: [{ name: "texts-0", size: 9000 }] }), version("820260968", "The Road to 56", { parent: null }),
    version("2790635823", "The Road to 56 RP", { parent: "820260968" }), version("7654321", "Small main mod", { parent: null }),
  ]);
  assert.deepEqual(library.map(({ name, parent }) => [name, kindOf(parent)]), [["Releasable RP States", "addon"], ["Small main mod", "main"], ["The Road to 56", "main"], ["The Road to 56 RP", "sub"]]);
  assert.deepEqual(inLoadOrder(library, library).map(({ name }) => name).slice(-1), ["Releasable RP States"], "also when it is the biggest");
});

test("the owner is told what a new mod was added as", () => {
  const waiting = { reasons: ["New"], since: 5 };
  const asked = (parent) => requestsIn([version("820260968", "The Road to 56"), version("1234567", "Mine", { parent, waiting, servers: { 10: 5 }, news: ["Something"] })])[0].news;
  assert.deepEqual(asked(null), ["Added as a main mod", "Something"]);
  assert.deepEqual(asked("820260968"), ["Added as a sub-mod of The Road to 56", "Something"]);
  assert.deepEqual(asked(ANY_MOD), ["Added as an add-on", "Something"]);
  assert.deepEqual(asked("3350890356"), ["Added as a sub-mod of The Fire Rises", "Something"], "which isn't there yet");
  assert.deepEqual(asked(storedParent(null, "3274762952")), ["Added as a main mod", "Something"]);
});

test("a main mod stays one when that was said, also against the built-in list", () => {
  const parentOf = (parent) => groupVersions([version("3274762952", "Releasable RP States", { parent })])[0].parent;
  assert.equal(parentOf(null), ANY_MOD, "from before there were add-ons");
  assert.equal(parentOf(storedParent(null, "3274762952")), null);
  assert.equal(storedParent(null, "2777392649"), null);
  assert.equal(storedParent("game", "3274762952"), "game");
});
