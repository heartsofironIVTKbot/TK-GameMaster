// Run from web\:  node --test tests/focusEffects.test.mjs
// What national focuses do, in words: the lines the game's own tooltip would
// show, and what is said when nobody can know (2026-12-23).
import assert from "node:assert/strict";
import { test } from "node:test";
import { openMapSource, startOf } from "../src/lib/mapReader/customMap.ts";
import { openFocusSource, readMapFocuses } from "../src/lib/mapReader/focusTexts.ts";
import { GameFiles } from "../src/lib/mapReader/gameFiles.ts";
import { formatNumber } from "../src/lib/mapReader/tooltip.ts";
import { baseGame } from "./support/fakeGame.mjs";

/** The game's own sentences these tests need, as the game writes them. */
const SENTENCES = `l_english:
 POLITICS_ADD_POLITICAL_POWER: "Political Power: $VAL|=+0$."
 EFFECT_ADD_STABILITY: "Gain Base Stability: $VAL|+=%$."
 EFFECT_TRANSFER_STATE: "Becomes owner and controller of $STATE|Y$."
 EFFECT_ADD_BUILDING_CONSTRUCTION: "Start construction of $NUMBER|+$ $BUILDING|Y$."
 EFFECT_CREATE_WARGOAL: "Gains $WARGOAL|Y$ war goal against $TARGET|Y$."
 EFFECT_ADD_IDEA_NATIONAL_SPIRIT_TOOLTIP_DETAILED: "Gains National Spirit $NAME|Y$, which grants ($DESC$)."
 EFFECT_REMOVE_IDEA_NATIONAL_SPIRIT: "Remove National Spirit $NAME|Y$."
 EFFECT_ADD_TIMED_IDEA: "Gains '$IDEA|H$' which grants ($DESC$) for $TIME_DESC$.\\n"
 EFFECT_SWAP_IDEAS_MODIFY: "Modify $REMOVE|Y$ by"
 EFFECT_SWAP_IDEAS_REPLACE: "Replace $REMOVE|Y$ with $ADD|Y$\\nEffective change:"
 EFFECT_COUNTRY_EVENT: "Gets event '$EVENT|Y$'.\\n"
 EFFECT_EVERY_OWNED_STATE_STARTS: "Every owned state"
 RANDOM_EFFECT: "§T$CHANCE|%0H$ chance of §!"
 RANDOM_LIST_EFFECT: "§TOne of $SIZE|H$ options will happen.§!\\n"
 NO_EFFECT: "Nothing happens"
 EFFECT_CREATE_FM_LEADER: "$NAME|H$ becomes a Field Marshal.\\n"
 EFFECT_CREATE_CC_LEADER: "$NAME|H$ becomes a General.\\n"
 EFFECT_CREATE_NAVY_LEADER: "$NAME|H$ becomes an Admiral.\\n"
 EFFECT_ASSIGN_ADVISOR: "$NAME|H$ joins, which grants ($DESC$)."
 EFFECT_MIO_UNLOCK_TRAIT: "Unlock Trait $TRAIT|H$"
 POLITICS_IDEOLOGY_POPULARITY_CHANGE: "Change in popularity of $IDEOLOGY$: $VALUE|+2%$"
 fascism: "Fascist"
 fascism_noun: "Fascism"
 works_steel: "Works steel"
 works_plain: "Works plain"
 STAT_COMMON_RELIABILITY: "Reliability: "
 STAT_COMMON_BUILD_COST_IC: "Production Cost: "
 BONUS_PRODUCTION_CAPACITY_FACTOR: "Production output"
 change_army: "Modify §YArmy§! by:"
 army_line: " Drill: §G+5%§!"
 MODIFIER_STABILITY_FACTOR: "Stability"
 MODIFIER_WAR_SUPPORT_FACTOR: "War Support"
 TRIGGER_STATE_CORE_OF_COUNTRY: "Is a core of $COUNTRY|H$."
 STAT_ADJUSTER_ATTACK: "Attack: "
 STAT_ADJUSTER_DEFENCE: "Defense: "
 STAT_ARMY_DEFENCE: "Air Defense"
 STAT_COMMON_MAX_ORG: "Max Organization"
 STATE_2: "Bay"
 STATE_5: "Hills"
 dockyard: "Dockyard"
 annex: "Annexation"
 forest: "Forest"
 rangers: "Rangers"
 prouder_nation: "Prouder Nation"
 worried_nation: "Proud Nation"
 council_meets: "The council meets"
 council_met: "The council votes."
 gift: "We get [?present|+0] ships"
 share: "Our share is [?part|%0]"
 growth: "It was $LEFT|0$, now $RIGHT|0$ more"
 heir: "[somebody_new.GetName] takes over"
 template: "A new template:$LINE_1$$LINE_2$$SUPPORT_1$"
 line: "\\n$COUNT$ $NAME$"
 decree: "The decree:\\nSigned by [somebody_new.GetName].\\nIt is final."
 decree_unsigned: "The decree:\\n[somebody_new.GetName]"
 replaced: "Todt can replace §Y[GetNobody]§! within the circle"
 EFFECT_EVERY_COUNTRY_STARTS: "Every country"
 everyone: "§YEvery country in the pact.§!"
 every_state: "§YOur lands§!:\\n Add the following:"
 council_alone: "We are invited to their council"
 REDUCE_FOCUS_DAYS_MULTIPLE_HEADER: "Reduce the time by $DAYS|0Y$ days for:"
 EFFECT_CREATE_SHIP: "Create a $VARIANT|H$ ship from $COUNTRY|H$"
 EFFECT_REMOVE_BUILDING: "Remove $NUMBER|Y$ $BUILDING|Y$ in $LOCATION|Y$."
 EFFECT_DAMAGE_BUILDING: "The $BUILDING|Y$ receives $AMOUNT|-$ levels of damage."
 EFFECT_REMOVE_WARGOAL: "Remove war goal $NAME|UY$ on $COUNTRY|Y$."
 EFFECT_TRANSFER_UNITS: "Transfer a percentage of its forces to $RECIPIENT|Y$"
 EFFECT_START_CIVIL_WAR: "The $IDEOLOGY|Y$ supporters start a civil war"
 CIVIL_WAR_COUNTRY_EFFECT_BEGIN: "Revolter Country:\\n"
 EFFECT_ADD_CIC: "Add $CIC_BANK_HEADER$: $VAL|=+0$"
 CIC_BANK_HEADER: "Economic Capacity Surplus"
 ADD_FACTION_POWER_PROJECTION_EFFECT_NO_FACTION: "Add $VAL|H0$ faction power projection"
 ADD_FACTION_GOAL_EFFECT: "Add faction goal $GOAL|H$ to $FACTION|H$"
 southern_goal_name: "Control the South"
 EFFECT_SET_CAN_BE_FIRED: "$CHARACTER|H$$SLOT$now can be fired"
 EFFECT_SET_CANNOT_BE_FIRED: "$CHARACTER|H$$SLOT$now cannot be fired"
 EFFECT_PROMOTE_CHARACTER: "$NAME$ becomes country leader"
 EFFECT_RETIRE_CHARACTER: "Retire $NAME|H$ from $COUNTRY|Y$"
 EFFECT_SET_POPULARITIES: "Party Popularities will change:"
 AAA_jane: "Jane Doe"
 council_seat: "Council Seat"
 EFFECT_ADD_ARMY_EXPERIENCE: "£army_experience Army Experience: $VAL|=+0$."
 EFFECT_SHOW_IDEA_TOOLTIP_DETAILED: "$NAME|H$, which grants ($DESC$)."
 EFFECT_MIO_COMPLETE_TRAIT: "Complete Trait $TRAIT|H$"
 AAA_wheels: "Alpha's Wheels"
 wheels: "Wheels"
 tracks: "Tracks"
 drilled: "Drilled"
 modern: "Modern"
 broken: "Broken"
 hardy: "Hardy"
 softer: "Softer"
 drill_tt: "Drill Output: $RIGHT|+=%1$"
 red_drift: "Daily Red Support"
 modifier_repair_gain_tt: "Repairs: $RIGHT|+=%1$"
 pact_locked: "Pact Locked"
 pact_locked_tt: "We can't leave the pact right now."
 oil_need: "Need per $OIL_NAME|H$"
 MODIFIER_OIL_NEED: "Need per $OIL_NAME|H$"
 MODIFIER_ATTACK_BONUS_AGAINST_A_COUNTRY: "Attack bonus against country"
 MODIFIER_WAR_SUPPORT_WEEKLY: "Weekly War Support"
 MODIFIER_CANNOT_USE_ABILITIES: "Cannot Use Combat Abilities"
 MODIFIER_MONTHLY_POPULATION: "Monthly Population"
 monthly_population_tt: " $MODIFIER_MONTHLY_POPULATION$: $RIGHT|+=%1$"
 MODIFIER_SLOW_DRIFT: "Slow Drift"
 MODIFIER_WINTER_ATTRITION: "Winter Attrition"
 MODIFIER_MAX_PLANNING: "Max planning"
 MODIFIER_COMPLIANCE_GAIN_ADD: "Daily Compliance Gain"
 modifier_compliance_gain_tt: " $MODIFIER_COMPLIANCE_GAIN_ADD$: $RIGHT|+=%.0$"
 MODIFIER_CONSCRIPTION_FACTOR: "Recruitable Population"
 conscription_tt: " $MODIFIER_CONSCRIPTION_FACTOR$: $RIGHT|Y=%1$"
 STAT_ARMY_ENTRENCHMENT: "Entrenchment: "
 STAT_ARMY_ENTRENCHMENT_MOD_VALUE: "$VALUE|=+2%$"
 STAT_ARMY_DEFAULT_MORALE: "Recovery Rate: "
 STAT_ARMY_DEFAULT_MORALE_MOD_VALUE: " $VALUE|=+2$"
 COMMAND_POWER_CAP_ADD_ADVISOR: "Max. Command Power increase (£command_power ): $VALUE|+=0$"
`;

