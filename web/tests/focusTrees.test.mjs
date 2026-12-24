// Run from web\:  node --test tests/focusTrees.test.mjs
// National focus trees: who has which tree, what is on screen and where, and
// the trees' own copies in the mod library (2026-12-23).
import assert from "node:assert/strict";
import { test } from "node:test";
import { holds } from "../src/lib/mapReader/conditions.ts";
import { openMapSource, startOf } from "../src/lib/mapReader/customMap.ts";
import { openFocusSource, readMapFocuses } from "../src/lib/mapReader/focusTexts.ts";
import { GameFiles } from "../src/lib/mapReader/gameFiles.ts";
import { EVENT_WANT, trimEvents } from "../src/lib/mapReader/lookups.ts";
import { readSave } from "../src/lib/mapReader/saveData.ts";
import { parseText, parseTextString, writeText } from "../src/lib/mapReader/textFormat.ts";
import { makePack, openPack, planFocusPack, planPack, withFocuses } from "../src/lib/modLibrary/modPack.ts";
import { baseGame, memoryFolder, saveText, tga, toBytes } from "./support/fakeGame.mjs";

const focus = (id, x, y, more = "") => `focus = { id = ${id} icon = GFX_goal_${id} x = ${x} y = ${y} ${more} }`;
const forTag = (tag, weight = 10) => `country = { factor = 0 modifier = { add = ${weight} tag = ${tag} } }`;

/** AAA's tree uses everything; everyone else gets the standard one. */
const TREES = {
  "common/national_focus/generic.txt": `focus_tree = { id = generic_tree default = yes country = { factor = 1 } ${focus("GEN_start", 0, 0)} }`,
  "common/national_focus/alpha.txt": `focus_tree = {
	id = alpha_tree
	${forTag("AAA")}
	shared_focus = SHARED_start
	initial_show_position = { focus = AAA_army }
	${focus("AAA_army", 4, 0, "cost = 5 search_filters = { FOCUS_FILTER_ARMY }")}
	${focus("AAA_tanks", 1, 1, "relative_position_id = AAA_army prerequisite = { focus = AAA_army } mutually_exclusive = { focus = AAA_planes }")}
	${focus("AAA_planes", -1, 1, "relative_position_id = AAA_army prerequisite = { focus = AAA_army }")}
	${focus("AAA_both", 0, 2, "relative_position_id = AAA_army prerequisite = { focus = AAA_tanks focus = AAA_planes } prerequisite = { focus = AAA_army }")}
	${focus("AAA_moved", 8, 0, "offset = { x = 2 y = 1 trigger = { tag = AAA } } offset = { x = 50 trigger = { tag = BBB } }")}
	${focus("AAA_secret", 6, 5, "allow_branch = { has_war = yes }")}
	${focus("AAA_deeper", 6, 6, "prerequisite = { focus = AAA_secret }")}
	${focus("AAA_deepest", 6, 7, "prerequisite = { focus = AAA_deeper }")}
	${focus("AAA_either", 7, 7, "prerequisite = { focus = AAA_deeper focus = AAA_army }")}
}
shared_focus = { id = SHARED_start x = 12 y = 0 }
shared_focus = { id = SHARED_next x = 0 y = 1 relative_position_id = SHARED_start prerequisite = { focus = SHARED_start } }
shared_focus = { id = SHARED_unused x = 30 y = 0 }`,
  "localisation/english/focus_l_english.yml": `l_english:
 AAA_army:0 "§YThe Army§!"
 AAA_army_desc:0 "More\\nsoldiers."
 SHARED_start:0 "Together"
`,
  "interface/goals.gfx": `spriteTypes = {
	spriteType = { name = "GFX_goal_unknown" texturefile = "gfx/interface/goals/unknown.dds" }
	spriteType = { name = "GFX_goal_AAA_army" texturefile = "gfx/interface/goals/army.dds" }
	spriteType = { name = "GFX_goal_AAA_tanks" texturefile = "gfx/interface/other/tanks.dds" }
	spriteType = { name = "GFX_button" texturefile = "gfx/interface/other/button.dds" }
}`,
  "gfx/interface/goals/unknown.dds": tga(4, 4, [1, 1, 1]),
  "gfx/interface/goals/army.dds": tga(4, 4, [2, 2, 2]),
  "gfx/interface/other/tanks.dds": tga(4, 4, [3, 3, 3]),
  "gfx/interface/other/button.dds": tga(4, 4, [4, 4, 4]),
};

