// Run from web\:  node --test tests/focusConditions.test.mjs
// Conditions of national focuses in words: what must be true, what must not,
// and what is said when nobody can know (2026-12-23).
import assert from "node:assert/strict";
import { test } from "node:test";
import { holds } from "../src/lib/mapReader/conditions.ts";
import { openMapSource, startOf } from "../src/lib/mapReader/customMap.ts";
import { openFocusSource, readMapFocuses } from "../src/lib/mapReader/focusTexts.ts";
import { GameFiles } from "../src/lib/mapReader/gameFiles.ts";
import { readStartOfGame } from "../src/lib/mapReader/startOfGame.ts";
import { loadStates } from "../src/lib/mapReader/states.ts";
import { parseTextString } from "../src/lib/mapReader/textFormat.ts";
import { baseGame } from "./support/fakeGame.mjs";

/** The game's own sentences these tests need, as the game writes them. */
const SENTENCES = `l_english:
 TRIGGER_OR_STARTS: "One of the following must be true"
 TRIGGER_AND_STARTS: "All of the following must be true"
 TRIGGER_HAS_WAR: "At war"
 TRIGGER_HAS_NOT_WAR: "At peace"
 TRIGGER_IS_SUBJECT: "Is a subject of another country"
 TRIGGER_IS_NOT_SUBJECT: "Is fully independent"
 TRIGGER_IS_IN_FACTION: "Is in Faction"
 TRIGGER_IS_NOT_IN_FACTION: "Is not in Faction"
 TRIGGER_EXISTS: "Exists"
 TRIGGER_DOES_NOT_EXIST: "Does not exist"
 TRIGGER_HAS_WAR_WITH: "Is at war with @$TAG$$COUNTRY|H$"
 TRIGGER_HAS_NOT_WAR_WITH: "At peace with @$TAG$$COUNTRY|H$"
 TRIGGER_HAS_IDEOLOGY2: "Current ruling party is $IDEOLOGY|H$."
 TRIGGER_HAS_NOT_IDEOLOGY2: "Current ruling party is not $IDEOLOGY|H$."
 TRIGGER_OWNS_STATE: "Owns $STATE|H$"
 TRIGGER_NOT_OWNS_STATE: "Does not own $STATE|H$"
 TRIGGER_IS_OWNED_BY: "Owned by $COUNTRY|H$"
 TRIGGER_IS_NOT_OWNED_BY: "Not owned by $COUNTRY|H$"
 TRIGGER_ANY_OWNED_STATE_STARTS: "Any owned state"
 TRIGGER_ALL_OWNED_STATE_STARTS: "All owned states"
 TRIGGER_MORE_THAN_X_THREAT: "More than $THREAT|%Y0$ World Tension"
 TRIGGER_LESS_THAN_X_THREAT: "Less than $THREAT|%Y0$ World Tension"
 TRIGGER_NUM_OF_TOTAL_FACTORIES_MORE_THAN: "More Factories than $NUMBER|H$"
 TRIGGER_NUM_OF_TOTAL_FACTORIES_LESS_THAN: "Fewer Factories than $NUMBER|H$"
 TRIGGER_OWNER: "Owner"
 TRIGGER_ANY_STATE_STARTS: "Any state"
 TRIGGER_ANY_STATE_IN_STARTS: "Any state in $NAME|H$"
 TRIGGER_ANY_STATES_OF_STARTS: "Any of ($STATES$)"
 TRIGGER_ANY_COUNTRY_WITH_ORIGINAL_TAG: "Any country with the same original tag as $COUNTRY|H$"
 TRIGGER_STRAT_REGION_ID: "State is in strategic area $NAME|H$"
 TRIGGER_STRAT_REGION_ID_NOT: "State is not in strategic area $NAME|H$"
 TRIGGER_HAS_OPINION_AT_LEAST: "Opinion of $COUNTRY|H$ at least $VALUE|H$"
 TRIGGER_HAS_OPINION_AT_MOST: "Opinion of $COUNTRY|H$ at most $VALUE|H$"
 TRIGGER_AT_LEAST_X_RESOURCES: "At least $AMOUNT|H$ $RESOURCE|H$"
 TRIGGER_AT_MOST_X_RESOURCES: "At most $AMOUNT|H$ $RESOURCE|H$"
 TRIGGER_AT_LEAST_X_BUILDINGS: "At least $AMOUNT|H$ $BUILDING|H$"
 TRIGGER_AT_MOST_X_BUILDINGS: "At most $AMOUNT|H$ $BUILDING|H$"
 TRIGGER_AT_LEAST_SHIPS_IN_STATE: "At least $AMOUNT|H$ ships in $AREA|H$"
 TRIGGER_HAS_RULE: "$RULE$"
 TRIGGER_HAS_NOT_RULE: "Does not have the rule: $RULE$"
 CAN_JOIN_FACTIONS: "Can join factions"
 TRIGGER_IS_LICENSING_TO: "Is licensing $EQUIPMENT|H$ to $COUNTRY|H$"
 TRIGGER_IS_LICENSING_ANY_TO: "Is licensing to $COUNTRY|Y$"
 TRIGGER_HAS_LICENSE_FROM: "Is licensing $EQUIPMENT|H$ from $COUNTRY|H$"
 TRIGGER_IS_ONE_STATE_ISLAND: "Is one island"
 TRIGGER_IS_NEIGHBOR_OF: "Is neighbor of $COUNTRY|H$"
 TRIGGER_ANY_CLAIM: "Active or generating war goals related to $COUNTRY|H$."
 TRIGGER_NOT_ANY_CLAIM: "Not active or not generating war goals related to $COUNTRY|H$."
 TRIGGER_HAS_DYMAMIC_MODIFIER: "Has Modifier: $NAME|H$"
 TRIGGER_HAS_TECH: "Has researched $TECH|H$"
 TRIGGER_HAS_PROGRESSED_FOCUS: "Has completed $PROGRESS|%0H$ of $FOCUS|H$"
 TRIGGER_HAS_NOT_PROGRESSED_FOCUS: "Has completed less than $PROGRESS|%0H$ of $FOCUS|H$"
 TRIGGER_FLAG_SET_MORE_THAN_DAYS: "Less recently than $DAYS|H$ days ago."
 PRODUCTION_MATERIALS_ALUMINIUM: "Aluminum"
 STRATEGICREGION_130: "Ukraine"
 AAA_plan: "The Plan"
 fort: "Fort"
 medium_tank_equipment_2: "Medium Tank II"
 sick_economy: "Sick Economy"
 HUN_EMPIRE_democratic: "Austria-Hungary"
 HUN_EMPIRE_fascism: "Austria-Hungary"
 a_while_ago: "The council has met."
 a_while_ago_days: "Current days are: [?a_while_ago:days|Y0]"
 bank_owned: "@BBBFree State owns the bank"
 STATE_2: "Bay"
 STATE_5: "Hills"
 army_ready: "The army is ready"
 army_ready_NOT: "The army is not ready"
 fleet_ready: "The fleet is ready"
 treaty_signed: "The treaty is signed"
 factories_needed: "More than §Y10§! factories (Currently [GetNobodyKnows])"
 with_own_line: "Is a friend of ours"
 with_own_line_NOT: "Is no friend of ours"
 TRIGGER_COUNT_TRIGGERS: "At least $AMOUNT|Y$ of the following must be true"
 TRIGGER_COUNTRY_EXISTS: "$COUNTRY|H$ exists"
 TRIGGER_COUNTRY_DOES_NOT_EXIST: "$COUNTRY|H$ does not exist"
 TRIGGER_IS_PUPPET: "$COUNTRY|H$ is the subject of another country."
 TRIGGER_IS_NOT_PUPPET: "$COUNTRY|H$ is fully independent."
 raids_done: "At least §Y3§! raids (Currently §Y[?raids_so_far|0]§!)"
 raids_or_so: "§RToo many raids! (1 or more, currently [?raids_so_far])§!"
 raids_told: "At least §Y3§! raids. We currently have §Y[?raids_so_far|0]§!."
 raids_below: "The council has met.\\n Current days are: [?raids_so_far|Y0]"
 anger_below: "Popular anger is lower than [?anger_limit|H0]."
 our_wishes: "We want:$FIRST$"
 one_wish: "\\n- $NAME$$NEXT$"
 last_wish: "\\n- $NAME$"
 owner_of_state: "Is ally of the owner of [?$STATE$.GetName]"
 wanted_state: "[?wanted]"
 treaty_technology: "Treaty of [GetNobodyKnows]"
 in_coalition: "Is in coalition with the [?global.ideology_groups^1.GetTokenLocalizedKey]s."
 fascism: "Fascist"
 in_alliance: "Is part of the [GetAllianceName]"
 old_alliance: "Old Alliance"
 new_alliance: "New Alliance"
`;