const SCRIPTS = `
reward = { add_political_power = 5 deeper_reward = yes }
deeper_reward = { add_stability = 0.1 }
circle = { add_political_power = 5 circle = yes }
one_way = { add_political_power = 1 other_way = yes }
other_way = { add_stability = 0.1 one_way = yes }
many = { ${"several = yes ".repeat(25)} last_step = yes }
last_step = { set_temp_variable = { late = 5 } }
several = { ${"handful = yes ".repeat(25)} }
handful = { ${"set_temp_variable = { filler = 1 } ".repeat(25)} }
`;

const IDEAS = `ideas = { country = {
	prouder_nation = { modifier = { stability_factor = 0.15 war_support_factor = -0.05 } }
	worried_nation = { modifier = { stability_factor = 0.1 war_support_factor = -0.15 } }
	drilled = {
		modifier = { drill = 0.2 red_drift = 0.05 repair_gain = -0.1 MONTHLY_POPULATION = 0.1 war_support_weekly = 0.001 command_cap_increase = 20 slow_drift = 0.002 }
		targeted_modifier = { tag = BBB attack_bonus_against = 0.1 } targeted_modifier = { tag = var:some_enemy attack_bonus_against = 0.05 }
	}
	modern = { modifier = { cannot_use_abilities = yes pact_locked = 1 production_speed_dockyard_factor = 0.05 tea_time = 0.5 oil_need = 0.1 ai_get_ally_desire_factor = 5 } }
	broken = { always_shown = yes }
	hardy = { modifier = { winter_attrition = -0.1 max_planning = 0.05 compliance_gain = 0.05 conscription = 0.01 } }
	softer = { modifier = { conscription = -0.01 } }
} }`;