async function read(folders, save = null) {
  const files = await GameFiles.open(folders[0], folders.slice(1));
  const source = await openMapSource(files);
  return { files, ...(await readMapFocuses(source, await openFocusSource(files), save, startOf(source))) };
}
const nationsOf = async (changes = {}, save = null) => (await read([baseGame({ ...TREES, ...changes })], save)).nations;
const at = (nation, id) => {
  const { x, y } = nation.focuses.find((entry) => entry.id === id);
  return [x, y];
};
const saved = (more) => readSave(toBytes(saveText().replace('original_tag="AAA"', `original_tag="AAA" ${more}`)));

test("every nation gets the tree that wants it most, or the standard one", async () => {
  const trees = async (changes, save) => Object.fromEntries(Object.entries(await nationsOf(changes, save)).map(([tag, { tree }]) => [tag, tree]));
  assert.deepEqual(await trees(), { AAA: "alpha_tree", BBB: "generic_tree", CCC: "generic_tree", DDD: "generic_tree" });
  const tree = (id, rule) => `focus_tree = { id = ${id} ${rule} ${focus(`${id}_1`, 0, 0)} }`;
  const more = { "common/national_focus/zz.txt": [tree("tie_tree", forTag("AAA")), tree("strong_tree", forTag("BBB", 20)), tree("weak_tree", forTag("BBB", 2))].join("\n") };
  const chosen = await trees(more);
  assert.equal(chosen.AAA, "alpha_tree", "equal: the one loaded first");
  assert.equal(chosen.BBB, "strong_tree");
  const handed = { ...more, "history/countries/DDD - Delta.txt": "capital = 5 load_focus_tree = weak_tree" };
  assert.equal((await trees(handed)).DDD, "weak_tree", "handed out by the mod");
  assert.equal((await trees(more, saved('focus_tree="weak_tree"'))).AAA, "weak_tree", "the save knows best");
  assert.equal((await trees(more, saved('focus_tree="gone_tree"'))).AAA, "alpha_tree", "the save is from another version");
});

test("focuses sit where the game puts them", async () => {
  const { AAA } = await nationsOf();
  assert.deepEqual(at(AAA, "AAA_planes"), [0, 1], "the leftmost one starts at the edge");
  assert.deepEqual(at(AAA, "AAA_army"), [1, 0]);
  assert.deepEqual(at(AAA, "AAA_tanks"), [2, 1]);
  assert.deepEqual(at(AAA, "AAA_both"), [1, 2]);
  assert.deepEqual(at(AAA, "AAA_moved"), [7, 1], "only the offset meant for this nation");
  assert.deepEqual([at(AAA, "SHARED_start"), at(AAA, "SHARED_next")], [[9, 0], [9, 1]]);
  assert.deepEqual(AAA.opensAt, { x: 1, y: 0 });
  assert.deepEqual(AAA.unsure, []);
});

test("what a focus needs and rules out", async () => {
  const { AAA } = await nationsOf();
  const by = Object.fromEntries(AAA.focuses.map((entry) => [entry.id, entry]));
  assert.deepEqual(by.AAA_both.needs, [["AAA_tanks", "AAA_planes"], ["AAA_army"]], "one of two, and another");
  assert.deepEqual([by.AAA_tanks.excludes, by.AAA_planes.excludes], [["AAA_planes"], ["AAA_tanks"]], "written on one side, true for both");
  assert.deepEqual(by.AAA_either.needs, [["AAA_army"]], "not a focus nobody can see");
});

test("a hidden branch takes along what only it leads to, finished or not", async () => {
  const ids = (nation) => nation.focuses.map((entry) => entry.id);
  const shown = ids((await nationsOf()).AAA);
  for (const id of ["AAA_secret", "AAA_deeper", "AAA_deepest", "SHARED_unused"]) assert.equal(shown.includes(id), false, id);
  assert.ok(shown.includes("AAA_either"), "another way leads there");
  const later = (await nationsOf({}, saved('focus={ completed="AAA_army" completed="AAA_secret" completed={ BBB AAA_deeper } current="AAA_tanks" progress=12 }'))).AAA;
  assert.deepEqual(later.focuses.filter((entry) => entry.done).map((entry) => entry.id), ["AAA_army"], "mods swap finished focuses for the next ones");
  assert.deepEqual(later.current, { id: "AAA_tanks", days: 12 });
  assert.equal((await nationsOf({}, saved('focus={ current="AAA_gone" progress=12 }'))).AAA.current, null, "from another version of the mod");
});

/** AAA's tree with only these focuses. */
const only = (text, more = "") => ({ "common/national_focus/alpha.txt": `focus_tree = { id = alpha_tree ${forTag("AAA")} ${more} ${text} }` });
const first = async (changes, save) => (await nationsOf(changes, save)).AAA.focuses[0];

test("two mods' trees that are wanted equally: the file name decides, not the mod", async () => {
  const mods = ["b_first", "a_second"].map((name) =>
    memoryFolder(name, { "descriptor.mod": `name = "${name}"`, [`common/national_focus/${name}.txt`]: `focus_tree = { id = ${name} ${forTag("BBB")} ${focus(name, 0, 0)} }` }),
  );
  assert.equal((await read([baseGame(TREES), ...mods])).nations.BBB.tree, "a_second");
});