const TRIGGERS = `
opened = { has_war = no is_subject = no }
with_own_line = { has_war = no }
round = { has_war = no and_round = yes }
and_round = { round = yes }
alliance_is_new = { ROOT = { has_war = no } }
`;
const ALLIANCE_NAME = `defined_text = {
  name = GetAllianceName
  text = { trigger = { var:global.alliance_founder = { exists = yes } } localization_key = old_alliance }
  text = { trigger = { alliance_is_new = yes } localization_key = new_alliance }
}`;

/** Its wording hangs on sums, as with the bottle caps of Old World Blues. */
const PRICE = `defined_text = {
  name = GetPriceLine
  text = {
    trigger = { check_variable = { left < 0 } set_temp_variable = { missing = left } multiply_temp_variable = { missing = -1 } }
    localization_key = "Lacks [?missing]"
  }
  text = { trigger = { set_temp_variable = { missing = price } } localization_key = "Costs [?missing]" }
}
defined_text = { name = GetCard text = { localization_key = "card_[?nobody_knows_this]_front" } }`;

/** What the page shows for AAA: two spaces for each step in, "(?)" where the
 * reader isn't sure. */
async function words(script) {
  const files = await GameFiles.open(baseGame({
    "common/national_focus/alpha.txt": `focus_tree = { id = alpha default = yes focus = { id = AAA_plan x = 0 y = 0 available = { ${script} } } }`,
    "common/scripted_triggers/own.txt": TRIGGERS,
    "common/resources/more.txt": "resources = { aluminium = { icon_frame = 2 } }",
    "common/buildings/more.txt": "buildings = { fort = { level_cap = { province_max = 5 } } }",
    "common/technologies/tanks.txt": "technologies = { basic_medium_tank = { enable_equipments = { medium_tank_equipment_2 } } }",
    "common/script_constants/own.txt": "our_places = { seaside = { 2 5 } }",
    "common/scripted_localisation/own.txt": ALLIANCE_NAME + PRICE,
    "common/country_tag_aliases/own.txt": "BBX = { original_tag = BBB } CCX = { original_tag = CCC has_war = yes } DDX = { variable = some_country }",
    "localisation/english/conditions_l_english.yml": SENTENCES,
  }), []);
  const source = await openMapSource(files);
  const { nations } = await readMapFocuses(source, await openFocusSource(files), null, startOf(source));
  return nations.AAA.focuses[0].available.map(({ depth, text, unsure }) => "  ".repeat(depth) + text.replace(/§./g, "") + (unsure ? " (?)" : ""));
}
const says = async (script, expected, why) => assert.deepEqual(await words(script), expected, why);

