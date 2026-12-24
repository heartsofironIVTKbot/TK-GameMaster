// Run from web\:  node --test tests/focusIcons.test.mjs
// The small pictures in front of what a focus gives: which one a line gets,
// and that none is promised which the mod has no picture for (2026-12-24).
import assert from "node:assert/strict";
import { test } from "node:test";
import { openMapSource, startOf } from "../src/lib/mapReader/customMap.ts";
import { openFocusSource, readMapFocuses } from "../src/lib/mapReader/focusTexts.ts";
import { GameFiles } from "../src/lib/mapReader/gameFiles.ts";
import { textIcon, withoutIcons } from "../src/lib/mapReader/sprites.ts";
import { baseGame, tga } from "./support/fakeGame.mjs";

const TEXTS = `l_english:
 POLITICS_ADD_POLITICAL_POWER: "£pol_power  Political Power: $VAL|=+0$."
 EFFECT_ADD_STABILITY: "Gain Base Stability: $VAL|+=%$."
 EFFECT_ADD_ARMY_EXPERIENCE: "£no_such_picture Army Experience: $VAL|=+0$."
 EFFECT_ADD_BUILDING_CONSTRUCTION: "Add $NUMBER|+$ $BUILDING|Y$."
 EFFECT_ADD_IDEA_NATIONAL_SPIRIT_TOOLTIP_DETAILED: "Gains National Spirit $NAME|Y$, which grants ($DESC$)."
 MODIFIER_STABILITY_FACTOR: "£stability_texticon  Stability"
 MODIFIER_WAR_SUPPORT_FACTOR: "War Support"
 MODIFIER_SLOW_DRIFT: "Slow Drift"
 MODIFIER_PRODUCTION_SPEED_BUILDINGS_FACTOR: "Construction Speed"
 COMMAND_POWER_CAP_ADD_ADVISOR: "Max. Command Power increase (£command_power ): $VALUE|+=0$"
 dressed: "Dressed"
 dockyard: "Dockyard"
 AAA_plan: "The £stability_texticon Plan"
 AAA_plan_desc: "For £pol_power power."
 by_hand: "- Stability: §G+5%§!"
 by_hand_too: "Mountain: Construction Speed: §G+5%§!"
 by_hand_bare: "Happiness: §G+5%§!"
 number_last: "Stability §G+5%§!"
 number_first: "§G+5%§! War Support."
 a_list: "Modify §YThe Army§! by:\\n£stability_texticon  Morale: §G+5%§!\\n£pol_power Power: §G+5%§!"
 a_sentence: "Stability will rise by §G5%§!"
 in_a_row: "Costs 30 £GFX_pol_power"
 a_strip: "£resources_strip|2 Tungsten, £resources_strip more"
 late_spaces: "§HInfantry:\\n    Hills§!: Attack: §G+5%§!\\n§H    Hills§!: Defense: §G+5%§!"
 mastery_converter_inf: "£stability_texticon  Infantry"
 not_mastery: "Infantry: -10% losses"
 projects: "Jet Special Projects Speed: §G+10%§!"
 EFFECT_ADD_EQUIPMENT_TO_STOCKPILE: "$AMOUNT|=+$ units of $EQUIPMENT|Y$ is added to the national stockpile."
 dam: "Dam"
 mountain_dam: "Mountain Dam"
 MODIFIER_PRODUCTION_SPEED_FACILITY_FACTOR: "Facility construction speed"
 MODIFIER_SPECIAL_PROJECT_FACILITY_SUPPLY_CONSUMPTION_FACTOR: "Facility Supply Consumption"
 busy: "Busy"
 AAA_look: "£pol_power"
 AAA_look_desc: "\\n\\n£stability_texticon \\n\\n\\nThe time has come."
`;

const sprite = (name, frames) => `spriteType = { name = "GFX_${name}" texturefile = "gfx/texticons/${name}.dds" ${frames ? `noOfFrames = ${frames}` : ""} }`;
const PICTURES = { pol_power: 0, stability_texticon: 0, war_support_texticon: 0, civ_factory: 0, command_power: 0, buildings_strip: 5, resources_strip: 3,
  research_bonus_texticon: 0, supply_consumption_texticon: 0, dam_icon_small: 2, ship_destroyer_icon_small: 0, ship_submarine_icon_small: 0, ship_carrier_icon_small: 0,
  ship_battleship_icon_small: 0, ship_heavy_cruiser_icon_small: 0, ship_transport_icon_small: 0 };