test("which tree a nation gets can depend on the others, and on nothing read before", async () => {
  const rule = "modifier = { factor = 0 NOT = { any_other_country = { original_tag = CCC has_government = ROOT } } }";
  const more = { "common/national_focus/a.txt": `focus_tree = { id = pair_tree country = { factor = 5 modifier = { factor = 0 NOT = { tag = DDD } } ${rule} } ${focus("x", 0, 0)} }` };
  assert.equal((await nationsOf(more)).DDD.tree, "pair_tree", "CCC has the same government");
  const save = saved("");
  const withMore = (await nationsOf(more, save)).DDD.tree;
  assert.deepEqual([withMore, (await nationsOf({}, save)).DDD.tree], ["pair_tree", "generic_tree"], "the same save with other mods");
  assert.deepEqual(save, saved(""), "reading leaves the save as it was");
});

test("focus files as people write them", async () => {
  const capitals = await nationsOf(only(`FOCUS = { ID = one X = 1 Y = 1 } focus = { id = two x = 9 x = 3 y = 2 Prerequisite = { Focus = one } }`));
  assert.deepEqual(capitals.AAA.focuses.map(({ id, x, y, needs }) => [id, x, y, needs]), [["one", 0, 0, []], ["two", 2, 1, [["one"]]]], "the last x counts");
  const twice = await first(only(focus("one", 0, 0, "available = { always = no } available = { has_war = yes }")));
  assert.equal(twice.available.length, 2, "both parts of a block written twice");
  const reward = "completion_reward = { add_political_power = 5 } completion_reward = { add_stability = 0.1 }";
  const all = await first(only(focus("one", 0, 0, `bypass = { always = no } bypass = { has_war = yes } ${reward}`)));
  assert.deepEqual([all.bypass.length, all.effects.length], [2, 2]);
  const branch = "allow_branch = { always = no } allow_branch = { always = yes }";
  assert.equal((await nationsOf(only(focus("one", 0, 0) + focus("two", 1, 0, branch)))).AAA.focuses.length, 1);
  const inside = await nationsOf(only(`@left = 4 ${focus("one", 1, 0)} ${focus("two", "@left", 0)} @left = 6 ${focus("three", "@left", 0)}`));
  assert.deepEqual(inside.AAA.focuses.map(({ x }) => x), [0, 3, 5], "constants set inside a tree count from there on");
  const compared = await nationsOf(only(`@much = 5 ${focus("one", 0, 0)} ${focus("two", 1, 0, "allow_branch = { check_variable = { x > @much } }")}`), saved("variables={ x=6 }"));
  assert.equal(compared.AAA.focuses.length, 2, "and after > and <");
});

test("a finished focus says what the game shows afterwards, others what they will do", async () => {
  const text = 'completion_reward = { custom_effect_tooltip = will } complete_tooltip = { custom_effect_tooltip = did }';
  const loc = { "localisation/english/x_l_english.yml": 'l_english:\n will:0 "Will do"\n did:0 "Did it"\n us:0 "For us"\n them:0 "For them"\n' };
  const says = async (more, save) => (await first({ ...loc, ...only(focus("one", 0, 0, more)) }, save)).effects.map((line) => [line.depth, line.text]);
  const finished = saved('focus={ completed="one" }');
  assert.deepEqual([await says(text), await says(text, finished)], [[[0, "Will do"]], [[0, "Did it"]]]);
  assert.deepEqual(await says("completion_reward = { custom_effect_tooltip = will } complete_tooltip = { }", finished), [[0, "Will do"]]);
  const joint = "completion_reward_joint_originator = { custom_effect_tooltip = us } completion_reward_joint_member = { custom_effect_tooltip = them }";
  assert.deepEqual(await says(joint), [[0, "For the country that completes it:"], [1, "For us"], [0, "For the other members:"], [1, "For them"]]);
});