const ONE = "One of the following must be true:";
const ALL = "All of the following must be true:";

test("one line for each condition, and its opposite for no", async () => {
  await says("has_war = yes is_subject = yes", ["At war", "Is a subject of another country"]);
  await says("has_war = no is_subject = no", ["At peace", "Is fully independent"]);
});

test("sums between conditions count for the ones after them", async () => {
  const price = (money) => `set_temp_variable = { price = 250 } hidden_trigger = { set_temp_variable = { left = ${money} } subtract_from_temp_variable = { left = price } }
    custom_trigger_tooltip = { check_variable = { left > 0 } tooltip = "[GetPriceLine]" }`;
  await says(price(100), ["Lacks 150"], "nobody sees the hidden sum, but the text needs it");
  await says(price(300), ["Costs 250"]);
  await says(`custom_trigger_tooltip = { always = yes tooltip = "Draw [GetCard]" }`, ["Draw (?)"], "half a key is no text");
  const limit = (start) => `if = { limit = { set_temp_variable = { x = ${start} } add_to_temp_variable = { x = 2 } check_variable = { x > 4 } } has_war = yes } else = { is_subject = yes }`;
  await says(limit(3), ["At war"]);
  await says(limit(1), ["Is a subject of another country"]);
  await says("if = { limit = { always = no NOT = { check_variable = { x = 0 } set_temp_variable = { x = 9 } } } is_subject = yes } if = { limit = { check_variable = { x = 0 } } has_war = yes }", ["At war"], "the game stops at the first that settles it");
});