const EVENTS = `add_namespace = council
country_event = { id = council.1 title = council_meets option = { name = ok } }
country_event = { id = council.2 title = council_meets hidden = yes }
country_event = { id = council.3
	title = { text = council_meets trigger = { FROM = { is_in_faction = yes } } } title = { text = council_alone trigger = { FROM = { is_in_faction = no } } }
}
country_event = { id = other.1 title = council_meets option = { name = council.5.a add_stability = -0.5 } }
country_event = { id = council.5 title = council_meets option = { name = council.5.a add_political_power = 5 } }
country_event = { id = other.2 title = council_meets option = { name = council.5.a add_stability = -0.5 } }
country_event = { id = council.4 title = { text = council_meets trigger = { unheard_of = yes } } title = council_alone }`;

/** What the page shows AAA for a focus that does this. */
async function effects(script) {
  const files = await GameFiles.open(baseGame({
    "common/national_focus/alpha.txt": `focus_tree = { id = alpha default = yes focus = { id = AAA_plan x = 0 y = 0 completion_reward = { ${script} } } }`,
    "common/scripted_effects/own.txt": SCRIPTS,
    "common/ideas/more.txt": IDEAS,
    "common/buildings/more.txt": "buildings = { dockyard = { level_cap = { state_max = 20 } } }",
    "common/modifier_definitions/own.txt": "pact_locked = { color_type = bad value_type = yes_no }",
    "common/factions/goals/own.txt": "southern_mandate = { name = southern_goal_name }",
    "common/country_leader/more.txt": "leader_traits = { drill_master = { drill = 0.05 command_cap_increase = 20 } }",
    "common/military_industrial_organization/organizations/own.txt": `works = { name = works
      trait = { token = works_steel equipment_bonus = { reliability = 0.05 build_cost_ic = -0.02 } production_bonus = { production_capacity_factor = 0.1 } }
      add_trait = { token = works_plain }
      add_trait = { token = works_wheels name = wheels } add_trait = { token = works_tracks name = tracks equipment_bonus = { reliability = 0.1 } } }
      more_works = { include = works override_trait = { token = works_tracks position = { x = 1 y = 1 } } }`,
    "common/characters/own.txt": 'characters = { AAA_marshal = { name = "Max Marshal" field_marshal = { skill = 3 } } AAA_general = { name = "Gus General" corps_commander = { skill = 1 } } AAA_sailor = { name = "Al Admiral" navy_leader = { skill = 1 } } AAA_drill = { name = "Dora Drill" advisor = { slot = council_seat idea_token = AAA_drill_seat traits = { drill_master } } } AAA_twice = { instance = { name = "Tom Twice" allowed = { always = no } } instance = { name = "Tom Twice" navy_leader = { skill = 1 } } } AAA_eomer = { name = "Éomer of Alpha" } AAA_jane = { name = AAA_jane advisor = { slot = council_seat idea_token = AAA_jane_seat } } }',
    "events/council.txt": EVENTS,
    "localisation/english/effects_l_english.yml": SENTENCES,
  }), []);
  const source = await openMapSource(files);
  const { nations } = await readMapFocuses(source, await openFocusSource(files), null, startOf(source));
  return nations.AAA.focuses[0].effects;
}