test("icons that depend on something, days of the mod's own length, a moved start", async () => {
  const icon = async (text) => (await first(only(`focus = { id = one x = 0 y = 0 icon = ${text} }`))).icon;
  assert.equal(await icon("{ GFX_goal_AAA_tanks = { tag = BBB } goal_AAA_army = { tag = AAA } GFX_goal_unknown = yes }"), "gfx/interface/goals/army.dds");
  assert.equal(await icon("{ GFX_goal_AAA_army = { has_war = yes } GFX_goal_AAA_tanks = yes }"), "gfx/interface/other/tanks.dds");
  assert.equal(await icon("{ trigger = { tag = AAA } value = GFX_goal_AAA_army }"), "gfx/interface/goals/army.dds");
  assert.equal(await icon("{ trigger = { tag = BBB } value = GFX_goal_AAA_army }"), "gfx/interface/goals/unknown.dds");
  const defines = { "common/defines/01_mod.lua": "NDefines.NFocus.FOCUS_POINT_DAYS = 1" };
  assert.equal((await first({ ...defines, ...only(focus("one", 0, 0, "cost = 30")) })).days, 30);
  const start = "initial_show_position = { focus = two offset = { x = 2 trigger = { tag = AAA } } offset = { x = 50 trigger = { tag = BBB } } }";
  assert.deepEqual((await nationsOf(only(focus("one", 1, 0) + focus("two", 4, 3), start))).AAA.opensAt, { x: 5, y: 3 });
});

test("what a mod sets up for every nation before the game starts", async () => {
  const branch = only(focus("one", 0, 0) + focus("two", 1, 0, "allow_branch = { has_country_flag = chosen }"));
  const ids = async (changes) => (await nationsOf({ ...branch, ...changes })).AAA.focuses.map(({ id }) => id);
  assert.deepEqual(await ids({}), ["one"]);
  const general = "every_possible_country = { limit = { has_government = neutrality } set_country_flag = chosen }";
  assert.deepEqual(await ids({ "history/general/00_start.txt": general }), ["one", "two"]);
  const landless = {
    "common/country_tags/01_more.txt": 'EEE = "countries/AAA.txt"',
    "history/countries/EEE - Epsilon.txt": "capital = 1",
    "history/general/00_start.txt": "every_possible_country = { limit = { tag = EEE } AAA = { set_country_flag = chosen } }",
  };
  assert.deepEqual(await ids(landless), ["one", "two"], "also those that aren't on the map");
  const early = {
    "history/general/00_start.txt": "AAA = { set_country_flag = early }",
    "history/states/8-Eight.txt": "state = { id = 8 provinces = { } history = { owner = AAA AAA = { if = { limit = { has_country_flag = early } set_country_flag = chosen } } } }",
  };
  assert.deepEqual(await ids(early), ["one", "two"], "and before the states");
  const world = "8 = { if = { limit = { always = yes } hidden_effect = { set_global_flag = open } every_country = { limit = { has_global_flag = open } set_country_flag = chosen } } }";
  const inState = {
    "history/states/8-Eight.txt": "state = { id = 8 provinces = { } history = { owner = AAA } }",
    "common/on_actions/01_start.txt": `on_actions = { on_startup = { effect = { ${world} } } }`,
  };
  assert.deepEqual(await ids(inState), ["one", "two"], "also what a state's block does for the whole world");
});

/** AAA's focuses, and those nobody can be sure about, when "two" needs this. */
async function branchWhen(condition, changes = {}, save = null) {
  const { AAA } = await nationsOf({ ...changes, ...only(focus("one", 0, 0) + focus("two", 1, 0, `allow_branch = { ${condition} }`)) }, save);
  return AAA.unsure.includes("two") ? "unsure" : AAA.focuses.length === 2;
}
const variable = (condition, ...more) => branchWhen(`check_variable = { ${condition} }`, ...more);

test("a branch is asked about by the nation that looks at it", async () => {
  assert.equal(await branchWhen("BBB = { has_government = PREV }"), true);
  assert.equal(await branchWhen("any_country = { original_tag = CCC has_government = ROOT }"), true);
  assert.equal(await branchWhen("any_country = { original_tag = EEE }"), false, "nobody of that name on the map");
});

test("numbers set before the game starts belong to whom they are given", async () => {
  const start = (effects, more = {}) => ({ "history/general/00_start.txt": `AAA = { ${effects} }`, ...more });
  const given = start("set_variable = { BBB.gift = 5 } set_variable = { half = BBB.gift } divide_variable = { half = 2 } set_variable = { ROOT.own = 7 }");
  assert.equal(await variable("BBB.gift = 5", given), true);
  assert.equal(await variable("gift = 5", given), false, "not the giver's");
  assert.equal(await variable("half = 2.5", given), true);
  assert.equal(await variable("own = 7", given), true);
  assert.equal(await branchWhen("BBB = { check_variable = { PREV.own = 7 } }", given), true, "asked from another nation");
  assert.equal(await variable("tooltip = some_text own = 8", given), false, "the text isn't the question");
  assert.equal(await variable("own = 7", start("set_variable = { own = 7 } clear_variable = own")), false);
  const world = { "history/general/00_start.txt": "BBB = { set_variable = { global.turn = 3 } }" };
  assert.equal(await variable("global.turn > 2", world), true, "everybody's");
  const once = "if = { limit = { NOT = { check_variable = { global.built^1 > 0 } } } set_variable = { global.built^1 = 1 } set_variable = { own = 7 } }";
  assert.equal(await variable("own = 7", start(once)), true, "nobody has set it before this");
  const seats = start("resize_array = { array = seats value = constant:seat.taken size = 2 }", { "common/script_constants/x.txt": "seat = { taken = 4 free = 1 }" });
  assert.equal(await variable("seats^1 = constant:seat.taken", seats), true);
  assert.equal(await variable("seats^1 = constant:seat.free", seats), false);
});