test("NOT with several conditions: none of them may be true", async () => {
  await says("NOT = { has_war = yes is_in_faction = yes }", ["At peace", "Is not in Faction"]);
  await says("NOT = { has_war = no }", ["At war"]);
  await says("NOT = { NOT = { has_war = yes } }", ["At war"], "twice not is yes");
});

test("NOT turns AND into one of, and OR into all of", async () => {
  await says("NOT = { AND = { has_war = yes is_in_faction = yes } }", [ONE, "  At peace", "  Is not in Faction"]);
  await says("NOT = { OR = { has_war = yes is_in_faction = yes } }", ["At peace", "Is not in Faction"]);
});

test("OR and AND inside each other keep their titles", async () => {
  await says("is_subject = no OR = { has_war = yes AND = { is_in_faction = yes has_government = democratic } }", [
    "Is fully independent", ONE, "  At war", `  ${ALL}`, "    Is in Faction", "    Current ruling party is Democratic.",
  ]);
  await says("AND = { has_war = yes is_in_faction = yes }", ["At war", "Is in Faction"], "all must be true anyway");
});

test("comparisons go the right way, also inside NOT", async () => {
  await says("threat > 0.25 num_of_factories > 20", ["More than 25% World Tension", "More Factories than 20"]);
  await says("threat < 0.25 num_of_factories < 20", ["Less than 25% World Tension", "Fewer Factories than 20"]);
  await says("NOT = { threat > 0.25 }", ["Less than 25% World Tension"]);
  await says("NOT = { threat < 0.25 }", ["More than 25% World Tension"]);
});

test("a tooltip stands for everything in its block", async () => {
  await says("custom_trigger_tooltip = { tooltip = army_ready has_war = yes }", ["The army is ready"]);
  await says("custom_override_tooltip = { tooltip = fleet_ready OR = { has_war = yes is_subject = yes } }", ["The fleet is ready"]);
  await says("custom_trigger_tooltip = { tooltip = nowhere_written has_war = yes }", ["At war"], "no such line: the conditions themselves");
});

test("inside NOT the tooltip's own opposite is used when the mod has one", async () => {
  await says("NOT = { custom_trigger_tooltip = { tooltip = army_ready has_war = yes } }", ["The army is not ready"]);
  await says("NOT = { custom_trigger_tooltip = { tooltip = fleet_ready has_war = yes } }", ["Not: The fleet is ready"]);
});

test("hidden conditions are left out", async () => {
  await says("hidden_trigger = { has_war = yes } is_subject = no", ["Is fully independent"]);
});