/** Two spaces for each step in, "(?)" where the reader isn't sure. */
const words = async (script) =>
  (await effects(script)).map(({ depth, text, unsure }) => "  ".repeat(depth) + text.replace(/§./g, "") + (unsure ? " (?)" : ""));
const does = async (script, expected, why) => assert.deepEqual(await words(script), expected, why);
/** The lines with the game's color codes still in them. */
const colored = async (script) => (await effects(script)).map(({ text }) => text);

test("the sign of a number and its color come from the script", async () => {
  assert.deepEqual(await colored("add_political_power = 5 add_stability = -0.1"), ["Political Power: §G+5§!.", "Gain Base Stability: §R-10%§!."]);
});

test("a spirit is listed with what it gives, also for a while only", async () => {
  await does("add_ideas = prouder_nation", ["Gains National Spirit Prouder Nation, which grants:", "  Stability: +15%", "  War Support: -5%"]);
  await does("add_timed_idea = { idea = prouder_nation days = 90 }", ["Gains 'Prouder Nation' for 90 days which grants:", "  Stability: +15%", "  War Support: -5%"]);
  await does("remove_ideas = proud_nation", ["Remove National Spirit Proud Nation."]);
});

test("one spirit for another: only the difference counts", async () => {
  await does("swap_ideas = { remove_idea = proud_nation add_idea = prouder_nation }", ["Replace Proud Nation with Prouder Nation", "Effective change:", "  Stability: +5%"]);
  await does("swap_ideas = { remove_idea = proud_nation add_idea = worried_nation }", ["Modify Proud Nation by", "  War Support: -10%"], "the same name");
});

test("events have their title and how long they take; hidden ones and those that don't exist stay silent", async () => {
  await does("country_event = council.1", ["Gets event 'The council meets'."]);
  await does("country_event = { id = council.1 days = 5 }", ["Gets event 'The council meets' in 5 days."]);
  await does("country_event = council.2 country_event = council.9", []);
});

test("what the player never sees isn't mentioned", async () => {
  await does('set_country_flag = x hidden_effect = { add_political_power = 5 } log = "x" set_temp_variable = { x = 2 }', []);
  await does("BBB = { set_country_flag = x }", [], "and no title above nothing");
  await does("custom_override_tooltip = { tooltip = council_met add_political_power = 5 }", ["The council votes."], "the mod's sentence stands for the rest");
});

test("the mod's own effects are opened, those that lead back to themselves once", async () => {
  await does("reward = yes", ["Political Power: +5.", "Gain Base Stability: +10%."]);
  await does("reward = no", []);
  await does("circle = yes", ["Political Power: +5."]);
  await does("one_way = yes", ["Political Power: +1.", "Gain Base Stability: +10%."]);
});

test("a number worked out before is used and shown", async () => {
  await does("set_temp_variable = { present = 3 } custom_effect_tooltip = gift", ["We get 3 ships"]);
  await does("set_variable = { part = 0.25 } add_to_variable = { part = 0.25 } custom_effect_tooltip = share", ["Our share is 50%"]);
  await does("set_temp_variable = { x = 7 } add_political_power = x", ["Political Power: +7."]);
  await does("set_variable = { ships = 4 } add_to_variable = { ships = 2 tooltip = growth }", ["It was 4, now 2 more"]);
  await does("hidden_effect = { set_temp_variable = { present = 6 } } custom_effect_tooltip = gift", ["We get 6 ships"], "also where nobody sees it");
  await does("for_loop_effect = { start = 0 end = 4 value = v add_to_temp_variable = { present = v } } custom_effect_tooltip = gift", ["We get 6 ships"]);
});

test("scratch numbers are the same for everyone, other variables belong to one country", async () => {
  await does("set_temp_variable = { present = 3 } BBB = { add_to_temp_variable = { ROOT.present = 2 } } custom_effect_tooltip = gift", ["We get 5 ships"]);
  await does("set_temp_variable = { x = 3 } BBB = { add_political_power = AAA.x }", ["Free State:", "  Political Power: +3."]);
  await does("set_variable = { x = 3 } BBB = { set_variable = { x = 4 } add_political_power = AAA.x } add_political_power = BBB.x", [
    "Free State:", "  Political Power: +3.", "Political Power: +4.",
  ]);
});