/** Alpha with one focus that does this. */
const open = (script, id = "AAA_plan") =>
  GameFiles.open(baseGame({
    "common/national_focus/alpha.txt": `focus_tree = { id = alpha default = yes focus = { id = ${id} x = 0 y = 0 completion_reward = { ${script} } } }`,
    "interface/texticons.gfx": `spriteTypes = { ${Object.entries(PICTURES).map(([name, frames]) => sprite(name, frames)).join(" ")} ${sprite("named_only")} }`,
    ...Object.fromEntries(Object.keys(PICTURES).map((name) => [`gfx/texticons/${name}.dds`, tga(16, 16)])),
    "common/buildings/more.txt": `buildings = {
      dockyard = { icon_frame = 4 tags = yard_like level_cap = { state_max = 20 } }
      mill = { icon_frame = 1 }
      dam = { icon_frame = 1 special_icon = GFX_dam_icon_small tags = { dams } state_modifiers = { production_speed_buildings_factor = 0.15 slow_drift = 0.1 } }
      mountain_dam = { icon_frame = 1 special_icon = GFX_no_such_picture tags = { dams } }
      air_lab = { icon_frame = 2 special_icon = GFX_dam_icon_small tags = { facility } }
      sea_lab = { icon_frame = 3 tags = { facility } }
    }`,
    "common/resources/own.txt": "resources = { steel = { icon_frame = 3 } lead = { } }",
    "common/ideas/more.txt": `ideas = { country = { busy = { modifier = {
      production_speed_facility_factor = 0.1 special_project_facility_supply_consumption_factor = -0.1
    } } dressed = { modifier = {
      stability_factor = 0.05 war_support_factor = 0.05 slow_drift = 0.002 production_speed_buildings_factor = 0.1 production_speed_dockyard_factor = 0.05 command_cap_increase = 20
    } } } }`,
    "localisation/english/icons_l_english.yml": TEXTS,
  }), []);

async function focusThat(script, id) {
  const files = await open(script, id);
  const source = await openMapSource(files);
  const { nations } = await readMapFocuses(source, await openFocusSource(files), null, startOf(source));
  return nations.AAA.focuses[0];
}

const lines = async (script) => (await focusThat(script)).effects.map(({ text }) => text.replace(/§./g, ""));

test("a text's own icon stays, one without a picture goes", async () => {
  assert.deepEqual(await lines("add_political_power = 5 army_experience = 10"), ["£{pol_power} Political Power: +5.", "Army Experience: +10."]);
  assert.deepEqual(await lines("custom_effect_tooltip = in_a_row custom_effect_tooltip = a_strip"), ["Costs 30 £{pol_power}", "£{resources_strip|2} Tungsten, £{resources_strip} more"], "without a number it is the first of a strip, as in the game");
});

test("each modifier of a spirit gets an icon: its text's, a building's own, or a fitting one", async () => {
  assert.deepEqual(await lines("add_ideas = dressed"), [
    "Gains National Spirit Dressed, which grants:",
    "£{stability_texticon} Stability: +5%",
    "£{war_support_texticon} War Support: +5%",
    "Slow Drift: +0.002",
    "£{civ_factory} Construction Speed: +10%",
    "£{buildings_strip|4} Dockyard construction speed: +5%",
    "Max. Command Power increase (£{command_power}): +20",
  ]);
});

test("lines with an icon below a title are its list", async () => {
  const { effects } = await focusThat("custom_effect_tooltip = a_list");
  assert.deepEqual(effects.map(({ depth, text }) => [depth, text.replace(/§./g, "")]), [[0, "Modify The Army by:"], [1, "£{stability_texticon} Morale: +5%"], [1, "£{pol_power} Power: +5%"]]);
});

test("rewards get one too, by what they give", async () => {
  assert.deepEqual(await lines("add_stability = 0.1"), ["£{stability_texticon} Gain Base Stability: +10%."]);
  const built = await lines("1 = { add_building_construction = { type = dockyard level = 1 } }");
  assert.deepEqual(built, ["State 1:", "£{buildings_strip|4} Add 1 Dockyard."]);
});