test("a counter nobody can know is left out of its sentence", async () => {
  await says("custom_trigger_tooltip = { tooltip = factories_needed has_war = yes }", ["More than 10 factories"]);
});

test("the mod's own conditions are opened, or said with their own line", async () => {
  await says("opened = yes", ["At peace", "Is fully independent"]);
  await says("opened = no", [ONE, "  At war", "  Is a subject of another country"]);
  await says("with_own_line = yes", ["Is a friend of ours"]);
  await says("with_own_line = no", ["Is no friend of ours"]);
});

test("flags have only the words the mod gives them", async () => {
  await says("has_country_flag = treaty_signed", ["The treaty is signed"]);
  const [line, ...more] = await words("has_country_flag = xq7");
  assert.ok(line.endsWith("(?)"), `"${line}" says nothing about the flag for sure`);
  assert.deepEqual(more, []);
});

test("other countries and states get a title", async () => {
  await says("BBB = { has_war_with = ROOT } 5 = { is_owned_by = DDD }", ["Free State:", "  Is at war with Kingdom of Alpha", "Hills:", "  Owned by Delta"]);
  await says("DDD = { 2 = { is_owned_by = PREV } }", ["Delta:", "  Bay:", "    Owned by Delta"], "PREV is one step back, not the reader");
  await says("owns_state = 5 NOT = { owns_state = 2 }", ["Owns Hills", "Does not own Bay"]);
});

test("NOT turns any into all, and the other way around", async () => {
  await says("any_owned_state = { is_owned_by = BBB }", ["Any owned state:", "  Owned by Free State"]);
  await says("NOT = { any_owned_state = { is_owned_by = BBB } }", ["All owned states:", "  Not owned by Free State"]);
  await says("NOT = { all_owned_state = { is_owned_by = BBB } }", ["Any owned state:", "  Not owned by Free State"]);
});

test("if asks only when it applies, and else belongs to the if before it", async () => {
  await says("if = { limit = { tag = AAA } has_war = yes } else = { is_in_faction = yes }", ["At war"]);
  await says("if = { limit = { tag = BBB } has_war = yes } else = { is_in_faction = yes }", ["Is in Faction"]);
  await says("if = { limit = { tag = BBB } has_war = yes else = { is_in_faction = yes } }", ["Is in Faction"], "written inside");
  await says("if = { limit = { unheard_of = yes } has_war = yes } else_if = { limit = { tag = AAA } is_in_faction = yes } else = { is_subject = yes }", [
    "If:", "  unheard_of (?)", "Then:", "  At war", "Otherwise:", "  Is in Faction",
  ], "both ways when nobody can know, up to the one that surely applies");
  const inner = "if = { limit = { tag = BBB } has_war = yes } else = { is_in_faction = yes }";
  await says(`if = { limit = { tag = BBB } ${inner} }`, [], "the else of an if inside");
  await says(`if = { limit = { tag = AAA } ${inner} }`, ["Is in Faction"]);
});

test("what nobody can know or word is marked, never guessed", async () => {
  await says("has_war_with = var:somebody no_such_condition = yes is_subject = no", ["has_war_with (?)", "no_such_condition (?)", "Is fully independent"]);
});

test("circular scripts and odd input don't break the reader", async () => {
  assert.equal((await words("round = yes"))[0], "At peace");
  for (const odd of ["OR = { }", "NOT = yes", "has_war", "has_war = { }", "threat = { a = b }", "custom_trigger_tooltip = yes", "if = yes", "else = { }",
    "any_owned_state = 5", "has_government = { x }", "99999 = { is_owned_by = ZZZ }", "has_idea = { }", "check_variable = 3"]) {
    const lines = await words(`${odd} is_subject = no`);
    assert.equal(lines.at(-1), "Is fully independent", odd);
  }
});

// ---- One for every mistake the check of 2026-12-23 found ----