test("what nobody can know or word is marked, never guessed or left out", async () => {
  await does("make_tea = yes add_political_power = 5 make_coffee = { sugar = 2 }", ["Make tea (?)", "Political Power: +5.", "Make coffee (?)"]);
  await does("custom_effect_tooltip = nowhere_written", ["Custom effect tooltip (?)"]);
  await does("custom_effect_tooltip = heir", ["takes over (?)"], "a gap in the sentence");
  await does("custom_effect_tooltip = decree", ["The decree:", "Signed by . (?)", "It is final."], "only the line with the gap");
  await does("custom_effect_tooltip = decree_unsigned", ["The decree: (?)"], "a whole line is missing");
  await does("add_political_power = global.turn", ["Add political power (?)"]);
});

test("a sentence filled by the script; parts of a list it doesn't use stay empty", async () => {
  const line = (name, count) => `{ localization_key = line NAME = ${name} COUNT = ${count} }`;
  await does(`custom_effect_tooltip = { localization_key = template LINE_1 = ${line("rangers", 9)} }`, ["A new template:", "9 Rangers"]);
  await does(`custom_effect_tooltip = { localization_key = template LINE_1 = ${line("rangers", 9)} SUPPORT_1 = ${line("dockyard", 1)} }`, ["A new template:", "9 Rangers", "1 Dockyard"]);
});

test("a number that hangs on chance or on an open question is not known", async () => {
  const [one, two] = [1, 2].map((ships) => `set_temp_variable = { present = ${ships} }`);
  const lost = ["We get ? ships (?)"];
  await does(`random_list = { 50 = { ${one} } 50 = { ${two} } } custom_effect_tooltip = gift`, lost);
  await does(`${one} random = { chance = 50 ${two} } custom_effect_tooltip = gift`, lost);
  await does(`if = { limit = { unheard_of = yes } ${one} } else = { ${two} } custom_effect_tooltip = gift`, lost);
  await does(`if = { limit = { unheard_of = yes } ${two} } else = { ${two} } custom_effect_tooltip = gift`, ["We get 2 ships"], "the same either way");
  const more = "add_to_temp_variable = { present = 4 }";
  await does(`${one} if = { limit = { unheard_of = yes } ${two} } ${more} custom_effect_tooltip = gift`, lost, "not 4: it was not 0 before");
  await does(`if = { limit = { unheard_of = yes } set_temp_variable = { present = 0 } } ${more} custom_effect_tooltip = gift`, ["We get 4 ships"], "0 or never used");
});

test("if with a known answer: only what happens", async () => {
  const power = (amount) => `add_political_power = ${amount}`;
  await does(`if = { limit = { tag = AAA } ${power(1)} } else = { ${power(2)} }`, ["Political Power: +1."]);
  await does(`if = { limit = { tag = BBB } ${power(1)} } else = { ${power(2)} }`, ["Political Power: +2."]);
  await does(`if = { limit = { tag = BBB } ${power(1)} else = { ${power(2)} } }`, ["Political Power: +2."], "written inside");
  await does(`if = { limit = { tag = BBB } ${power(1)} } else_if = { limit = { tag = AAA } ${power(2)} } else = { ${power(3)} }`, ["Political Power: +2."]);
  await does(`set_temp_variable = { x = 1 } if = { limit = { check_variable = { x > 0 } } ${power(4)} }`, ["Political Power: +4."], "also about numbers");
});

test("if nobody knows the answer: the question and every outcome", async () => {
  await does("if = { limit = { unheard_of = yes } add_political_power = 1 } else = { add_political_power = 2 }", [
    "If:", "  Unheard of (?)", "Then:", "  Political Power: +1.", "Otherwise:", "  Political Power: +2.",
  ]);
  await does("if = { limit = { unheard_of = yes } set_country_flag = x }", [], "nothing to see whichever it is");
});

test("other countries and states get a title, the country itself none", async () => {
  await does("BBB = { add_political_power = 5 }", ["Free State:", "  Political Power: +5."]);
  await does("ROOT = { add_political_power = 5 }", ["Political Power: +5."]);
  await does("BBB = { ROOT = { add_political_power = 5 } }", ["Free State:", "  Kingdom of Alpha:", "    Political Power: +5."]);
  const goal = "create_wargoal = { type = annex target = PREV }";
  await does(`BBB = { ${goal} DDD = { ${goal} } }`, [
    "Free State:", "  Gains Annexation war goal against Kingdom of Alpha.", "  Delta:", "    Gains Annexation war goal against Free State.",
  ], "PREV is one step back");
  await does("5 = { add_building_construction = { type = dockyard level = 2 } }", ["Hills:", "  Start construction of 2 Dockyard."]);
  await does("event_target:some_rebels = { add_political_power = 1 }", ["Some rebels (chosen during the game):", "  Political Power: +1."]);
});