test("numbers that belong to a nation's leader", async () => {
  const crowned = { "common/scripted_effects/x.txt": "crown = { set_variable = { monarch = 1 } }", "history/general/00_start.txt": "AAA = { AAA_boss = { crown = yes } }" };
  assert.equal(await variable("country_leader:monarch > 0", crowned), true);
  assert.equal(await variable("BBB.country_leader:monarch > 0", crowned), false, "another leader");
});

test("factions as they stand when a game begins", async () => {
  const template = { "common/factions/templates/x.txt": "big_template = { name = The_Big_Ones }" };
  const joined = {
    ...template,
    "history/countries/AAA - Alpha.txt": "capital = 1 BBB = { add_to_faction = PREV } CCC = { set_autonomy = { target = DDD autonomy_state = autonomy_puppet } }",
    "history/countries/BBB - Beta.txt": "capital = 2 create_faction_from_template = big_template add_to_faction = CCC",
  };
  assert.equal(await branchWhen("is_in_faction_with = BBB", joined), true, "invited before there was a faction");
  assert.equal(await branchWhen("BBB = { is_faction_leader = yes }", joined), true);
  assert.equal(await branchWhen("is_faction_leader = yes", joined), false);
  assert.equal(await branchWhen("is_in_faction_with = DDD", joined), true, "with the subjects of its members");
  assert.equal(await branchWhen("is_in_faction = yes", template), false);
  const left = { "history/general/00_start.txt": "BBB = { create_faction = one add_to_faction = AAA add_to_faction = DDD AAA = { create_faction = two } remove_from_faction = DDD }" };
  assert.equal(await branchWhen("is_in_faction_with = BBB", left), false, "it has its own now");
  assert.equal(await branchWhen("is_faction_leader = yes", left), true);
  assert.equal(await branchWhen("DDD = { is_in_faction = yes }", left), false);
  assert.equal(await branchWhen("is_in_faction = yes", { "history/general/00_start.txt": "AAA = { create_faction = one dismantle_faction = yes }" }), false);
});

test("a number nobody can know leaves a branch unsure, one never set counts as 0", async () => {
  assert.deepEqual([await variable("never < 1"), await variable("never > 0"), await variable("never?5 > 4")], [true, false, true]);
  for (const condition of ["list^3 = 1", "never = constant:gone.one", "num_subjects > 0", "global.turn > 2", "ZZZ.country_leader:x = 1"]) {
    assert.equal(await variable(condition), "unsure", condition);
  }
  assert.deepEqual([await variable("never = ROOT"), await variable("var = never compare = not_equals value = ROOT")], [false, true]);
  const save = saved("variables={ x=6 host=10784.14917 }");
  const long = (compare) => variable(`compare = ${compare} value = 6 var = x tooltip = some_text`, {}, save);
  assert.deepEqual([await long("greater_than_or_equals"), await long("not_equals"), await long("equals")], [true, false, true]);
  assert.equal(await variable("host = ROOT", {}, save), "unsure", "a save writes countries as numbers");
  const later = { ...save.countries.get("AAA"), variables: { x: 8 } };
  const asked = parseTextString("check_variable = { AAA.x = 8 }");
  assert.equal(holds(asked, later, { save }), true, "asked about the nation as a tooltip imagines it");
});

test("a branch for a host country stays hidden while there is none", async () => {
  const branch = only(focus("one", 0, 0) + focus("two", 1, 0, "allow_branch = { check_variable = { AAA.host = BBB } }"));
  const { AAA } = await nationsOf(branch);
  assert.deepEqual([AAA.focuses.map(({ id }) => id), AAA.unsure], [["one"], []]);
  const hosted = (await nationsOf(branch, saved("variables={ host=10784.14917 }"))).AAA;
  assert.deepEqual([hosted.focuses.length, hosted.unsure], [2, ["two"]], "a save doesn't say which country it is");
});

test("names, texts, days and icons", async () => {
  const { AAA } = await nationsOf();
  const by = Object.fromEntries(AAA.focuses.map((entry) => [entry.id, entry]));
  const { name, description, days, icon, filters, done } = by.AAA_army;
  assert.deepEqual([name, description, days, filters, done], ["The Army", "More\nsoldiers.", 35, ["FOCUS_FILTER_ARMY"], undefined]);
  assert.equal(icon, "gfx/interface/goals/army.dds");
  assert.equal(by.AAA_tanks.days, 70, "ten weeks when nothing is said");
  assert.equal(by.AAA_planes.icon, "gfx/interface/goals/unknown.dds", "no picture of its own");
});