test("a condition is not lost because another kind of block steers with it", async () => {
  await says("any_state = { region = 130 is_owned_by = ROOT }", ["Any state:", "  State is in strategic area Ukraine", "  Owned by Kingdom of Alpha"]);
  await says("any_state_in = { strategic_region = 130 is_owned_by = ROOT }", ["Any state in Ukraine:", "  Owned by Kingdom of Alpha"]);
});

test("a group says how many of it, or that this can't be known", async () => {
  await says("any_state_of = { count = 2 target = { 2 5 } is_owned_by = ROOT }", ["At least 2 of (Bay, Hills):", "  Owned by Kingdom of Alpha"]);
  await says("any_state_of = { count > 1 target = { 2 5 } is_owned_by = ROOT }", ["any_state_of (?)"]);
});

test("groups the script names in a roundabout way", async () => {
  await says("any_state_of = { target = constant:our_places:seaside is_owned_by = ROOT }", ["Any of (Bay, Hills):", "  Owned by Kingdom of Alpha"]);
  await says("BBB = { any_country_with_original_tag = { exists = yes } }", ["Free State:", "  Any country with the same original tag as Free State:", "    Exists"]);
});

test("what is always so in a step to another country counts for the OR around it", async () => {
  await says("is_subject = no OR = { ROOT = { is_ai = no } has_war = yes }", ["Is fully independent"]);
  await says("OR = { ROOT = { is_ai = yes } has_war = yes }", ["At war"]);
});

test("opinions can be below zero", async () => {
  await says("has_opinion = { target = BBB value > -41 }", ["Opinion of Free State at least -40"]);
  await says("NOT = { has_opinion = { target = BBB value > -41 } }", ["Opinion of Free State at most -41"]);
});

test("aluminium is known by the game's spelling", async () => {
  await says("aluminium > 19", ["At least 20 Aluminum"]);
});

test("ships in port, of any kind when the script names none", async () => {
  await says("ships_in_state_ports = { size > 1 state = 5 }", ["At least 2 ships in Hills"]);
});

test("rules, licenses, neighbors and islands say what they ask", async () => {
  await says("has_rule = can_join_factions", ["Can join factions"]);
  await says("NOT = { has_rule = can_join_factions }", ["Does not have the rule: Can join factions"]);
  await says("is_licensing_to = { target = BBB equipment = { type = medium_tank_equipment_2 } }", ["Is licensing Medium Tank II to Free State"]);
  await says("is_licensing_any_to = BBB", ["Is licensing to Free State"]);
  await says("has_license = { from = BBB equipment = { type = medium_tank_equipment_2 } }", ["Is licensing Medium Tank II from Free State"]);
  await says("BBB = { is_owner_neighbor_of = ROOT }", ["Free State:", "  Owns states that border Kingdom of Alpha"]);
  await says("5 = { is_island_state = yes }", ["Hills:", "  Consists of small islands only"]);
  await says("5 = { is_one_state_island = yes }", ["Hills:", "  Is one island"]);
});

test("any_claim = yes is about the country spoken of", async () => {
  await says("BBB = { NOT = { any_claim = yes } }", ["Free State:", "  Not active or not generating war goals related to Free State."]);
});

test("a modifier says which country or state it is about", async () => {
  await says("has_dynamic_modifier = { modifier = sick_economy }", ["Has Modifier: Sick Economy"]);
  await says("has_dynamic_modifier = { modifier = sick_economy scope = 5 }", ["Has Modifier: Sick Economy (Hills)"]);
  await says("has_dynamic_modifier = { modifier = sick_economy scope = var:somebody }", ["has_dynamic_modifier (?)"]);
});

test("a technology without a name is called what it unlocks", async () => {
  await says("has_tech = basic_medium_tank", ["Has researched Medium Tank II"]);
});