const BUILD = "add_building_construction = { type = dockyard level = 1 }";
const BUILT = "Start construction of 1 Dockyard.";

test("groups say who is meant", async () => {
  await does(`every_owned_state = { limit = { is_core_of = ROOT } ${BUILD} }`, ["Every owned state where:", "    Is a core of Kingdom of Alpha.", `  ${BUILT}`]);
  await does(`random_owned_state = { ${BUILD} }`, ["A random owned state:", `  ${BUILT}`]);
  await does(`add_to_temp_array = { l = 2 } add_to_temp_array = { l = 5 } for_each_scope_loop = { array = l ${BUILD} }`, ["Bay:", `  ${BUILT}`, "Hills:", `  ${BUILT}`]);
  // A flag the focus sets itself only keeps it from picking a state twice.
  const pick = (more) => `random_owned_state = { limit = { NOT = { has_state_flag = xq7 } } ${more} ${BUILD} }`;
  const picked = (line) => ["A random owned state where:", `    ${line}`, `  ${BUILT}`];
  await does(pick("set_state_flag = xq7"), picked("Was not picked before"));
  await does(pick(""), picked("Has state flag (?)"), "somebody else's flag");
});

test("chances are those of the script", async () => {
  await does("random = { chance = 25 add_political_power = 5 }", ["25% chance of:", "  Political Power: +5."]);
  await does("random_list = { 3 = { add_political_power = 5 } 1 = { } }", [
    "One of 2 options will happen.", "  75% chance of:", "    Political Power: +5.", "  25% chance of:", "    Nothing happens",
  ]);
  await does("random_list = { 3 = { set_country_flag = x } 1 = { } }", []);
});

test("effects a script puts together from pieces", async () => {
  const pieces = (which) => `meta_effect = { text = { remove_ideas = [WHICH]_nation } WHICH = "${which}" }`;
  await does(pieces("prouder"), ["Remove National Spirit Prouder Nation."]);
  await does(`set_temp_variable = { best = token:prouder } ${pieces("[?best.GetTokenKey]")}`, ["Remove National Spirit Prouder Nation."]);
  await does(pieces("[?global.best.GetTokenKey]"), ["Something the mod works out during the game (?)"]);
});

test("units get better, in some terrain more than elsewhere", async () => {
  await does("add_unit_bonus = { rangers = { max_organisation = 5 forest = { attack = 0.1 defence = -0.05 } } }", [
    "Rangers:", "  Max Organization: +5", "Rangers, Forest:", "  Attack: +10%", "  Defense: -5%",
  ]);
  await does("add_unit_bonus = { rangers = { entrenchment = 0.2 default_morale = 0.1 } }", ["Rangers:", "  Entrenchment: +20%", "  Recovery Rate: +0.1"]);
});

test("hidden scripts without end are left at some point, and what they may have changed is not known", async () => {
  await does("set_temp_variable = { late = 1 present = 3 } hidden_effect = { last_step = yes } add_political_power = late", ["Political Power: +5."], "a short one is followed");
  await does("set_temp_variable = { late = 1 } hidden_effect = { many = yes } add_political_power = late", ["Add political power (?)"], "not 1 and not 0");
  await does("set_temp_variable = { present = 3 } hidden_effect = { many = yes } custom_effect_tooltip = gift", ["We get 3 ships"], "the rest still counts");
});

test("effects as people write them", async () => {
  await does("ADD_POLITICAL_POWER = 5 Hidden_Effect = { add_political_power = 5 }", ["Political Power: +5."], "capital letters");
  await does("add_ideas = { }", []);
  await does('add_political_power = { } add_political_power = "" swap_ideas = yes random_list = 5 country_event = { } add_ideas = { gone }', [
    "Add political power (?)", "Add political power (?)", "Swap ideas (?)", "Random list (?)", "Country event (?)", "Gone (?)",
  ]);
  await does("if = yes else = { add_political_power = 5 } random = { } BBB = { } every_owned_state = yes", ["Every owned state (?)"]);
});

test("every modifier of a spirit gets a line, whatever its label is called", async () => {
  await does("add_ideas = drilled", [
    "Gains National Spirit Drilled, which grants:",
    "  Drill Output: +20%", "  Daily Red Support: +0.05", "  Repairs: -10%", "  Monthly Population: +10%", "  Weekly War Support: +0.1%",
    "  Max. Command Power increase: +20", "  Slow Drift: +0.002",
    "  Free State:", "    Attack bonus against country: +10%", "  A country chosen during the game:", "    Attack bonus against country: +5%",
  ]);
  await does("add_ideas = modern", [
    "Gains National Spirit Modern, which grants:",
    "  Cannot Use Combat Abilities", "  Pact Locked: Yes", "  Dockyard construction speed: +5%", "  Tea time: +0.5 (?)", "  Need per: +0.1 (?)",
  ], "yes or no, one of a family, and one nobody has words for");
  await does("add_ideas = broken", ["Gains National Spirit Broken."], "`always_shown = yes` is no modifier");
});