const STYLES = {
  "common/national_focus/00_styles.txt": `style = { name = usual default = yes unavailable = GFX_plate_closed completed = GFX_plate_done available = GFX_plate_open current = GFX_plate_now }
style = { name = round unavailable = GFX_round_closed completed = GFX_round_done available = GFX_round_open current = GFX_round_now }
style = { name = never_used unavailable = GFX_plate_now completed = GFX_plate_now available = GFX_plate_now current = GFX_plate_now }`,
  "interface/plates.gfx": `spriteTypes = { ${["plate_closed", "plate_done", "plate_open", "plate_now", "round_closed", "round_open"]
    .map((name) => `spriteType = { name = "GFX_${name}" texturefile = "gfx/interface/focusview/${name}.dds" }`)
    .join(" ")} spriteType = { name = "GFX_clock" texturefile = "gfx/interface/focusview/clock.dds" } }`,
  ...Object.fromEntries(["plate_closed", "plate_done", "plate_open", "plate_now", "round_closed", "round_open", "clock"].map((name) => [`gfx/interface/focusview/${name}.dds`, tga(4, 4, [7, 7, 7])])),
};

test("plates under the names, and pictures over the icons", async () => {
  const { nations, plates, icons } = await read([
    baseGame({ ...only(`${focus("one", 0, 0, "text_icon = round overlay = GFX_clock")} ${focus("two", 1, 0, "text_icon = unheard_of overlay = GFX_nowhere")}`), ...STYLES }),
  ]);
  const [one, two] = nations.AAA.focuses;
  const path = (name) => `gfx/interface/focusview/${name}.dds`;
  assert.deepEqual([one.plate, one.overlay], ["round", path("clock")]);
  assert.deepEqual([two.plate, two.overlay], [undefined, undefined], "nothing the mod doesn't have");
  assert.deepEqual(plates, {
    "": { open: path("plate_open"), closed: path("plate_closed"), done: path("plate_done") },
    round: { open: path("round_open"), closed: path("round_closed"), done: null },
  });
  for (const name of ["plate_open", "plate_closed", "plate_done", "round_open", "round_closed", "clock"]) assert.ok(icons.includes(path(name)), name);
  assert.ok(!icons.includes(path("plate_now")), "only what is used");
});

test("a second set of icons, with what it is called", async () => {
  const more = {
    "localisation/english/sets_l_english.yml": 'l_english:\n SET_HISTORY:0 "§0Key Focuses§!"\n',
    "interface/sets.gfx": `spriteTypes = { spriteType = { name = "GFX_SET_HISTORY" texturefile = "gfx/interface/goals/army.dds" }
      spriteType = { name = "GFX_focus_banner" texturefile = "gfx/interface/other/button.dds" } }`,
  };
  const text = `${focus("one", 0, 0, "alternate_icon = GFX_focus_banner")} ${focus("two", 1, 0)}`;
  const { nations, icons } = await read([baseGame({ ...TREES, ...only(text, "alternate_icon_set = SET_HISTORY"), ...more })]);
  assert.deepEqual(nations.AAA.alternates, { name: "Key Focuses", icon: "gfx/interface/goals/army.dds" });
  assert.deepEqual(nations.AAA.focuses.map(({ alternate }) => alternate), ["gfx/interface/other/button.dds", undefined]);
  assert.ok(icons.includes("gfx/interface/other/button.dds") && icons.includes("gfx/interface/goals/army.dds"));
  const { AAA } = await nationsOf({ ...only(focus("two", 1, 0), "alternate_icon_set = SET_HISTORY"), ...more });
  assert.equal(AAA.alternates, undefined, "nothing to switch to");
});

test("what ends a focus early, and what doesn't", async () => {
  const text = [
    focus("dropped", 0, 0, "cancel = { has_war = yes } cancel = { is_subject = no }"),
    focus("stubborn", 1, 0, "available = { tag = AAA } continue_if_invalid = yes search_filters = { FILTER_A FILTER_B FILTER_A }"),
    focus("also", 2, 0, "cancel_if_invalid = no"),
    focus("passed", 3, 0, "cancel_if_invalid = no bypass_if_unavailable = yes"),
  ].join(" ");
  const { AAA } = await nationsOf(only(text));
  const [dropped, stubborn, also, passed] = AAA.focuses;
  assert.deepEqual(dropped.cancel.map(({ met }) => met), [false, true], "written twice, both count");
  assert.deepEqual([dropped, stubborn, also, passed].map(({ unmet }) => unmet), [undefined, "continues", "pauses", "bypassed"]);
  assert.equal(stubborn.cancel, undefined);
  assert.deepEqual(stubborn.filters, ["FILTER_A", "FILTER_B"], "each filter once");
});