test("a focus nobody may have begun is not less than 0% done", async () => {
  await says("NOT = { focus_progress = { focus = AAA_plan progress > 0 } }", ["Has not begun The Plan"]);
  await says("NOT = { focus_progress = { focus = AAA_plan progress > 0.5 } }", ["Has completed less than 50% of The Plan"]);
});

test("all provinces of a state, or any of them", async () => {
  const forts = (more) => `any_province_building_level = { province = { ${more} } building = fort level > 2 }`;
  await says(`5 = { ${forts("all_provinces = yes")} }`, ["Hills:", "  All provinces: At least 3 Fort"]);
  await says(`5 = { ${forts("limit_to_border = yes")} }`, ["Hills:", "  Any border province: At least 3 Fort"]);
  await says(`5 = { NOT = { ${forts("all_provinces = yes")} } }`, ["Hills:", "  Any province: At most 2 Fort"]);
});

test("the name of a country nobody can name, when it is the same under every ideology", async () => {
  await says("any_state = { owner = { has_cosmetic_tag = HUN_EMPIRE } }", ["Any state:", "  Owner:", "    Is known as Austria-Hungary"]);
});

test("a text that only counts days says nothing new next to its condition", async () => {
  const met = "has_country_flag = { flag = a_while_ago days > 420 }";
  await says(`${met} custom_trigger_tooltip = { tooltip = a_while_ago_days ${met} }`, ["The council has met. Less recently than 420 days ago."]);
  await says(`custom_trigger_tooltip = { tooltip = a_while_ago_days ${met} }`, ["The council has met. Less recently than 420 days ago."], "alone the condition itself is said");
});

test("a flag right before a name leaves no letters behind", async () => {
  await says("custom_trigger_tooltip = { tooltip = bank_owned has_war = yes }", ["Free State owns the bank"]);
});

test("answers for the start of the game: true, false, or not known", async () => {
  const files = await GameFiles.open(baseGame({}), []);
  const source = await openMapSource(files);
  const start = startOf(source);
  const { save } = await readStartOfGame(files, source.defs, await loadStates(files, start), start);
  const world = { save, defs: source.defs };
  const reader = save.countries.get("AAA");
  const answer = (script) => holds(parseTextString(script), reader, world, 0, { root: "AAA", prev: "AAA" });
  assert.equal(answer("tag = AAA"), true);
  assert.equal(answer("NOT = { tag = AAA }"), false);
  assert.equal(answer("BBB = { 2 = { is_owned_by = PREV } }"), true);
  assert.equal(answer("5 = { is_owned_by = ROOT }"), false);
  assert.equal(answer("no_such_condition = yes"), null);
  assert.equal(answer("OR = { tag = AAA no_such_condition = yes }"), true, "one that is true is enough");
  assert.equal(answer("tag = AAA no_such_condition = yes"), null);
  const alone = holds(parseTextString("5 = { is_owned_by = ROOT }"), reader, world);
  assert.equal(alone, null, "about states only for readers that say who asks");
});

// ---- One for every mistake the check of 2026-12-23 found ----

test("a tag alias is the country it stands for, also in a limit", async () => {
  await says("if = { limit = { NOT = { country_exists = BBX } } has_war = yes } else = { BBX = { has_war = no } }", ["Free State:", "  At peace"]);
  await says("if = { limit = { country_exists = CCX } has_war = yes } else = { is_in_faction = no }", ["Is not in Faction"], "nobody fits it yet");
  const [first] = await words("if = { limit = { DDX = { has_war = no } } has_war = yes }");
  assert.equal(first, "If:", "who a variable will hold can't be known");
});

test("a limit about ROOT is answered inside a country that isn't there or has no name", async () => {
  await says("ZZZ = { if = { limit = { ROOT = { is_ai = no } } has_war = no } }", ["ZZZ:", "  At peace"]);
  await says("any_state = { owner = { if = { limit = { ROOT = { is_ai = no } } has_war = no } } }", ["Any state:", "  Owner:", "    At peace"]);
  await says("any_state = { owner = { if = { limit = { ROOT = { is_ai = yes } } has_war = no } is_subject = no } }", ["Any state:", "  Owner:", "    Is fully independent"]);
});