test("numbers of modifiers look as in the game, also where the name doesn't say they are percentages", async () => {
  assert.deepEqual((await colored("add_ideas = hardy")).slice(1), [
    "Winter Attrition: §G-10%§!", "Max planning: §G+5%§!", "Daily Compliance Gain: §G+0.05%§!", "Recruitable Population: §Y1%§!",
  ]);
  assert.deepEqual((await colored("add_ideas = softer")).slice(1), ["Recruitable Population: §R-1%§!"], "yellow only above 0");
});

test("generals and admirals get their rank", async () => {
  await does("show_unit_leaders_tooltip = AAA_general", ["Gus General becomes a General."]);
  await does("show_unit_leaders_tooltip = { AAA_marshal AAA_sailor AAA_jane }", ["Max Marshal becomes a Field Marshal.", "Al Admiral becomes an Admiral.", "Jane Doe"], "one without a rank only by name");
  await does("show_unit_leaders_tooltip = AAA_twice", ["Tom Twice becomes an Admiral."], "written once for each version of them");
});

test("a company's trait says what it gives", async () => {
  await does("unlock_mio_trait_tooltip = works_steel", ["Unlock Trait Works steel (Reliability: +5%, Production Cost: -2%, Production output: +10%)"]);
  await does("unlock_mio_trait_tooltip = { trait = works_steel show_modifiers = no }", ["Unlock Trait Works steel"]);
  await does("unlock_mio_trait_tooltip = works_plain", ["Unlock Trait Works plain"]);
  await does("unlock_mio_trait_tooltip = works_wheels", ["Unlock Trait Alpha's Wheels"], "its name for this nation");
  await does("unlock_mio_trait_tooltip = works_tracks", ["Unlock Trait Tracks (Reliability: +10%)"], "one company moves it, which takes nothing away");
});

test("small things the game says its own way", async () => {
  await does("add_popularity = { ideology = fascism popularity = 0.05 }", ["Change in popularity of Fascism: 5%"], "not of Fascist");
  await does("add_ideas = AAA_drill_seat", ["Dora Drill joins, which grants:", "  Drill Output: +5%"], "nothing about command power with an advisor");
  await does("custom_effect_tooltip = change_army custom_effect_tooltip = army_line custom_effect_tooltip = army_line add_political_power = 5", [
    "Modify Army by:", "  Drill: +5%", "  Drill: +5%", "Political Power: +5.",
  ], "lines that start with a space belong to the title above them");
  await does("custom_effect_tooltip = army_line", ["Drill: +5%"], "without a title they don't");
  await does("custom_effect_tooltip = change_army army_experience = 5", ["Modify Army by:", "Army Experience: +5."], "the space a picture leaves behind isn't one");
  await does("show_ideas_tooltip = AAA_drill_seat", ["Dora Drill, which grants:", "  Drill Output: +5%"], "also when only shown");
});

test("what a choice in an event does", async () => {
  await does("event_option_tooltip = council.5.a", ["Political Power: +5."], "of the event it is named after");
  await does("event_option_tooltip = council.9.a", ["What a choice in an event does. (?)"], "nobody has that one");
});

test("numbers halfway between two go to the even one", () => {
  assert.deepEqual([0.0025, 0.0035, 0.0075, 0.00251].map((value) => formatNumber(value, "%1")), ["0.2%", "0.4%", "0.8%", "0.3%"]);
  assert.deepEqual([0.125, 0.375, 2.5, 1.005].map((value) => formatNumber(value, value === 2.5 ? "0" : "2")), ["0.12", "0.38", "2", "1"]);
});

test("how long a spirit lasts, in the units of the script", async () => {
  const span = async (time) => (await words(`add_timed_idea = { idea = broken ${time} }`))[0];
  assert.equal(await span("years = 2"), "Gains 'Broken' for 2 years.");
  assert.equal(await span("days = 5 months = 1 years = 1"), "Gains 'Broken' for 1 year, 1 month, 5 days.");
  assert.equal(await span("days = global.turn"), "Add timed idea (?)");
  await does("modify_timed_idea = { idea = broken months = -2 }", ["Decrease duration of 'Broken' by 2 months."]);
});

test("the title of an event is the one whose conditions are met", async () => {
  await does("BBB = { country_event = council.3 }", ["Free State:", "  Gets event 'We are invited to their council'."], "FROM is who sends it");
  await does("country_event = council.4", ["Gets event 'The council meets'. (?)"]);
  await does("country_event = { id = council.1 hours = 6 random_hours = 18 }", ["Gets event 'The council meets'."], "23 hours at most");
});