test("a tag that stands for whoever fits counts for starting a focus too", async () => {
  const { AAA } = await nationsOf({
    ...only(focus("friend", 0, 0, "available = { country_exists = BBX }") + focus("nobody", 1, 0, "available = { country_exists = CCX }")),
    "common/country_tag_aliases/own.txt": "BBX = { original_tag = BBB } CCX = { original_tag = CCC has_war = yes }",
  });
  assert.deepEqual(AAA.focuses.map(({ open, available }) => [open, available[0].met]), [[true, true], [undefined, false]]);
});

test("a picture that was never made, and names in other letters", async () => {
  const sprites = (name, file) => `spriteTypes = { spriteType = { name = "${name}" texturefile = "gfx/interface/goals/${file}.dds" } }`;
  const { AAA } = await nationsOf({
    ...only(`${focus("one", 0, 0)} focus = { id = two icon = GFX_Goal_Loud x = 1 y = 0 }`),
    "interface/a.gfx": sprites("GFX_goal_one", "army"), "interface/b.gfx": sprites("GFX_goal_one", "never_made"), "interface/c.gfx": sprites("GFX_goal_LOUD", "army"),
  });
  assert.deepEqual(AAA.focuses.map(({ icon }) => icon), ["gfx/interface/goals/army.dds", "gfx/interface/goals/army.dds"]);
});

test("the buttons that take you to a part of the tree", async () => {
  const go = (name, target, more = "") => `shortcut = { name = ${name} target = ${target} ${more} }`;
  const rules = [go("WAY_one", "one", "scroll_wheel_factor = 0.6"), go("WAY_two", "two", "trigger = { tag = AAA }"), go("WAY_two", "one", "trigger = { tag = BBB }"), go("WAY_gone", "gone"), go("WAY_nameless", "one")];
  const names = { "localisation/english/ways_l_english.yml": 'l_english:\n WAY_one:0 "§YIndustry§!"\n WAY_two:0 "The Navy"\n WAY_gone:0 "Gone"\n' };
  const { AAA } = await nationsOf({ ...only(`${focus("one", 0, 0)} ${focus("two", 4, 0)}`, rules.join(" ")), ...names });
  assert.deepEqual(AAA.shortcuts, [{ name: "Industry", to: "one", zoom: 0.6 }, { name: "The Navy", to: "two" }]);
});

test("which focuses can be started now", async () => {
  const text = [
    focus("start", 0, 0),
    focus("met", 1, 0, "available = { tag = AAA }"),
    focus("unmet", 2, 0, "available = { tag = BBB }"),
    focus("unknown", 3, 0, "available = { something_new = yes }"),
    focus("after", 0, 1, "prerequisite = { focus = start focus = met }"),
    focus("both", 1, 1, "prerequisite = { focus = start } prerequisite = { focus = met }"),
    focus("rival", 4, 0, "mutually_exclusive = { focus = start }"),
  ].join(" ");
  const open = async (save) => (await nationsOf(only(text), save)).AAA.focuses.filter((entry) => entry.open).map(({ id }) => id).sort();
  assert.deepEqual(await open(null), ["met", "rival", "start"]);
  assert.deepEqual(await open(saved('focus={ completed="start" }')), ["after", "met"], "finished ones can't be started again");
  // A finished focus still counts when the tree has hidden it since.
  const swapped = only(`${focus("old", 0, 0, "allow_branch = { has_war = yes }")} ${focus("new", 1, 0)} ${focus("next", 0, 1, "prerequisite = { focus = old focus = new }")}`);
  const { AAA } = await nationsOf(swapped, saved('focus={ completed="old" }'));
  assert.deepEqual(AAA.focuses.map(({ id, open: can }) => [id, can]), [["new", true], ["next", true]]);
});

test("a name or text shows where something is missing", async () => {
  const loc = (name, text) => ({ "localisation/english/x_l_english.yml": `l_english:\n one:0 "${name}"\n one_desc:0 "${text}"\n` });
  const says = async (name, text) => {
    const entry = await first({ ...only(focus("one", 0, 0)), ...loc(name, text) });
    return [entry.name, entry.description];
  };
  assert.deepEqual(await says("Exercises with [GetNobody]", "In the [GetNobody]. Now."), ["Exercises with …", "In the …. Now."]);
  assert.deepEqual(await says("§Y[GetNobody]§!", "[GetNobody]"), ["One", ""], "nothing else to say");
  assert.deepEqual(await says("The [ROOT.GetNonIdeologyAdjective] Way", "Go"), ["The Alpha Way", "Go"]);
});