test("counted conditions: how many it takes, and each block is one of them", async () => {
  const counted = (amount) => `count_triggers = { amount ${amount} has_war = yes AND = { is_in_faction = yes is_subject = yes } OR = { is_in_faction = no is_subject = no } }`;
  const lines = ["  At war", `  ${ALL}`, "    Is in Faction", "    Is a subject of another country", `  ${ONE}`, "    Is not in Faction", "    Is fully independent"];
  await says(counted("= 2"), ["At least 2 of the following must be true:", ...lines]);
  await says(counted("> 1"), ["At least 2 of the following must be true:", ...lines]);
  await says(counted("< 2"), ["Fewer than 2 of the following must be true:", ...lines]);
  await says(`NOT = { ${counted("= 2")} }`, ["Fewer than 2 of the following must be true:", ...lines], "what is counted stays as it is");
  await says(`NOT = { ${counted("> 1")} }`, ["Fewer than 2 of the following must be true:", ...lines]);
});

test("a variable that must not have a value, or is compared with another one", async () => {
  await says("check_variable = { var = secret_plans value = 3 compare = not_equals }", ["Secret plans is not 3"]);
  await says("NOT = { check_variable = { var = secret_plans value = 3 compare = not_equals } }", ["Secret plans is 3"]);
  await says("check_variable = { var = secret_plans value = other_plans compare = greater_than_or_equals }", ["Secret plans is at least Other plans"]);
  await says("check_variable = { var = secret_plans compare = greater_than }", ["check_variable (?)"], "with what isn't said");
});

test("a counter that may be anything by then is left out, the rest stays", async () => {
  const told = (tooltip) => `custom_trigger_tooltip = { tooltip = ${tooltip} has_war = yes }`;
  await says(told("raids_done"), ["At least 3 raids"]);
  await says(told("raids_or_so"), ["Too many raids! (1 or more)"]);
  await says(told("raids_told"), ["At least 3 raids."]);
  await says(told("raids_below"), ["The council has met."]);
  await says(told("anger_below"), ["Popular anger is lower than ?. (?)"], "what is asked for is no counter");
});

test("a tooltip put together from others keeps its line breaks", async () => {
  const wishes = "{ localization_key = one_wish NAME = army_ready NEXT = { localization_key = last_wish NAME = fleet_ready } }";
  await says(`custom_trigger_tooltip = { tooltip = { localization_key = our_wishes FIRST = ${wishes} } has_war = yes }`,
    ["We want:", "- The army is ready", "- The fleet is ready"]);
});

test("a filling that names a variable stands for what it holds", async () => {
  await says("set_temp_variable = { wanted = 5.id } custom_trigger_tooltip = { tooltip = { localization_key = owner_of_state STATE = wanted_state } has_war = yes }",
    ["Is ally of the owner of Hills"]);
});

test("half a name is not a name", async () => {
  await says("has_tech = treaty_technology", ["Has researched Treaty technology"]);
});

test("ideologies are numbered in the order of their file", async () => {
  await says("custom_trigger_tooltip = { tooltip = in_coalition has_war = yes }", ["Is in coalition with the Fascists."]);
});

test("a country kept in a variable of the world is nobody until it is set", async () => {
  await says("custom_trigger_tooltip = { tooltip = in_alliance has_war = yes }", ["Is part of the New Alliance"]);
  await says("any_state = { owner = { custom_trigger_tooltip = { tooltip = in_alliance has_war = yes } } }", ["Any state:", "  Owner:", "    Is part of the New Alliance"]);
});

test("older sentences that name the country", async () => {
  await says("is_puppet = no BBB = { is_puppet = yes }", ["Kingdom of Alpha is fully independent.", "Free State:", "  Free State is the subject of another country."]);
});