test("a share of something the mod works out at the start of a game is not 0", async () => {
  const lost = ["We get ? ships (?)"];
  await does("set_temp_variable = { present = { value = gdp multiply = 0.02 } } custom_effect_tooltip = gift", lost);
  await does("set_temp_variable = { present = gdp } multiply_temp_variable = { present = 0.02 } custom_effect_tooltip = gift", lost);
  await does("set_temp_variable = { present = { value = 3 clamp = { min = { value = points multiply = -1 } max = 100 } } } custom_effect_tooltip = gift", ["We get 3 ships"]);
});

test("a name that is only known in a running game leaves no hole unmarked", async () => {
  await does("custom_effect_tooltip = replaced", ["Todt can replace  within the circle (?)"]);
});

test("lists: by value, by place, or the last one", async () => {
  const list = (change) => `add_to_temp_array = { l = 2 } add_to_temp_array = { l = 5 } ${change} for_each_scope_loop = { array = l ${BUILD} }`;
  await does(list("remove_from_temp_array = { array = l index = 0 }"), ["Hills:", `  ${BUILT}`]);
  await does(list("remove_from_temp_array = { array = l }"), ["Bay:", `  ${BUILT}`]);
  await does(list("remove_from_temp_array = { l = 2 }"), ["Hills:", `  ${BUILT}`]);
  await does(list("clear_temp_array = l add_to_temp_array = { l = 5 } add_to_temp_array = { array = l value = 2 index = 0 }"), ["Bay:", `  ${BUILT}`, "Hills:", `  ${BUILT}`]);
  await does(`add_to_temp_array = { l = 2 } random_scope_in_array = { array = l limit = { is_core_of = ROOT } ${BUILD} }`, [
    "A random state in a list where:", "    Is a core of Kingdom of Alpha.", `  ${BUILT}`,
  ]);
});

test("titles end in one colon and take one line", async () => {
  await does("every_country = { tooltip = everyone add_political_power = 5 }", ["Every country in the pact:", "  Political Power: +5."]);
  await does(`every_owned_state = { tooltip = every_state ${BUILD} }`, ["Our lands: Add the following:", `  ${BUILT}`]);
});

test("a civil war: what happens to the rebels stands below", async () => {
  await does("start_civil_war = { ideology = democratic size = 0.5 states = { 2 } add_political_power = 5 }", [
    "The Democratic supporters start a civil war", "Revolter Country:", "  Political Power: +5.",
  ]);
});

test("numbers and places the game's sentence alone would hide", async () => {
  await does("transfer_units_fraction = { target = BBB size = 0.4 }", ["Transfer 40% of its forces to Free State"]);
  await does("transfer_units_fraction = { target = BBB size = 0.4 army_ratio = 0.5 navy_ratio = 0 }", ["Transfer 50% of its army, 40% of its air force to Free State"]);
  await does("create_ship = { type = dockyard amount = 3 }", ["Create a Dockyard ship from Kingdom of Alpha (3x)"]);
  await does("remove_building = { type = dockyard level = 1 state = 5 }", ["Remove 1 Dockyard in Hills."]);
  await does("2 = { damage_building = { type = dockyard damage = 1 state = 5 } }", ["Bay:", "  The Dockyard receives 1 levels of damage (Hills)."]);
  await does("remove_building = { type = dockyard level = 1 }", ["Remove building (?)"], "nobody says where");
  await does("remove_wargoal = { type = all target = BBB }", ["Remove all war goals on Free State."]);
  await does("set_popularities = { democratic = 54.5 }", ["Party Popularities will change:", "  Democratic: 54.5%"]);
  await does("reduce_focus_completion_cost = { focus = AAA_plan focus = AAA_other cost = 14 }", ["Reduce the time by 14 days for:", "  Plan", "  Other"]);
});

test("the game's sentences for people, factions and contested land", async () => {
  await does("retire_character = AAA_eomer", ["Retire Éomer of Alpha from Kingdom of Alpha"], "a mod may write the name itself");
  await does("AAA_jane = { promote_character = democratic }", ["Jane Doe:", "  Jane Doe becomes country leader"], "an ideology is no name");
  await does("set_can_be_fired_in_advisor_role = { character = AAA_jane slot = council_seat value = no }", ["Jane Doe (Council Seat) now cannot be fired"]);
  await does('set_country_leader_name = { name = "X" }', [], "the game builds no line for it");
  await does("add_faction_goal = southern_mandate", ["Add faction goal Control the South to their faction"]);
  await does("add_faction_power_projection = 100", ["Add 100 faction power projection"]);
  await does("add_cic = 200", ["Add Economic Capacity Surplus: +200"]);
  const contested = "Hills becomes a contested state of Free State";
  await does("BBB = { add_contested_owner = 5 } 5 = { add_contested_owner = BBB }", ["Free State:", `  ${contested}`, "Hills:", `  ${contested}`]);
});