const EVENTS = `add_namespace = alpha
country_event = {
	id = alpha.1
	title = alpha.1.t # its name
	desc = { text = long trigger = { tag = AAA } }
	option = { name = ok add_political_power = 5 }
}
country_event = { id = alpha.2 hidden = yes title = { text = "a \\"quoted\\" one" trigger = { always = yes } } immediate = { } }`;

test("text written back is read the same", () => {
  const text = 'a = b "c d" = { 1 2 3 } e > 5 f = { g = "h \\"i\\" \\\\" { } } a = c';
  assert.deepEqual(parseTextString(writeText(parseTextString(text))), parseTextString(text));
  const trimmed = trimEvents(toBytes(EVENTS));
  assert.deepEqual(parseText(trimmed, EVENT_WANT), parseTextString(EVENTS, EVENT_WANT));
  assert.equal(/political|option|long|ok/.test(Buffer.from(trimmed).toString()), false);
  // Of the options, only those a tree names.
  const more = EVENTS.replace("option =", "option = { name = alpha.1.b add_stability = 0.1 } option =");
  const kept = parseText(trimEvents(toBytes(more), new Set(["alpha.1.b"]))).values[1];
  assert.deepEqual(kept.blocks("option").map((option) => [option.text("name"), option.text("add_stability")]), [["alpha.1.b", "0.1"]]);
});

async function copyOf(folder, plan) {
  const planned = await plan(folder);
  const parts = await makePack(folder, planned, async (bytes) => bytes);
  const texts = [...parts].filter(([name]) => name.startsWith(planned.kind ? "trees-" : "texts-")).map(([, part]) => part);
  const open = () => openPack(planned.fingerprint, texts, async (name, start, size) => new Uint8Array(await parts.get(name).slice(start, start + size).arrayBuffer()));
  return { planned, open };
}

const extra = (changes = {}) =>
  memoryFolder("777", {
    "descriptor.mod": 'name = "Test Mod" remote_file_id = "7777777" replace_path = "common/national_focus"',
    "common/national_focus/alpha.txt": TREES["common/national_focus/alpha.txt"],
    "events/alpha.txt": EVENTS,
    "interface/more.gfx": 'spriteTypes = { spriteType = { name = "GFX_goal_AAA_planes" texturefile = "gfx/interface/goals/planes.dds" } }',
    "gfx/interface/goals/planes.dds": tga(4, 4, [5, 5, 5]),
    ...changes,
  });

test("trees from the library are exactly those of the mods' folders", async () => {
  const folders = [baseGame({ ...TREES, ...STYLES }), extra({ "common/national_focus/00_styles.txt": STYLES["common/national_focus/00_styles.txt"] })];
  const copies = [];
  for (const folder of folders) copies.push(withFocuses(await (await copyOf(folder, planPack)).open(), await (await copyOf(folder, planFocusPack)).open()));
  for (const save of [null, saved('focus_tree="alpha_tree" focus={ completed="AAA_army" }')]) {
    const [plain, copied] = [await read(folders, save), await read(copies, save)];
    assert.deepEqual([copied.nations, copied.icons, copied.plates], [plain.nations, plain.icons, plain.plates]);
    assert.equal(copied.nations.BBB?.tree, undefined, "the mod replaces the game's trees");
    const usual = ["plate_closed", "plate_done", "plate_open"].map((name) => `gfx/interface/focusview/${name}.dds`);
    assert.deepEqual(copied.icons.sort(), [...usual, ...["army", "planes", "unknown"].map((name) => `gfx/interface/goals/${name}.dds`), "gfx/interface/other/tanks.dds"]);
    for (const icon of copied.icons) assert.deepEqual(await copied.files.read(icon), await plain.files.read(icon), icon);
  }
});

test("trees are kept apart from the mod's own copy", async () => {
  const { planned, open } = await copyOf(extra(), planFocusPack);
  assert.deepEqual([...planned.texts, ...planned.pictures].map((file) => file.path).sort(), ["common/national_focus/alpha.txt", "events/alpha.txt", "gfx/interface/goals/planes.dds"]);
  assert.equal((await open()).info.kind, "focuses");
  const prints = async (changes) => [(await planPack(extra(changes))).fingerprint, (await planFocusPack(extra(changes))).fingerprint];
  const [mod, trees] = await prints({});
  assert.notEqual(mod, trees);
  // Copies in the library from before there were trees stay as they are.
  assert.deepEqual(await prints({ "events/alpha.txt": EVENTS.replace("political_power = 5", "political_power = 6") }), [mod, trees], "nothing a tooltip shows");
  const [sameMod, otherTrees] = await prints({ "common/national_focus/alpha.txt": "focus_tree = { id = new }" });
  assert.equal(sameMod, mod);
  assert.notEqual(otherTrees, trees);
});