test("lines written by hand borrow the icon of what they name", async () => {
  assert.deepEqual(await lines("custom_effect_tooltip = by_hand custom_effect_tooltip = by_hand_too custom_effect_tooltip = by_hand_bare"), [
    "- £{stability_texticon} Stability: +5%",
    "£{civ_factory} Mountain: Construction Speed: +5%",
    "Happiness: +5%",
  ]);
  assert.deepEqual(await lines("custom_effect_tooltip = not_mastery custom_effect_tooltip = projects"), ["Infantry: -10% losses", "£{research_bonus_texticon} Jet Special Projects Speed: +10%"]);
  assert.deepEqual(await lines("custom_effect_tooltip = number_last custom_effect_tooltip = number_first custom_effect_tooltip = a_sentence"), [
    "£{stability_texticon} Stability +5%", "£{war_support_texticon} +5% War Support.", "Stability will rise by 5%",
  ], "without a colon; a sentence is left alone");
});

test("names and descriptions are plain words", async () => {
  const { name, description } = await focusThat("add_political_power = 5");
  assert.deepEqual([name, description], ["The Plan", "For power."]);
  const bare = await focusThat("add_political_power = 5", "AAA_look");
  assert.deepEqual([bare.name, bare.description], ["AAA look", "The time has come."], "only an icon for a name; one above the description");
});

test("a building is known by its own picture", async () => {
  const add = (type) => lines(`1 = { add_building_construction = { type = ${type} level = 1 } }`).then(([, line]) => line);
  assert.equal(await add("dam"), "£{dam_icon_small|1} Add 1 Dam.", "its frame is the mill's");
  assert.equal(await add("mountain_dam"), "£{buildings_strip|1} Add 1 Mountain Dam.", "the picture it names is missing");
  assert.match(await add("air_lab"), /^£\{buildings_strip\|2\} /, "a frame no other building has");
  assert.deepEqual(await lines("add_ideas = busy"), [
    "Gains National Spirit Busy, which grants:",
    "£{civ_factory} Facility construction speed: +10%",
    "£{supply_consumption_texticon} Facility Supply Consumption: -10%",
  ], "both labs are a facility: neither's picture");
});

test("warships carry the letters of their class", async () => {
  const icon = async (type) => /^£\{(\w+)_icon_small\}/.exec((await lines(`add_equipment_to_stockpile = { type = ${type} amount = 2 }`))[0])?.[1];
  const ships = {
    ship_hull_light_2: "ship_destroyer", ship_hull_submarine_1: "ship_submarine", ship_hull_cruiser_submarine: "ship_submarine",
    ship_hull_carrier_conversion_bb: "ship_carrier", ship_hull_heavy_2: "ship_battleship", ship_hull_super_heavy_1: "ship_battleship",
    heavy_cruiser_2: "ship_heavy_cruiser", ship_hull_cruiser_1: "ship_transport",
  };
  for (const [type, picture] of Object.entries(ships)) assert.equal(await icon(type), picture, type);
});

test("the items of a list all step in, wherever the colour begins", async () => {
  const depths = async (text) => (await focusThat(`custom_effect_tooltip = { localization_key = ${text} }`)).effects.map(({ depth, text: line }) => [depth, line.replace(/§./g, "")]);
  assert.deepEqual(await depths("late_spaces"), [[0, "Infantry:"], [1, "Hills: Attack: +5%"], [1, "Hills: Defense: +5%"]]);
  assert.deepEqual(await depths("building_state_modifier|dam"), [[0, "Dam:"], [1, "£{civ_factory} Construction Speed: +15%"], [1, "Slow Drift: +0.1"]], "with an icon or without");
});

test("an icon's name as the files write it", async () => {
  const defs = (await openMapSource(await open("add_stability = 0.1"))).defs;
  const icon = (written) => textIcon(written, defs);
  assert.deepEqual(["pol_power", "GFX_pol_power", "POL_POWER", "buildings_strip|7", "resources_strip|2_x"].map(icon), ["£{pol_power}", "£{pol_power}", "£{POL_POWER}", "£{buildings_strip|7}", "£{resources_strip|2}"]);
  assert.deepEqual(["", "resources_strip|", "resources_strip|x", "resources_strip|0", "named_only", "unheard_of"].map(icon), ["", "", "", "", "", ""]);
});

test("without its icons a text has no holes", () => {
  assert.equal(withoutIcons("£{a} Stability: +5%"), "Stability: +5%");
  assert.equal(withoutIcons("Power (£{command_power}): +5\n£{b|2} More £{c} words"), "Power: +5\nMore words");
  assert.equal(withoutIcons("Two  spaces stay (as they are)"), "Two  spaces stay (as they are)");
});
