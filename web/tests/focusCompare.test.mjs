// Run from web\:  node --test tests/focusCompare.test.mjs
// Comparing two paths of a focus tree: which focuses belong to a path, what
// they add up to, how long they take and what can go wrong (2026-12-24).
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { addUp, dateOf, dayOf } from "../src/lib/focusTrees/addUp.ts";
import { amountText, choicesOf, dangersOf, dateAfter, firstChoices, pickedBy, rowsOf, saidOf, spanOf } from "../src/lib/focusTrees/compare.ts";
import { Picker } from "../src/lib/focusTrees/pick.ts";
import { openMapSource, startOf } from "../src/lib/mapReader/customMap.ts";
import { openFocusSource, readMapFocuses } from "../src/lib/mapReader/focusTexts.ts";
import { GameFiles } from "../src/lib/mapReader/gameFiles.ts";
import { baseGame } from "./support/fakeGame.mjs";

const IDEAS = `ideas = {
  country = {
    prouder_nation = { modifier = { stability_factor = 0.15 war_support_factor = -0.05 } }
    works = { modifier = { industrial_capacity_factory = 0.1 } }
    better_works = { modifier = { industrial_capacity_factory = 0.25 } }
  }
  economy = { war_economy = { modifier = { consumer_goods_factor = 0.1 } } }
}`;
const LINES = `l_english:
 AAA: "Alpha"
 AAA_ADJ: "Alphan"
 BBB: "Beta"
 trouble.1.t: "Trouble in the Streets"
 AAA_warned_tt: "Too much of this will lead to a civil war."
 AAA_abroad_tt: "Starts a civil war in Beta."
 MODIFIER_STABILITY_FACTOR: "Stability"
 POLITICS_ADD_POLITICAL_POWER: "Political Power: $VALUE|=+0$"
 EFFECT_ADD_STABILITY: "Gain Base Stability: $VALUE|=+%0$"
 EFFECT_ADD_ARMY_EXPERIENCE: "Army Experience: $VALUE|=+0$"
 MODIFIER_CONSUMER_GOODS_FACTOR: "Consumer Goods"
 MODIFIER_WAR_SUPPORT_FACTOR: "War Support"
 MODIFIER_INDUSTRIAL_CAPACITY_FACTORY: "Factory Output"
`;

/** `focuses`: id → its script. Below each other, unless they say what they need. */
async function nation(focuses, more = {}) {
  const list = Object.entries(focuses).map(([id, script], at) => `focus = { id = ${id} cost = 10 x = ${at} y = ${at} ${script} }`);
  const files = await GameFiles.open(baseGame({
    "common/national_focus/alpha.txt": `focus_tree = { id = alpha default = yes ${list.join("\n")} }`,
    "common/ideas/more.txt": IDEAS,
    "common/dynamic_modifiers/own.txt": "growing = { enable = { always = yes } industrial_capacity_factory = growing_output }",
    "common/country_leader/more.txt": "leader_traits = { red_flame = { war_support_factor = 0.2 } }",
    "events/trouble.txt": `add_namespace = trouble
      country_event = { id = trouble.1 title = trouble.1.t option = { name = ok } option = { name = no country_event = trouble.2 } }
      country_event = { id = trouble.2 hidden = yes immediate = { start_civil_war = { ruling_party = communism ideology = neutrality size = 0.5 } } }`,
    "localisation/english/compare_l_english.yml": LINES,
    ...more,
  }), []);
  const source = await openMapSource(files);
  const { nations } = await readMapFocuses(source, await openFocusSource(files, true), null, startOf(source));
  const { gains, ...tree } = nations.AAA;
  const at = (id) => gains.stats.findIndex((stat) => stat.id === id);
  return {
    ...tree, gains,
    /** Stat → what these focuses change it by, for good. */
    after(...ids) {
      const outcome = addUp(tree.focuses, gains, ids);
      return { ...outcome, total: (id) => round(outcome.stats.get(at(id))?.total ?? 0), passing: (id) => round(outcome.stats.get(at(id))?.passing ?? 0) };
    },
  };
}
const round = (value) => Math.round(value * 1e6) / 1e6;
const reward = (script) => `completion_reward = { ${script} }`;

// ─── What it adds up to ─────────────────────────────────────────────────────

test("a spirit that another one takes the place of counts once", async () => {
  const { after } = await nation({
    one: reward("add_ideas = works"),
    two: `prerequisite = { focus = one } ${reward("swap_ideas = { remove_idea = works add_idea = better_works }")}`,
    gone: reward("remove_ideas = proud_nation"),
  });
  assert.equal(after("one").total("modifier:industrial_capacity_factory"), 0.1);
  assert.equal(after("one", "two").total("modifier:industrial_capacity_factory"), 0.25);
  assert.equal(after("gone").total("modifier:stability_factor"), -0.1, "what the nation began with is missed");
  assert.deepEqual(after("gone").lost, ["proud_nation"]);
  assert.deepEqual(after("one", "two").gained.map(({ thing }) => thing), ["better_works"]);
});

test("a law takes the place of the one before", async () => {
  const { after } = await nation({ law: reward("add_ideas = war_economy") });
  assert.equal(after("law").total("modifier:consumer_goods_factor"), -0.2, "10% instead of 30%");
});

test("what ends by itself is kept apart from what stays", async () => {
  const { after } = await nation({ rally: reward("add_timed_idea = { idea = prouder_nation days = 90 } add_stability = 0.05") });
  const result = after("rally");
  assert.equal(result.total("modifier:stability_factor"), 0.05);
  assert.equal(result.passing("modifier:stability_factor"), 0.15);
  assert.deepEqual(result.gained, [{ thing: "prouder_nation", days: 90, focus: "rally" }]);
});

test("factories, slots and political power are counted together", async () => {
  const { after } = await nation({
    one: reward("add_political_power = 100 random_owned_controlled_state = { add_extra_state_shared_building_slots = 2 add_building_construction = { type = industrial_complex level = 2 instant_build = yes } }"),
    two: reward("add_political_power = -30 1 = { add_building_construction = { type = industrial_complex level = 1 instant_build = yes } } 2 = { add_building_construction = { type = industrial_complex level = 9 instant_build = yes } }"),
  });
  const result = after("one", "two");
  assert.equal(result.total("once:add_political_power"), 70);
  assert.equal(result.total("once:building industrial_complex"), 3, "those in another country's state are not ours");
  assert.equal(result.total("once:building_slots"), 2);
});

test("a modifier that grows counts what the focuses add to it", async () => {
  const { after } = await nation({
    begin: reward("set_variable = { growing_output = 0.05 } add_dynamic_modifier = { modifier = growing }"),
    more: reward("add_to_variable = { growing_output = 0.1 }"),
  });
  assert.equal(after("begin").total("modifier:industrial_capacity_factory"), 0.05);
  assert.equal(after("begin", "more").total("modifier:industrial_capacity_factory"), 0.15);
});

test("an if is answered by what came before it, or said to depend on the game", async () => {
  const { after } = await nation({
    first: reward("add_ideas = works"),
    then: `prerequisite = { focus = first } ${reward("if = { limit = { has_idea = works } add_political_power = 50 } else = { add_political_power = 10 }")}`,
    alone: reward("if = { limit = { has_completed_focus = first } add_political_power = 5 }"),
    luck: reward("if = { limit = { has_war = yes } add_political_power = 7 }"),
  });
  assert.equal(after("first", "then").total("once:add_political_power"), 50);
  assert.equal(after("alone").total("once:add_political_power"), 0);
  assert.equal(after("first", "alone").total("once:add_political_power"), 5);
});

test("chance is quoted and never counted", async () => {
  const { after } = await nation({ dice: reward("random = { chance = 50 add_political_power = 70 }") });
  const result = after("dice");
  assert.equal(result.total("once:add_political_power"), 0);
  assert.equal(result.said.length, 1);
  assert.equal(result.said[0].maybe, true);
});

test("a new government brings its own leader's traits and loses the old one's", async () => {
  const { after } = await nation({
    turn: reward("create_country_leader = { name = red ideology = stalinism traits = { red_flame } } set_politics = { ruling_party = communism }"),
    other: reward("add_country_leader_trait = { trait = red_flame ideology = stalinism }"),
  });
  const result = after("turn");
  assert.equal(result.total("modifier:war_support_factor"), 0.2);
  assert.equal(result.total("modifier:stability_factor"), -0.05, "Iron will went with the old leader");
  assert.equal(after("other").total("modifier:war_support_factor"), 0, "that party isn't in power");
});

// ─── Time ───────────────────────────────────────────────────────────────────

test("days add up; a focus waits for its date and one with a last date goes first", async () => {
  const { after } = await nation({
    slow: "",
    dated: "available = { date > 1936.6.1 }",
    soon: "available = { date < 1936.3.1 }",
    cheaper: reward("reduce_focus_completion_cost = { focus = slow cost = 5 }"),
  });
  const one = after("slow");
  assert.deepEqual([one.days, one.focuses[0].days], [70, 70]);
  assert.equal(after("slow", "soon").focuses[0].id, "soon");
  const waits = after("dated");
  assert.equal(waits.waits[0].days, dayOf("1936.6.1") + 1 - dayOf("1936.1.1"));
  assert.equal(waits.days, waits.waits[0].days + 70);
  assert.equal(after("slow", "dated", "soon").waits[0].days, waits.waits[0].days - 140, "the others are done meanwhile");
  assert.deepEqual(after("soon", "slow").late, []);
  assert.equal(after("cheaper", "slow").days, 70 + 70, "in the order of the tree, so too late to help");
});

test("dates and lengths of time in words", () => {
  assert.deepEqual(dateOf(dayOf("1936.1.1") + 365 + 31), { year: 1937, month: 2, day: 1 });
  assert.equal(dateAfter("1936.1.1.12", 70), "12 March 1936");
  assert.equal(dateAfter(null, 70), null);
  assert.equal(spanOf(1), "1 day");
  assert.equal(spanOf(35), "35 days");
  assert.equal(spanOf(365), "1 year");
  assert.equal(spanOf(1750), "4 years and 10 months");
});

// ─── Dangers ────────────────────────────────────────────────────────────────

test("a civil war is found, also behind an event of an event", async () => {
  const { gains } = await nation({
    open: reward("start_civil_war = { ruling_party = communism ideology = neutrality size = 0.3 }"),
    hidden: reward("country_event = trouble.1"),
    theirs: reward("BBB = { start_civil_war = { ruling_party = communism ideology = neutrality size = 0.3 } }"),
    others: reward("if = { limit = { tag = BBB } start_civil_war = { ruling_party = communism ideology = neutrality size = 0.3 } }"),
  });
  assert.deepEqual(gains.dangers.open, [{ what: "civilWar", sure: true }]);
  assert.deepEqual(gains.dangers.hidden, [{ what: "civilWar", through: "Trouble in the Streets" }]);
  assert.equal(gains.dangers.theirs, undefined, "somebody else's");
  assert.equal(gains.dangers.others, undefined, "a branch for another nation");
});

test("losing land, being made a puppet, being attacked; and the mod's own warnings", async () => {
  const { gains } = await nation({
    land: reward("BBB = { transfer_state = 4 }"),
    bow: reward("BBB = { puppet = AAA }"),
    foe: reward("random_list = { 10 = { BBB = { declare_war_on = { target = AAA type = annex } } } 90 = { } }"),
    ours: reward("declare_war_on = { target = BBB type = annex }"),
    warned: reward("custom_effect_tooltip = AAA_warned_tt"),
    abroad: reward("custom_effect_tooltip = AAA_abroad_tt"),
    peace: reward("BBB = { transfer_state = 5 }"),
  });
  const { land, bow, foe, ours, warned, abroad, peace } = gains.dangers;
  assert.equal(land[0].what, "land");
  assert.equal(land[0].sure, true);
  assert.deepEqual(bow, [{ what: "puppet", who: "Free State", sure: true }]);
  assert.deepEqual(foe, [{ what: "attacked", who: "Free State" }], "perhaps");
  assert.deepEqual(ours, [{ what: "war", who: "Free State", sure: true }]);
  assert.deepEqual(warned, [{ what: "warning", who: "Too much of this will lead to a civil war." }]);
  assert.equal(abroad, undefined);
  assert.equal(peace, undefined, "a state that was never ours");
});

test("rebels, a way round, a preview, and a puppet for a moment", async () => {
  const { gains } = await nation({
    rebels: reward("country_event = rising.1"),
    round: reward("country_event = rising.10 country_event = rising.12"),
    preview: reward("effect_tooltip = { BBB = { puppet = AAA } }"),
    moment: reward("BBB = { puppet = AAA set_autonomy = { target = AAA autonomy_state = autonomy_free } }"),
    claims: reward("every_other_country = { limit = { tag = BBB } create_wargoal = { target = ROOT type = annex } }"),
    shown: reward("country_event = rising.20"),
  }, {
    "common/country_tags/01_more.txt": 'REB = "countries/BBB.txt"',
    "events/rising.txt": `add_namespace = rising
      country_event = { id = rising.1 option = { REB = { transfer_state = 4 declare_war_on = { target = AAA type = annex } } } }
      country_event = { id = rising.10 option = { country_event = rising.11 } }
      country_event = { id = rising.11 option = { country_event = rising.12 } }
      country_event = { id = rising.12 option = { country_event = rising.13 } }
      country_event = { id = rising.20 option = { effect_tooltip = { BBB = { puppet = ROOT } } } }
      country_event = { id = rising.13 option = { start_civil_war = { ruling_party = communism ideology = neutrality size = 0.5 } } }`,
  });
  assert.deepEqual(gains.dangers.rebels.map(({ what }) => what).sort(), ["civilWar", "land"], "a country that only comes to be on our land");
  assert.deepEqual(gains.dangers.round, [{ what: "civilWar" }], "the shortest way there counts");
  assert.deepEqual(gains.dangers.preview, [{ what: "puppet", who: "Free State" }], "perhaps");
  assert.equal(gains.dangers.moment, undefined);
  assert.deepEqual(gains.dangers.claims, [{ what: "attacked" }], "if there is one");
  assert.equal(gains.dangers.shown, undefined, "an event only tells of what others do");
});

test("each danger is told once, the worst first", () => {
  const danger = (focus, what, more) => ({ focus, danger: { what, ...more } });
  const lines = dangersOf({ dangers: [danger("a", "war", { who: "Beta", sure: true }), danger("b", "civilWar", { through: "News" }), danger("c", "civilWar", {})] });
  assert.deepEqual(lines.map(({ text }) => text), ["Can start a civil war", "Puts you at war with Beta"]);
  assert.deepEqual(lines[0].from, [{ focus: "b", through: "News" }, { focus: "c" }]);
  assert.deepEqual(lines.map(({ grave }) => grave), [true, false]);
});

// ─── Which focuses ──────────────────────────────────────────────────────────

const focus = (id, needs = [], excludes = [], days = 70, y = 0) => ({ id, name: id, x: 0, y, days, needs, excludes, filters: [], available: [], bypass: [], effects: [], description: "", icon: null });
const TREE = [
  focus("root"),
  focus("left", [["root"]], ["right"], 70, 1),
  focus("right", [["root"]], [], 70, 1),
  focus("left2", [["left"]], [], 70, 2),
  focus("left3", [["left2"]], [], 70, 3),
  focus("right2", [["right"]], [], 70, 2),
  focus("either", [["left3", "right2"]], [], 70, 4),
  focus("army"),
];

test("a focus brings what it needs, by the shorter way", () => {
  const picker = new Picker(TREE);
  assert.deepEqual([...picker.withNeeds(["left2"])].sort(), ["left", "left2", "root"]);
  assert.deepEqual([...picker.withNeeds(["either"])].sort(), ["either", "right", "right2", "root"]);
  assert.deepEqual([...picker.withNeeds(["left3", "either"])].sort(), ["either", "left", "left2", "left3", "root"], "the way that is there already");
});

test("of two that rule each other out one stays, the player's if they said so", () => {
  const picker = new Picker(TREE);
  const all = new Set(TREE.map(({ id }) => id));
  const usual = picker.possible(all);
  assert.deepEqual(usual.forks, [{ chosen: "left", instead: ["right"] }], "more hangs on the left");
  assert.equal(usual.focuses.includes("right2"), false);
  assert.equal(usual.focuses.includes("either"), true);
  const other = picker.possible(all, new Set(["right"]));
  assert.deepEqual(other.focuses, ["root", "right", "right2", "either", "army"]);
});

test("the whole tree is the path and all that still fits", () => {
  const picker = new Picker(TREE);
  assert.deepEqual(picker.everythingWith(new Set(["root", "right"])).focuses, ["root", "right", "right2", "either", "army"]);
  const strict = new Picker(TREE, [["army", "right2"], ["army", "root"]]);
  assert.deepEqual(strict.everythingWith(new Set(["root", "army"])).focuses.includes("army"), true, "what was picked stays, whatever a guess says");
  assert.deepEqual([...picker.without("left", new Set(["root", "left", "left2", "army"]))], ["root", "army"]);
});

test("conditions that keep focuses apart, and those that only ask for an order", async () => {
  const { gains, focuses } = await nation({
    one: "available = { NOT = { has_completed_focus = two } }",
    two: "available = { NOT = { has_completed_focus = one } }",
    late: "available = { NOT = { has_completed_focus = early } }",
    early: "",
  });
  assert.deepEqual(gains.order.rivals, [["one", "two"]]);
  assert.deepEqual(gains.order.before, { late: ["early"] });
  assert.deepEqual(addUp(focuses, gains, ["early", "late"]).focuses.map(({ id }) => id), ["late", "early"]);
});

test("every pick can be done from start to end", () => {
  const picker = new Picker(TREE);
  const gains = { stats: [], things: {}, start: { date: "1936.1.1", has: [], values: {}, ruling: null, heads: {} }, focuses: {}, dates: {}, dangers: {}, order: { rivals: [], sides: [], before: {} } };
  const { focuses, days } = addUp(TREE, gains, picker.withNeeds(["left3"]));
  assert.deepEqual(focuses.map(({ id }) => id), ["root", "left", "left2", "left3"]);
  assert.equal(days, 280);
});

// ─── The table ──────────────────────────────────────────────────────────────

const STATS = [
  { id: "modifier:stability_factor", name: "Stability", group: "politics", format: "+=%0" },
  { id: "modifier:some_cost", name: "Some cost", group: "economy", format: "-=%0" },
  { id: "once:popularity x", name: "Popularity", group: "politics", format: "Y=%0" },
  { id: "rule:x", name: "Can do it", group: "diplomacy" },
];
const outcome = (totals, focuses = [], said = []) => ({ stats: new Map(Object.entries(totals).map(([at, total]) => [Number(at), { total, passing: 0, from: [] }])), focuses: focuses.map((id) => ({ id })), said });

test("the better side by the game's own colors: a lower cost, a higher bonus", () => {
  const { headlines, groups } = rowsOf(STATS, [outcome({ 0: 0.1, 1: -0.1, 2: 0.2, 3: 1 }), outcome({ 0: 0.25, 1: 0.05, 2: 0.1 })]);
  assert.deepEqual(headlines.map(({ stat, better }) => [stat.name, better]), [["Stability", 1]]);
  assert.deepEqual(groups.map(({ name, rows }) => [name, rows.map(({ better }) => better)]), [["Economy", [0]], ["Politics", [null]], ["Diplomacy", [null]]]);
  assert.equal(rowsOf(STATS, [outcome({ 0: 0.1 }), outcome({ 0: 0.1 })]).headlines[0].same, true);
  assert.equal(rowsOf(STATS, [outcome({ 0: 0.1 })]).headlines[0].better, null, "one path alone is no better");
  assert.deepEqual([amountText(0.25, STATS[0]), amountText(1, STATS[3]), amountText(-1, STATS[3])], ["§G+25%§!", "§GYes§!", "§RNo longer§!"]);
});

test("what both sides do is only quoted when asked for", () => {
  const line = (focusId) => ({ focus: focusId, group: "war", lines: [{ depth: 0, text: "x" }], maybe: false });
  const both = [outcome({}, ["a", "b"], [line("a"), line("b")]), outcome({}, ["a"], [line("a")])];
  assert.deepEqual(saidOf(both, false).map(({ sides }) => sides.map(({ length }) => length)), [[1, 0]]);
  assert.deepEqual(saidOf(both, true).map(({ sides }) => sides.map(({ length }) => length)), [[2, 1]]);
});

test("the paths to choose from, and which two come first", () => {
  const path = (name, level, focuses) => ({ name, level, focuses });
  const parts = [
    { kind: "politics", focuses: [0, 1, 2], paths: [path("Left", 0, [1]), path("Inside", 1, [3]), path("Beside", 1, [4]), path("Right", 0, [2])] },
    { kind: "army", focuses: [7], paths: [] },
  ];
  assert.deepEqual(choicesOf(parts).map(({ name, choices }) => [name, choices.map(({ value }) => value)]), [
    ["Politics", ["politics/0", "politics/1", "politics/2", "politics/3", "politics"]], ["Army", ["army"]],
  ]);
  assert.deepEqual(firstChoices(parts, null), ["politics/0", "politics/3"]);
  assert.deepEqual(firstChoices(parts, { kind: "politics", path: 2 }), ["politics/2", "politics/1"]);
  const picker = new Picker(TREE);
  assert.deepEqual(pickedBy("politics/1", new Set(), [], { parts, focuses: TREE }, picker).focuses, ["root", "left", "left2"]);
  assert.deepEqual(pickedBy("own", new Set(["army"]), [], { parts, focuses: TREE }, picker).focuses, ["army"]);
  assert.deepEqual(pickedBy("", new Set(), [], { parts, focuses: TREE }, picker).focuses, []);
});

// ─── What only looks as if it happened ──────────────────────────────────────

const PP = "once:add_political_power";
const textOf = (said) => said.map(({ lines }) => lines.map(({ text }) => text.replace(/§./g, "")).join(" / ")).join(" | ");

test("what the game only shows is not counted", async () => {
  const { after } = await nation({
    told: reward("effect_tooltip = { add_political_power = 40 } hidden_effect = { add_political_power = 40 }"),
    asked: reward("custom_effect_tooltip = accept_tt effect_tooltip = { add_political_power = 25 } custom_effect_tooltip = refuse_tt effect_tooltip = { add_political_power = -25 }"),
    inside: reward("effect_tooltip = { custom_effect_tooltip = accept_tt add_political_power = 25 }"),
    later: reward("effect_tooltip = { add_ideas = works }"),
    sometimes: reward("effect_tooltip = { add_political_power = 30 } hidden_effect = { if = { limit = { has_war = yes } add_political_power = 30 } }"),
    others: reward("add_political_power = 5 effect_tooltip = { BBB = { add_political_power = 60 } }"),
  }, { "localisation/english/tips_l_english.yml": 'l_english:\n accept_tt: "If they accept:"\n refuse_tt: "Effect if they Reject:"\n POLITICS_ADD_POLITICAL_POWER: "Political Power: $VAL|+=0$"\n' });
  assert.equal(after("told").total(PP), 40, "once, though it is there twice");
  assert.equal(after("told").said.length, 0);
  assert.equal(after("asked").total(PP), 0);
  assert.match(textOf(after("asked").said), /^If they accept: \/ .+ \/ Effect if they Reject: \/ /);
  assert.ok(after("asked").said.every(({ maybe }) => maybe));
  assert.equal(after("inside").total(PP), 0);
  assert.ok(after("inside").said.every(({ maybe }) => maybe));
  assert.equal(after("later").gained.length, 0);
  assert.match(textOf(after("later").said), /works/i);
  assert.equal(after("later").said[0].maybe, true);
  assert.equal(after("sometimes").total(PP), 0);
  assert.equal(after("sometimes").said.length, 1, "what may happen is told once");
  assert.equal(after("others").total(PP), 5);
});

test("a stand-in for a modifier that grows is left out", async () => {
  const { after } = await nation({
    begin: reward("set_variable = { growing_output = 0.05 } add_dynamic_modifier = { modifier = growing }"),
    more: reward("add_to_variable = { growing_output = 0.1 } effect_tooltip = { add_ideas = works } custom_effect_tooltip = more_tt"),
  }, { "localisation/english/tips_l_english.yml": 'l_english:\n more_tt: "Factory Output: §G+10%§!\\nParty support: §G+10%§!"\n' });
  assert.equal(after("begin", "more").total("modifier:industrial_capacity_factory"), 0.15);
  assert.equal(textOf(after("begin", "more").said), "Party support: +10%", "only the line about what is counted goes");
});

test("what happens out of sight counts next to what is seen", async () => {
  const { after } = await nation({
    both: reward("add_political_power = 35 hidden_effect = { add_political_power = 300 }"),
    begun: `select_effect = { add_political_power = -20 } ${reward("add_stability = 0.05")}`,
    spirit: reward("add_ideas = giver"),
  }, { "common/ideas/giver.txt": "ideas = { country = { giver = { on_add = { add_research_slot = 1 if = { limit = { has_war = yes } add_political_power = 9 } } modifier = { stability_factor = 0.1 } } } }" });
  assert.equal(after("both").total(PP), 335);
  assert.equal(after("begun").total(PP), -20, "what it costs to begin it");
  assert.equal(after("spirit").total("once:add_research_slot"), 1, "a spirit can bring something of its own");
});

test("forts in several provinces, recruits and people, gifts to others", async () => {
  const { after } = await nation({
    forts: reward("1 = { add_building_construction = { type = bunker level = 2 province = { id = 1 id = 2 id = 3 } instant_build = yes } custom_override_tooltip = { tooltip = works_tt add_building_construction = { type = bunker level = 1 province = 4 instant_build = yes } } }"),
    all: reward("1 = { add_building_construction = { type = bunker level = 2 province = { all_provinces = yes limit_to_border = yes } instant_build = yes } }"),
    begun: reward("1 = { add_building_construction = { type = bunker level = 2 province = 1 } }"),
    people: reward("add_manpower = 500 1 = { add_manpower = 20000 }"),
    guns: reward("add_equipment_to_stockpile = { type = infantry_equipment amount = 1000 } send_equipment = { type = infantry_equipment amount = 400 target = BBB }"),
    ruler: reward("add_popularity = { ideology = ROOT popularity = 0.1 }"),
  }, { "localisation/english/tips_l_english.yml": 'l_english:\n bunker: "Land Fort"\n EFFECT_ADD_BUILDING_CONSTRUCTION_PROVINCE: "Start construction of $NUMBER$ $BUILDING$ in $LOCATION$."\n EFFECT_ADD_BUILDING_CONSTRUCTION_INSTANT_PROVINCE: "Add $NUMBER$ $BUILDING$ in $LOCATION$."\n works_tt: "A fort."\n' });
  assert.equal(after("forts").total("once:building bunker"), 7);
  assert.equal(after("forts").said.length, 0, "what is counted needs no words");
  assert.equal(after("all").total("once:building bunker"), 0, "nobody says how many provinces that is");
  assert.equal(after("all").said.length, 1);
  assert.equal(after("begun").total("once:building bunker"), 0, "somebody still has to build it");
  assert.equal(after("begun").said.length, 1);
  assert.equal(after("people").total("once:add_manpower"), 500);
  assert.equal(after("people").total("once:population"), 20000);
  assert.equal(after("guns").total("once:equipment infantry_equipment"), 600);
  assert.equal([...after("ruler").stats.values()].filter(({ total }) => round(total) === 0.1).length, 1, "for whoever is in power");
});

// ─── Numbers a mod works out ────────────────────────────────────────────────

const SCORES = {
  "common/dynamic_modifiers/own.txt": `growing = { enable = { always = yes } industrial_capacity_factory = growing_output }
    moody = { enable = { always = yes } stability_factor = mood }`,
  "common/scripted_effects/scores.txt": `work_it_out = {
      set_temp_variable = { share = strength }
      multiply_temp_variable = { share = 0.01 }
      clamp_temp_variable = { var = share min = 0 max = 0.08 }
      set_variable = { growing_output = share }
    }`,
  "common/on_actions/moods.txt": "on_actions = { on_daily = { effect = { set_variable = { mood = global.weather } } } }",
};

test("a number that is worked out from others follows them", async () => {
  const { after, gains } = await nation({
    begin: reward("add_dynamic_modifier = { modifier = growing } set_variable = { strength = 2 } work_it_out = yes"),
    more: reward("add_to_variable = { strength = 3 } work_it_out = yes"),
    most: reward("add_to_variable = { strength = 30 } work_it_out = yes"),
    bonus: reward("if = { limit = { check_variable = { strength > 4 } } add_political_power = 50 } else = { add_political_power = 1 }"),
    whole: reward("set_variable = { growing_output = { value = strength multiply = 0.01 add = 0.5 } }"),
  }, SCORES);
  const output = "modifier:industrial_capacity_factory";
  assert.equal(after("begin").total(output), 0.02);
  assert.equal(after("begin", "more").total(output), 0.05);
  assert.equal(after("begin", "more", "most").total(output), 0.08, "never more than the mod allows");
  assert.equal(after("begin", "bonus").total(PP), 1);
  assert.equal(after("begin", "more", "bonus").total(PP), 50);
  assert.equal(after("begin", "whole").total(output), 0.52);
  assert.deepEqual(gains.focuses.begin.filter(({ do: what }) => what !== "gain"), [{ do: "set", name: "strength", value: 2 }, { do: "set", name: "growing_output", value: 0.02 }], "what is certain is worked out beforehand");
});

test("what a mod sets anew every day is said, not counted", async () => {
  const { after } = await nation({ calm: reward("add_dynamic_modifier = { modifier = moody } add_to_variable = { mood = 0.2 }"), luck: reward("add_dynamic_modifier = { modifier = growing } set_variable_to_random = growing_output") }, SCORES);
  for (const id of ["calm", "luck"]) {
    const result = after(id);
    assert.equal(result.stats.size, 0);
    assert.match(textOf(result.said), /grows and shrinks with the game: \/ (Stability|Factory Output)/);
    assert.ok(result.said.every(({ maybe }) => maybe));
  }
});

test("after an if the text goes by how things stand, the sum by what was done", async () => {
  const { after } = await nation({
    first: reward("add_ideas = works"),
    gift: reward("set_temp_variable = { gift = 5 } if = { limit = { has_idea = works } multiply_temp_variable = { gift = 2 } } custom_effect_tooltip = gift_tt add_political_power = gift"),
    apart: reward("set_variable = { growing_output = 0.1 } add_dynamic_modifier = { modifier = growing } if = { limit = { has_idea = works } add_to_variable = { growing_output = 0.2 } }"),
  }, { "localisation/english/tips_l_english.yml": 'l_english:\n gift_tt: "A gift of [?gift|0]"\n' });
  assert.match(textOf(after("gift").said), /A gift of 5/);
  assert.equal(after("first", "gift").total(PP), 0, "a number that may be another one is not counted");
  assert.equal(after("apart").total("modifier:industrial_capacity_factory"), 0.1);
  assert.equal(after("first", "apart").total("modifier:industrial_capacity_factory"), 0.4, "0.1 from the works, 0.3 from the modifier");
});

// ─── What only a condition asks for ─────────────────────────────────────────

test("a focus that a condition asks for belongs to the path and comes first", async () => {
  const { after, focuses, gains } = await nation({
    goal: "available = { has_completed_focus = far has_war = no }",
    far: "",
    either: "available = { custom_trigger_tooltip = { tooltip = x OR = { has_completed_focus = far has_completed_focus = near } } }",
    near: "",
    unless: "available = { OR = { has_completed_focus = far has_war = yes } }",
    rival: "mutually_exclusive = { focus = foe } available = { has_completed_focus = foe }",
    foe: "",
    top: "available = { has_completed_focus = below }",
    below: "prerequisite = { focus = top }",
  });
  assert.deepEqual(gains.order.needs, { goal: [["far"]], either: [["far", "near"]] }, "not what rules it out, nor what comes after it");
  const picker = new Picker(focuses, gains.order.rivals, gains.order.needs);
  assert.deepEqual([...picker.withNeeds(["goal"])], ["goal", "far"]);
  assert.deepEqual(after("goal", "far").focuses.map(({ id }) => id), ["far", "goal"]);
});

test("whoever switches to a focus gets the choice that leads to it", () => {
  const focus = (id, y, needs = [], excludes = []) => ({ id, y, x: 0, days: 70, needs, excludes });
  const picker = new Picker([
    focus("left", 0, [], ["right"]), focus("right", 0), focus("left2", 1, [["left"]]), focus("left3", 2, [["left2"]]),
    focus("plan", 3, [["right"]], ["other"]), focus("other", 3, [["left"]]),
  ]);
  const all = new Set(["left", "right", "left2", "left3", "plan", "other"]);
  assert.ok(!picker.possible(all).focuses.includes("plan"));
  assert.deepEqual(picker.possible(all, new Set(["plan"])).focuses, ["right", "plan"]);
});

test("rebels made from the nation, a mission of others, a country without a name; and what will not happen", async () => {
  const { gains } = await nation({
    split: reward("create_dynamic_country = { original_tag = AAA declare_war_on = { target = PREV type = civil_war } }"),
    marked: reward("RED = { add_civil_war_target = AAA }"),
    unnamed: reward("create_dynamic_country = { original_tag = AAA save_global_event_target_as = rebels } event_target:rebels = { annex_country = { target = AAA } }"),
    mission: reward("BBB = { activate_mission = plot }"),
    sold: reward("country_event = sale.1"),
    calm: reward("custom_effect_tooltip = calm_tt"),
  }, {
    "common/decisions/plots.txt": "plots = { plot = { days_mission_timeout = 30 activation = { always = no } timeout_effect = { AAA = { start_civil_war = { ruling_party = communism ideology = neutrality size = 0.5 } } } } }",
    "events/sale.txt": `add_namespace = sale
      country_event = { id = sale.1 option = { event_target:buyer = { country_event = sale.2 } } }
      country_event = { id = sale.2 option = { annex_country = { target = FROM } } }`,
    "localisation/english/tips_l_english.yml": 'l_english:\n calm_tt: "The Alphans will not revolt during the civil war."\n',
  });
  assert.deepEqual(gains.dangers.split.map(({ what }) => what), ["civilWar"]);
  assert.deepEqual(gains.dangers.marked.map(({ what }) => what), ["civilWar"]);
  assert.deepEqual(gains.dangers.unnamed.map(({ what }) => what), ["civilWar"], "whoever was just made from the nation");
  assert.deepEqual(gains.dangers.mission.map(({ what }) => what), ["civilWar"]);
  assert.deepEqual(gains.dangers.sold.map(({ what }) => what), ["annexed"]);
  assert.equal(gains.dangers.calm, undefined);
});

// ─── What a second look at 18 mods brought to light ─────────────────────────

const spirits = (text) => ({ "common/ideas/second.txt": `ideas = { country = { ${text} } }` });

test("a spirit written in two pieces, and conditions of the mod's own", async () => {
  const { after } = await nation({
    halves: reward("add_ideas = halves"),
    first: reward("raise = yes"),
    second: reward("raise = yes"),
  }, {
    ...spirits("halves = { modifier = { } modifier = { stability_factor = 0.1 } } stage_1 = { modifier = { war_support_factor = 0.01 } } stage_2 = { modifier = { war_support_factor = 0.02 } }"),
    "common/scripted_triggers/stages.txt": "has_stage = { OR = { has_idea = stage_1 has_idea = stage_2 } }",
    "common/scripted_effects/stages.txt": "raise = { if = { limit = { has_idea = stage_1 } swap_ideas = { remove_idea = stage_1 add_idea = stage_2 } } if = { limit = { has_stage = no } add_ideas = stage_1 } }",
  });
  assert.equal(after("halves").total("modifier:stability_factor"), 0.1);
  assert.equal(after("first").total("modifier:war_support_factor"), 0.01);
  assert.equal(after("first", "second").total("modifier:war_support_factor"), 0.02, "one stage takes the place of the other");
});

test("research slots only up to a number, and one that is only lent", async () => {
  const { after } = await nation({
    few: reward("if = { limit = { amount_research_slots < 4 } add_research_slot = 1 } else = { add_political_power = 100 }"),
    more: reward("if = { limit = { amount_research_slots < 4 } add_research_slot = 1 } else = { add_political_power = 100 }"),
    lent: reward("add_timed_idea = { idea = lent_slot days = 100 } add_research_slot = 1"),
    taken: `prerequisite = { focus = lent } ${reward("remove_ideas = lent_slot")}`,
  }, { ...spirits("lent_slot = { on_remove = { add_research_slot = -1 } }"), "history/countries/AAA - Alpha.txt": "capital = 1 set_research_slots = 3 set_politics = { ruling_party = neutrality } set_popularities = { neutrality = 60 communism = 40 }" });
  assert.equal(after("few").total("once:add_research_slot"), 1);
  assert.equal(after("few", "more").total("once:add_research_slot"), 1);
  assert.equal(after("few", "more").total("once:add_political_power"), 100);
  assert.equal(after("lent").total("once:add_research_slot"), 0, "gone again after 100 days");
  assert.equal(after("lent", "taken").total("once:add_research_slot"), 0);
});

test("factories that only move, and what happens to a target nobody knows", async () => {
  const { after } = await nation({
    move: reward("1 = { remove_building = { type = arms_factory level = 1 } } every_core_state = { random_select_amount = 1 add_building_construction = { type = arms_factory level = 1 instant_build = yes } }"),
    gift: reward("event_target:somebody = { add_offsite_building = { type = arms_factory level = 2 } }"),
  });
  assert.equal(after("move").total("once:building arms_factory"), 0);
  assert.equal(after("gift").total("once:building arms_factory"), 0);
  assert.equal(after("gift").said.length, 1);
});

test("an event with one choice happens as it stands, one with several is only named", async () => {
  const { after, gains } = await nation({
    one: reward("add_political_power = -25 hidden_effect = { country_event = { id = after.1 days = 10 } }"),
    several: reward("country_event = after.3"),
    others: reward("BBB = { country_event = after.1 }"),
  }, { "events/after.txt": `add_namespace = after
    country_event = { id = after.1 title = trouble.1.t option = { name = ok add_political_power = 30 country_event = after.2 } }
    country_event = { id = after.2 hidden = yes immediate = { add_stability = -0.1 } }
    country_event = { id = after.3 option = { name = a add_political_power = 5 } option = { name = b add_political_power = 6 } option = { name = c trigger = { tag = BBB } add_political_power = 7 } }` });
  assert.equal(after("one").total("once:add_political_power"), 5);
  assert.equal(after("one").total("modifier:stability_factor"), -0.1);
  assert.equal(after("several").total("once:add_political_power"), 0);
  assert.equal(after("others").total("once:add_political_power"), 0);
  assert.ok(!Object.keys(gains.focuses).includes("after.1"));
});

test("a spirit taken away at once, twice the same, and one that ends with the war or the government", async () => {
  const { after } = await nation({
    shown: reward("add_timed_idea = { idea = plans days = 90 } hidden_effect = { remove_ideas = plans }"),
    rally: reward("add_timed_idea = { idea = plans days = 90 }"),
    again: reward("add_timed_idea = { idea = plans days = 90 }"),
    war: reward("add_ideas = war_effort"),
    old: reward("add_ideas = old_order"),
    kept: reward("add_ideas = { empty_end other_leader }"),
    turn: reward("set_politics = { ruling_party = communism }"),
  }, spirits(`plans = { modifier = { war_support_factor = 0.1 } }
    empty_end = { cancel = { } modifier = { war_support_factor = 0.1 } }
    other_leader = { cancel = { NOT = { has_country_leader = { character = AAA_nobody } } } modifier = { war_support_factor = 0.05 } }
    war_effort = { cancel = { has_war = no } modifier = { war_support_factor = 0.3 } }
    old_order = { cancel = { NOT = { has_government = neutrality } } modifier = { stability_factor = 0.2 } }`));
  assert.equal(after("shown").passing("modifier:war_support_factor"), 0);
  assert.equal(after("rally", "again").passing("modifier:war_support_factor"), 0.1);
  assert.equal(after("war").total("modifier:war_support_factor"), 0);
  assert.equal(after("war").passing("modifier:war_support_factor"), 0.3);
  assert.equal(after("war").gained[0].until, true);
  assert.equal(round(after("kept").total("modifier:war_support_factor")), 0.15, "nothing in them says that they end");
  assert.equal(after("old").total("modifier:stability_factor"), 0.2);
  assert.equal(after("old", "turn").total("modifier:stability_factor"), after("turn").total("modifier:stability_factor"));
});

test("what a focus asks for is there by then, or gone, without its doing", async () => {
  const { after } = await nation({
    calm: `available = { OR = { has_idea = riots has_idea = small_riots } } ${reward("swap_ideas = { remove_idea = riots add_idea = small_riots }")}`,
    prize: reward("add_ideas = prize"),
    later: `prerequisite = { focus = prize } available = { NOT = { has_idea = prize } } ${reward("add_political_power = 10")}`,
  }, spirits("riots = { modifier = { stability_factor = -0.15 } } small_riots = { modifier = { stability_factor = -0.1 } } prize = { modifier = { stability_factor = 0.3 } }"));
  assert.equal(after("calm").total("modifier:stability_factor"), 0.05);
  assert.match(after("calm").said[0].lines[0].text, /^Counted as if you have/);
  assert.equal(after("prize", "later").total("modifier:stability_factor"), 0);
});

test("dates are those of the day a focus is done; flags put focuses in order and make them wait", async () => {
  const { after } = await nation({
    cheap: reward("if = { limit = { date < 1936.4.1 } add_political_power = -300 } else = { add_political_power = -100 }"),
    late: `available = { has_country_flag = { flag = purged days > 100 } } ${reward("add_stability = 0.1")}`,
    purge: `available = { NOT = { has_country_flag = settled } } ${reward("set_country_flag = purged")}`,
    peace: reward("set_country_flag = settled"),
  });
  assert.equal(after("cheap").total("once:add_political_power"), -300);
  assert.equal(after("purge", "peace", "cheap").focuses.map(({ id }) => id).indexOf("purge") < after("purge", "peace", "cheap").focuses.map(({ id }) => id).indexOf("peace"), true);
  const path = after("late", "purge", "peace");
  assert.deepEqual(path.focuses.map(({ id }) => id), ["purge", "peace", "late"]);
  assert.deepEqual(path.waits, [{ focus: "late", days: 31, date: "1936.6.20" }], "100 days and one after the purge, 70 of them used");
});

test("a focus nobody can pick takes no time, and members of a joint one get their own share", async () => {
  const { after, gains } = await nation({
    crowned: `available = { always = no } ${reward("add_political_power = 50")}`,
    advised: `available = { if = { limit = { has_country_flag = at_it } custom_override_tooltip = { tooltip = at_it_tt always = no } } else = { custom_override_tooltip = { tooltip = not_yet_tt always = no } } } ${reward("add_stability = 0.02")}`,
    begin: reward("clr_country_flag = at_it"),
    elected: `cost = 9999 ${reward("add_stability = 0.05")}`,
    joint: "available = { tag = BBB } completion_reward_joint_originator = { add_political_power = -200 } completion_reward_joint_member = { add_political_power = 25 }",
    named: "available = { original_tag = BBB } completion_reward_joint_originator = { add_political_power = -200 AAA = { add_political_power = 8 } 2 = { add_extra_state_shared_building_slots = 5 } 1 = { add_extra_state_shared_building_slots = 1 } } completion_reward_joint_member = { }",
  });
  assert.equal(after("named").total("once:add_political_power"), 8, "what the other one gets is theirs, what names us is ours");
  assert.equal(after("named").total("once:building_slots"), 1);
  assert.equal(after("crowned", "joint").days, 0);
  assert.equal(after("crowned").total("once:add_political_power"), 50);
  assert.equal(after("joint").total("once:add_political_power"), 25);
  assert.deepEqual(gains.dates.elected, { self: true }, "nobody waits 190 years");
  assert.equal(after("elected").days, 0);
  assert.equal(after("advised").days, 0, "only its advisor does it, whichever branch it is");
});

test("what hangs on parties, on more factories or on the game's numbers is quoted", async () => {
  const { after } = await nation({
    votes: reward("set_temp_variable = { share = party_popularity@communism } multiply_temp_variable = { share = 0.5 } add_stability = share"),
    grown: reward("if = { limit = { num_of_factories > 200 } add_political_power = 40 }"),
    never: reward("if = { limit = { tag = BBB } add_political_power = 40 }"),
    reset: reward("add_popularity = { ideology = communism popularity = 0.2 } set_political_party = { ideology = communism popularity = 0 }"),
    learnt: reward("effect_tooltip = { army_experience = 25 } hidden_effect = { army_experience = 125 }"),
  });
  assert.equal(after("votes").total("modifier:stability_factor"), 0);
  assert.deepEqual(after("votes").said.map(({ maybe }) => maybe), [true]);
  assert.deepEqual(after("grown").said.map(({ maybe }) => maybe), [true]);
  assert.equal(after("never").said.length, 0, "it will never be another nation");
  assert.ok(after("reset").total("once:popularity communism") <= 0);
  assert.equal(after("learnt").total("once:army_experience"), 25);
});

test("wars joined and nations set free are dangers too", async () => {
  const { gains } = await nation({
    join: reward("add_to_war = { targeted_alliance = BBB enemy = CCC }"),
    free: reward("release = DDD"),
  }, { "history/states/1-One.txt": "state = { id = 1 name = STATE_1 manpower = 1000 state_category = town history = { owner = AAA add_core_of = AAA add_core_of = DDD buildings = { arms_factory = 2 industrial_complex = 4 } } provinces = { 1 } }" });
  assert.deepEqual(gains.dangers.join.map(({ what, sure }) => [what, sure]), [["war", true]]);
  assert.deepEqual(gains.dangers.free.map(({ what }) => what), ["land"]);
});

// ─── What a third look at 18 mods brought to light ──────────────────────────

test("a focus gets cheaper by days, not by weeks", async () => {
  const { after, gains } = await nation({
    plan: reward("reduce_focus_completion_cost = { focus = works_plan cost = 35 }"),
    works_plan: `prerequisite = { focus = plan } ${reward("add_political_power = 10")}`,
  });
  assert.deepEqual(gains.focuses.plan.find((step) => step.do === "shorten"), { do: "shorten", focuses: ["works_plan"], days: 35 });
  assert.deepEqual(after("plan", "works_plan").focuses.map(({ days }) => days), [70, 35]);
});

test("names fit whichever letters are capitals", async () => {
  const { after } = await nation({
    give: reward("add_ideas = WORKS"),
    swap: `prerequisite = { focus = give } ${reward("swap_ideas = { remove_idea = Works add_idea = Better_Works }")}`,
    ask: `prerequisite = { focus = swap } ${reward("if = { limit = { has_idea = BETTER_works } add_political_power = 15 }")}`,
    own: reward("remove_ideas = Proud_Nation"),
  });
  assert.equal(after("give").total("modifier:industrial_capacity_factory"), 0.1);
  assert.equal(after("give", "swap").total("modifier:industrial_capacity_factory"), 0.25);
  assert.equal(after("give", "swap", "ask").total("once:add_political_power"), 15);
  assert.deepEqual(after("own").lost, ["proud_nation"]);
});

const PEOPLE = {
  "common/characters/more.txt": `characters = {
    AAA_rival = { name = AAA_rival country_leader = { ideology = despotism traits = { grim } expire = "1.1.1.1" id = -1 } }
    AAA_red = { name = AAA_red country_leader = { ideology = stalinism traits = { red_flame } expire = "1.1.1.1" id = -1 } }
  }`,
  "common/country_leader/people.txt": "leader_traits = { grim = { war_support_factor = 0.1 } grand = { war_support_factor = 0.3 } red_flame = { war_support_factor = 0.2 } }",
};

test("traits written with the person themself, who may not lead yet", async () => {
  const { after } = await nation({
    grander: reward("AAA_boss = { swap_country_leader_traits = { remove = iron_will add = grand } }"),
    waiting: reward("AAA_rival = { remove_country_leader_trait = grim add_country_leader_trait = grand }"),
    rival: reward("AAA_rival = { promote_character = despotism }"),
    dies: reward("kill_country_leader = yes"),
    leaves: reward("AAA_rival = { retire = yes }"),
  }, PEOPLE);
  assert.equal(after("grander").total("modifier:war_support_factor"), 0.3);
  assert.equal(after("grander").total("modifier:stability_factor"), -0.05, "the old trait is gone");
  assert.equal(after("waiting").total("modifier:war_support_factor"), 0, "somebody else leads");
  assert.equal(after("rival").total("modifier:war_support_factor"), 0.1);
  assert.equal(after("rival").total("modifier:stability_factor"), -0.05);
  assert.equal(after("waiting", "rival").total("modifier:war_support_factor"), 0.3, "they bring along what they learnt");
  assert.equal(after("dies").total("modifier:stability_factor"), -0.05);
  assert.equal(after("leaves").total("modifier:stability_factor"), 0, "not the one who leads");
});

test("who leads is asked of the leader the path has by then", async () => {
  const { after } = await nation({
    rival: reward("promote_character = AAA_rival"),
    land: reward("if = { limit = { has_country_leader = { character = AAA_boss ruling_only = yes } } add_political_power = 7 } else_if = { limit = { has_country_leader = { character = AAA_rival } } add_political_power = 10 }"),
    asks: `available = { has_country_leader = { character = AAA_red } } ${reward("if = { limit = { has_country_leader = { character = AAA_red } } AAA_red = { swap_country_leader_traits = { remove = red_flame add = grand } } } else = { add_country_leader_trait = grand }")}`,
  }, PEOPLE);
  assert.equal(after("land").total("once:add_political_power"), 7);
  assert.equal(after("rival", "land").total("once:add_political_power"), 10);
  const asked = after("asks");
  assert.equal(asked.total("modifier:war_support_factor"), 0.3, "0.2 of the old trait is gone");
  assert.match(asked.said[0].lines[0].text, /^Counted as if .* leads the country by then/);
});

test("news of one's own, a choice that is always there, and what comes again and again", async () => {
  const { after } = await nation({
    news: reward("news_event = { id = third.1 days = 3 }"),
    others: reward("news_event = third.2"),
    empty: reward("country_event = third.3 effect_tooltip = { add_stability = -0.2 }"),
    circle: reward("add_dynamic_modifier = { modifier = growing } set_variable = { growing_output = 0.05 } country_event = { id = third.4 days = 91 }"),
  }, { "events/third.txt": `add_namespace = third
    news_event = { id = third.1 option = { add_political_power = 70 } }
    news_event = { id = third.2 major = yes fire_for_sender = no option = { add_political_power = 70 } }
    country_event = { id = third.3 option = { name = ok trigger = { } add_stability = -0.2 } }
    country_event = { id = third.4 hidden = yes immediate = { add_political_power = 1 add_to_variable = { growing_output = 0.015 } country_event = { id = third.4 days = 91 } } }` });
  assert.equal(after("news").total("once:add_political_power"), 70);
  assert.equal(after("others").total("once:add_political_power"), 0);
  assert.equal(after("empty").total("modifier:stability_factor"), -0.2);
  const circle = after("circle");
  assert.equal(circle.total("modifier:industrial_capacity_factory"), 0, "nobody knows how often");
  assert.equal(circle.total("once:add_political_power"), 0);
  assert.ok(circle.said.some(({ lines }) => /grows and shrinks/.test(lines[0].text)));
});

test("what the nation gets in its own civil war", async () => {
  const { after } = await nation({ war: reward("start_civil_war = { ruling_party = communism ideology = neutrality size = 0.5 add_political_power = 500 ROOT = { hidden_effect = { add_stability = 0.3 } } }") });
  assert.equal(after("war").total("modifier:stability_factor"), 0.3);
  assert.equal(after("war").total("once:add_political_power"), 0, "that is for the rebels");
});

test("dangers: whom a decision is aimed at, news, and rules that are off", async () => {
  const { gains } = await nation({
    aimed: reward("activate_targeted_decision = { target = BBB decision = strike }"),
    news: reward("hidden_effect = { news_event = { id = third.5 days = 30 } }"),
    rule: reward("if = { limit = { has_game_rule = { rule = split option = on } } start_civil_war = { ruling_party = communism ideology = neutrality size = 0.5 } }"),
  }, {
    "common/decisions/strikes.txt": "strikes = { strike = { days_remove = 30 remove_effect = { declare_war_on = { target = FROM type = annex_everything } if = { limit = { FROM = { tag = DDD } } declare_war_on = { target = CCC type = annex_everything } } } } }",
    "common/game_rules/split.txt": "split = { default = { name = off } option = { name = on } }",
    "events/third.txt": "add_namespace = third\n news_event = { id = third.5 hidden = yes immediate = { declare_war_on = { target = DDD type = annex_everything } } }",
  });
  assert.deepEqual(gains.dangers.aimed.map(({ what, who }) => [what, who]), [["war", "Free State"]], "and not Gamma, which is for another target");
  assert.deepEqual(gains.dangers.news.map(({ what, who }) => [what, who]), [["war", "Delta"]]);
  assert.equal(gains.dangers.rule, undefined);
});

test("a rest between focuses, and what one government still has to do", async () => {
  const { after } = await nation({
    first: reward("set_country_flag = { flag = tired value = 1 days = 100 }"),
    second: `prerequisite = { focus = first } available = { NOT = { has_country_flag = tired } } ${reward("add_stability = 0.1")}`,
    between: reward("add_political_power = 5"),
    third: `available = { OR = { NOT = { has_country_flag = tired } has_completed_focus = tireless } } ${reward("add_stability = 0.1")}`,
    tireless: `prerequisite = { focus = first } ${reward("add_stability = 0.1")}`,
    turn: reward("set_politics = { ruling_party = communism }"),
    old_ways: `available = { OR = { has_government = neutrality has_government = democratic } } ${reward("add_stability = 0.1")}`,
  });
  const alone = after("first", "second");
  assert.deepEqual(alone.waits.map(({ focus, days }) => [focus, days]), [["second", 100]]);
  assert.equal(alone.days, 240);
  const filled = after("first", "second", "between");
  assert.deepEqual(filled.focuses.map(({ id }) => id), ["first", "between", "second"]);
  assert.equal(filled.days, 240, "30 days are left to wait");
  const never = after("first", "third", "tireless");
  assert.deepEqual([never.focuses.map(({ id }) => id), never.waits], [["first", "tireless", "third"], []], "tireless makes the rest needless");
  assert.deepEqual(after("turn", "old_ways").focuses.map(({ id }) => id), ["old_ways", "turn"]);
});

test("what one branch makes unknown is still known in the other", async () => {
  const { after } = await nation({
    first: reward("add_political_power = 5"),
    either: reward(`if = { limit = { has_completed_focus = first } set_temp_variable = { amount = 4 } custom_effect_tooltip = gains_amount
      while_loop_effect = { limit = { check_variable = { nobody_knows > amount } } add_to_temp_variable = { amount = 1 } } }
      else = { set_temp_variable = { amount = 5 } custom_effect_tooltip = gains_amount }`),
  }, { "localisation/english/amounts_l_english.yml": `\ufeffl_english:\n gains_amount:0 "Gains [?amount|0] coins"` });
  const text = (result) => JSON.stringify(result.said);
  assert.match(text(after("either")), /Gains 5 coins/);
  assert.match(text(after("first", "either")), /Gains 4 coins/);
});

test("where another nation stands is only known until the tree goes after it", async () => {
  const ask = reward("if = { limit = { BBB = { is_subject = no } } add_political_power = 20 } if = { limit = { DDD = { is_subject = no } } add_political_power = 7 }");
  const { after } = await nation({ take: reward("puppet = BBB"), ask: `prerequisite = { focus = take } ${ask}` });
  const result = after("take", "ask");
  assert.equal(result.total("once:add_political_power"), 7, "nobody in this tree touches Delta");
  assert.deepEqual(result.said.map(({ focus, maybe }) => [focus, maybe]), [["ask", true]], "the rest is said in words");
});

test("a number of the nation's own file stays when what changes it isn't known", async () => {
  const { after } = await nation({ rich: reward("if = { limit = { check_variable = { wealth < 15 } } add_political_power = 20 }") }, {
    "common/on_actions/00.txt": "on_actions = { on_startup = { effect = { AAA = { set_variable = { wealth = 79.4 } } every_country = { multiply_variable = { wealth = nobody_set_this } } } } }",
  });
  assert.equal(after("rich").total("once:add_political_power"), 0);
});

// ─── What a fourth look at them brought to light ────────────────────────────

test("a spirit that has to be gone is waited for, or taken away first", async () => {
  const { after } = await nation({
    bonds: reward("add_timed_idea = { idea = works days = 120 }"),
    modern: `prerequisite = { focus = bonds } available = { AAA = { NOT = { has_idea = works } } } ${reward("add_political_power = 5")}`,
    unready: `available = { NOT = { has_idea = proud_nation } } ${reward("add_political_power = 5")}`,
    reform: reward("remove_ideas = proud_nation"),
    good: reward("add_ideas = better_works"),
    without: `available = { NOT = { has_idea = better_works } } ${reward("add_political_power = 5")}`,
  });
  const waited = after("bonds", "modern");
  assert.deepEqual(waited.focuses.map(({ id, from }) => [id, from]), [["bonds", 0], ["modern", 190]]);
  assert.deepEqual(waited.waits.map(({ focus, days }) => [focus, days]), [["modern", 120]]);
  assert.deepEqual(waited.said, []);
  const order = (...ids) => after(...ids).focuses.map(({ id }) => id);
  assert.deepEqual(order("unready", "reform"), ["reform", "unready"], "the one that takes it away comes first");
  assert.deepEqual(order("good", "without"), ["without", "good"], "after the good one it could not be done any more");
});

test("no more levels than a state has room for", async () => {
  const road = (state, level) => `${state} = { add_building_construction = { type = infrastructure level = ${level} instant_build = yes } }`;
  const { after } = await nation({
    roads: reward(`${road(1, 2)} ${road(1, 2)}`),
    more: reward(road(1, 2)),
    either: reward(`if = { limit = { check_variable = { nobody_knows > 1 } } ${road(1, 1)} } else = { ${road(4, 1)} }`),
  }, {
    "common/buildings/limits.txt": "buildings = { infrastructure = { level_cap = { state_max = 5 } } industrial_complex = { level_cap = { state_max = 20 shares_slots = yes } } }",
    "history/states/1-One.txt": "state = { id = 1 name = STATE_1 provinces = { 1 2 } history = { owner = AAA buildings = { infrastructure = 2 } } }",
  });
  const { said, total } = after("roads", "more");
  assert.equal(total("once:building infrastructure"), 3, "2 of 5 levels were there");
  assert.deepEqual(said.map(({ focus, lines }) => [focus, lines[0].text.replace(/^£\S+ (\S*\} )?/, "")]), [
    ["roads", "Infrastructure: 3 of 4 levels, because there is no room for more in these states."],
    ["more", "Infrastructure: 0 of 2 levels, because there is no room for more in these states."],
  ]);
  assert.equal(after("either").total("once:building infrastructure"), 1, "one level, whichever state it is");
});

test("a new minister takes the place of the one before, who leaves something behind", async () => {
  const { after } = await nation({ fresh: reward("add_ideas = new_minister"), wise: reward("add_ideas = first_adviser"), wiser: reward("add_ideas = second_adviser") }, {
    "common/idea_tags/posts.txt": "idea_categories = { cabinet = { slot = interior slot = foreign } advisers = { slot = adviser slot = adviser } }",
    "common/ideas/posts.txt": `ideas = {
      interior = {
        old_minister = { modifier = { stability_factor = -0.06 } on_remove = { add_political_power = 25 } }
        new_minister = { modifier = { stability_factor = 0.02 } }
      }
      adviser = { first_adviser = { modifier = { war_support_factor = 0.1 } } second_adviser = { modifier = { war_support_factor = 0.2 } } }
    }`,
    "common/on_actions/00.txt": "on_actions = { on_startup = { effect = { AAA = { add_ideas = old_minister } } } }",
  });
  const result = after("fresh");
  assert.equal(result.total("modifier:stability_factor"), 0.08);
  assert.equal(result.total("once:add_political_power"), 25);
  assert.equal(after("wise", "wiser").total("modifier:war_support_factor"), 0.3, "there is room for two of these");
});

test("words of the game may begin with a capital", async () => {
  const { focuses, after } = await nation({
    one: reward("add_political_power = 1"),
    two: `Prerequisite = { Focus = one } Available = { NOT = { has_idea = proud_nation } } ${reward("If = { Limit = { always = no } add_political_power = 90 } Else = { add_political_power = 5 }")}`,
  });
  assert.deepEqual(focuses[1].needs, [["one"]]);
  assert.equal(after("two").total("once:add_political_power"), 5);
});

test("a focus that another one completes comes after it", async () => {
  const { after } = await nation({
    fall: `available = { always = no } ${reward("add_political_power = 5")}`,
    ultimatum: reward("complete_national_focus = fall"),
  });
  const result = after("fall", "ultimatum");
  assert.deepEqual([result.days, result.total("once:add_political_power")], [70, 5]);
  assert.equal(result.focuses[0].id, "ultimatum");
});

// ─── And a fifth ────────────────────────────────────────────────────────────

test("a spirit that is made to last longer or shorter, and one that comes back", async () => {
  const { after } = await nation({
    rally: reward("add_timed_idea = { idea = works days = 400 }"),
    shorter: `prerequisite = { focus = rally } ${reward("modify_timed_idea = { idea = works days = -300 }")}`,
    calm: `prerequisite = { focus = rally } available = { NOT = { has_idea = works } } ${reward("add_political_power = 5")}`,
    again: `prerequisite = { focus = calm } ${reward("add_timed_idea = { idea = works days = 100 }")}`,
    once_more: `prerequisite = { focus = again } ${reward("add_timed_idea = { idea = works days = 100 }")}`,
  });
  assert.equal(after("rally").gained[0].days, 400);
  const result = after("rally", "shorter", "calm");
  assert.equal(result.gained[0].days, 100);
  assert.deepEqual(result.waits.map(({ focus, days }) => [focus, days]), [["calm", 30]]);
  assert.equal(after("rally", "shorter", "calm", "again", "once_more").gained[0].days, 270, "100 days, a rest, and 70 of the next 100 before the last 100");
});

test("politics that keep the party in power, or name nobody we know", async () => {
  const { after } = await nation({
    vote: reward("set_politics = { ruling_party = ROOT elections_allowed = yes }"),
    maybe: reward("set_politics = { ruling_party = var:somebody }"),
    then: `prerequisite = { focus = vote } ${reward("if = { limit = { has_government = neutrality } add_political_power = 5 }")}`,
  });
  assert.equal(after("vote", "then").total("once:add_political_power"), 5);
  assert.deepEqual([after("vote").lost, after("maybe").lost], [[], []]);
});

test("what starts a clock for another focus goes first", async () => {
  const { after } = await nation({
    x: reward("add_political_power = 1"),
    y: reward("add_political_power = 1"),
    z: reward("add_political_power = 1"),
    start: reward("add_timed_idea = { idea = works days = 200 }"),
    end: `prerequisite = { focus = start } available = { NOT = { has_idea = works } } ${reward("add_political_power = 1")}`,
  });
  const { focuses, days, waits } = after("x", "y", "z", "start", "end");
  assert.deepEqual([focuses[0].id, focuses.at(-1).id, days, waits], ["start", "end", 350, []]);
});

test("focuses that can't be done after each other don't hold everything up", async () => {
  const tired = `available = { NOT = { has_idea = works } } ${reward("add_timed_idea = { idea = works days = 30 }")}`;
  const { after } = await nation({ one: tired, two: tired, late: `available = { date > 1938.1.1 } ${reward("add_political_power = 1")}` });
  assert.deepEqual(after("one", "two", "late").focuses.map(({ id }) => id), ["one", "two", "late"]);
});

test("a spirit another focus asks for isn't taken away before", async () => {
  const { after } = await nation({
    swap: reward("swap_ideas = { remove_idea = proud_nation add_idea = works }"),
    use: `available = { has_idea = proud_nation } ${reward("add_political_power = 5")}`,
  });
  const { focuses, said } = after("swap", "use");
  assert.deepEqual([focuses.map(({ id }) => id), said], [["use", "swap"], []]);
});

test("focuses of one government are done together", async () => {
  const { after } = await nation({
    red: `available = { has_government = communism } ${reward("add_political_power = 1")}`,
    old: `available = { has_government = neutrality } ${reward("add_political_power = 1")}`,
    turn: reward("set_politics = { ruling_party = communism }"),
  });
  assert.deepEqual(after("red", "old", "turn").focuses.map(({ id }) => id), ["old", "turn", "red"]);
});

test("a law that has to be gone: nobody knows which one it is by then", async () => {
  const { after } = await nation({
    war: reward("add_ideas = war_economy"),
    peace: `prerequisite = { focus = war } available = { NOT = { has_idea = war_economy } } ${reward("add_political_power = 5")}`,
  });
  const result = after("war", "peace");
  assert.deepEqual([result.total("modifier:consumer_goods_factor"), result.lost], [0, []]);
});

test("what completes a focus doesn't bring about what that one asks for", async () => {
  const { after } = await nation({
    asked: `available = { NOT = { has_idea = proud_nation } } ${reward("add_political_power = 5")}`,
    does: reward("complete_national_focus = asked remove_ideas = proud_nation"),
  });
  const result = after("does");
  assert.deepEqual([result.total("once:add_political_power"), result.total("modifier:stability_factor"), result.lost], [5, -0.1, ["proud_nation"]]);
});

test("one of two ways to a focus doesn't make it hang on that one", async () => {
  const { after } = await nation({
    a: reward("add_political_power = 1"),
    b: reward("add_political_power = 1"),
    then: `prerequisite = { focus = a focus = b } ${reward("add_political_power = 1")}`,
    before: `available = { NOT = { has_completed_focus = then } } ${reward("add_political_power = 1")}`,
    late: `prerequisite = { focus = a } ${reward("add_political_power = 1")}`,
  });
  const order = after("a", "b", "then", "before").focuses.map(({ id }) => id);
  assert.ok(order.indexOf("before") < order.indexOf("then"), order.join());
});

test("the nation's own tag in a condition is the nation itself", async () => {
  const { after } = await nation({
    first: reward("add_political_power = 1"),
    then: `prerequisite = { focus = first } ${reward("if = { limit = { AAA = { has_completed_focus = first } } add_political_power = 10 } else = { add_political_power = 100 }")}`,
  });
  assert.equal(after("first", "then").total("once:add_political_power"), 11);
});

test("a spirit goes when it isn't available any more, unless it says otherwise", async () => {
  const own = (extra) => `modifier = { industrial_capacity_factory = 0.1 } ${extra}`;
  const { after } = await nation({
    dated: reward("add_ideas = until_then"), peace: reward("add_ideas = in_peace"), stays: reward("add_ideas = anyway"), since: reward("add_ideas = from_then_on"),
    proud: reward("add_ideas = with_pride"), fall: `prerequisite = { focus = proud } ${reward("remove_ideas = proud_nation")}`,
  }, { "common/ideas/ends.txt": `ideas = { country = {
    until_then = { ${own("available = { date < 1942.2.28 }")} } in_peace = { ${own("available = { has_war = no }")} }
    anyway = { ${own("available = { has_war = no } cancel_if_invalid = no")} } from_then_on = { ${own("available = { date > 1936.1.2 }")} }
    with_pride = { ${own("available = { has_idea = proud_nation }")} }
  } }` });
  const output = (...ids) => { const result = after(...ids); return [result.total("modifier:industrial_capacity_factory"), result.passing("modifier:industrial_capacity_factory")]; };
  assert.deepEqual(output("dated"), [0, 0.1]);
  assert.deepEqual(output("peace"), [0, 0.1]);
  assert.deepEqual(output("stays"), [0.1, 0]);
  assert.deepEqual(output("since"), [0.1, 0]);
  assert.deepEqual(output("proud"), [0.1, 0]);
  assert.deepEqual(output("proud", "fall"), [0, 0]);
});

test("focuses a condition asks for in a branch, a rule of its own or under the nation's tag", async () => {
  const { gains } = await nation({
    a: "", b: "", c: "", d: "",
    branch: "available = { if = { limit = { original_tag = AAA } has_completed_focus = a } else = { has_completed_focus = b } }",
    rule: "available = { did_c = yes }",
    tag: "available = { AAA = { has_completed_focus = d } }",
    not: "available = { NOT = { has_completed_focus = a } }",
  }, { "common/scripted_triggers/own.txt": "did_c = { has_completed_focus = c }" });
  assert.deepEqual(gains.order.needs, { branch: [["a"]], rule: [["c"]], tag: [["d"]] });
});

test("no party goes below nothing or above everybody", async () => {
  const shift = (party, by) => reward(`add_popularity = { ideology = ${party} popularity = ${by} }`);
  const { after } = await nation({ less: shift("fascism", -0.25), more: shift("neutrality", 0.7), back: shift("fascism", 0.05) });
  assert.equal(after("less").total("once:popularity fascism"), -0.1, "it had 10%");
  assert.equal(after("more").total("once:popularity neutrality"), 0.4, "it had 60%");
  assert.equal(after("less", "back").total("once:popularity fascism"), -0.05);
});

test("a joint focus of another nation: only what names us, however deep, and what it asks of us", async () => {
  const { after, gains } = await nation({
    joint: `available = { original_tag = BBB has_idea = works NOT = { has_idea = proud_nation } }
      completion_reward_joint_originator = { if = { limit = { original_tag = BBB } add_political_power = 90 hidden_effect = { AAA = { add_political_power = 8 } } } if = { limit = { original_tag = AAA } AAA = { add_political_power = 50 } } }
      completion_reward_joint_member = { }`,
  });
  assert.equal(after("joint").total("once:add_political_power"), 8);
  assert.deepEqual(after("joint").said, []);
  assert.deepEqual(gains.focuses.joint.map((step) => step.do), ["add"]);
});

test("what is only quoted of a state says which one", async () => {
  const { after } = await nation({ grow: reward("1 = { add_core_of = AAA } 4 = { add_core_of = AAA }") });
  const lines = after("grow").said.flatMap(({ lines: own }) => own.map(({ depth, text }) => `${depth} ${text.replace(/§./g, "")}`));
  assert.equal(lines.filter((text) => text.startsWith("0") && text.endsWith(":")).length, 2, lines.join("\n"));
});

test("a joint focus of another nation: an `if` about our own state, and only one way of several", async () => {
  const { after } = await nation({
    joint: `available = { original_tag = BBB }
      completion_reward_joint_originator = {
        if = { limit = { original_tag = BBB }
          if = { limit = { 1 = { is_owned_by = AAA } } AAA = { add_political_power = 14 } }
          if = { limit = { 1 = { is_owned_by = BBB } } AAA = { add_political_power = 500 } }
          if = { limit = { has_war = no } AAA = { add_political_power = 3000 } }
        }
        else_if = { limit = { original_tag = CCC } AAA = { add_political_power = 70 } }
      }
      completion_reward_joint_member = { }`,
  });
  assert.equal(after("joint").total("once:add_political_power"), 14);
});

test("a war goal heading that names nobody says so, and takes nothing that isn't its own", async () => {
  const { after } = await nation({
    bare: reward("custom_effect_tooltip = goal_tt"),
    whole: reward("custom_effect_tooltip = goal_reds_tt"),
    listed: reward("custom_effect_tooltip = goal_tt custom_effect_tooltip = beta_tt"),
    mission: reward("custom_effect_tooltip = goal_tt activate_mission = hold_out"),
  }, {
    "localisation/english/goals_l_english.yml": 'l_english:\n goal_tt: "Gains §YAnnex§! war goal against:§!"\n goal_reds_tt: "Gains war goal against every Communist nation:"\n beta_tt: "Beta"\n hold_out: "Hold out"\n EFFECT_ACTIVATES_MISSION: "Activates Mission: $NAME$"\n',
    "common/decisions/hold.txt": "missions = { hold_out = { days_mission_timeout = 10 activation = { always = no } } }",
  });
  const lines = (id) => after(id).said.flatMap(({ lines: own }) => own.map(({ depth, text }) => `${depth} ${text.replace(/§./g, "")}`));
  assert.deepEqual(lines("bare"), ["0 Gains Annex war goal against every nation that fits this focus."]);
  assert.deepEqual(lines("whole"), ["0 Gains war goal against every Communist nation."]);
  assert.deepEqual(lines("listed"), ["0 Gains Annex war goal against:", "0 Beta"]);
  assert.equal(lines("mission")[0], "0 Gains Annex war goal against every nation that fits this focus.");
  assert.match(lines("mission")[1], /^0 .*Hold out/);
});

// ─── And a sixth ────────────────────────────────────────────────────────────

test("two that rule each other out for a while: one goes first, and the rest falls in between", async () => {
  const tired = (idea, other) => `available = { NOT = { has_idea = ${other} } } ${reward(`add_timed_idea = { idea = ${idea} days = 200 }`)}`;
  const { after } = await nation({
    x: reward("add_political_power = 1"), y: reward("add_political_power = 1"), z: reward("add_political_power = 1"),
    one: tired("works", "proud"), two: tired("proud", "works"),
  }, { "common/ideas/two.txt": "ideas = { country = { proud = { modifier = { stability_factor = 0.1 } } } }" });
  const { focuses, days } = after("x", "y", "z", "one", "two");
  assert.deepEqual([focuses[0].id, focuses.at(-1).id, days], ["one", "two", 350], "five times 70 days");
});

test("focuses of a government nobody brings fill the wait for a date", async () => {
  const { after } = await nation({
    red: `available = { has_government = communism } ${reward("add_political_power = 1")}`,
    late: `available = { date > 1936.12.31 } ${reward("add_political_power = 1")}`,
    turn: `prerequisite = { focus = late } ${reward("set_politics = { ruling_party = democratic }")}`,
  });
  assert.deepEqual(after("red", "late").focuses.map(({ id }) => id), ["red", "late"]);
});

test("under the wrong government, a spirit that has to be gone is still taken away first", async () => {
  const under = "has_government = communism";
  const { after } = await nation({
    army: `available = { ${under} NOT = { has_idea = proud_nation } } ${reward("add_political_power = 1")}`,
    end: `available = { ${under} } ${reward("remove_ideas = proud_nation")}`,
    other: reward("set_politics = { ruling_party = democratic }"),
  });
  const result = after("army", "end");
  assert.deepEqual(result.focuses.map(({ id }) => id), ["end", "army"]);
  assert.ok(result.lost.includes("proud_nation"));
});

test("one that only brings a spirit comes after the one that needs it gone", async () => {
  const { after } = await nation({
    push: reward("add_ideas = works"),
    deal: `available = { NOT = { has_idea = works } } ${reward("add_ideas = works add_political_power = 100")}`,
  });
  assert.deepEqual(after("push", "deal").focuses.map(({ id }) => id), ["deal", "push"]);
});

test("what one party wins the others lose, each by its size", async () => {
  const shift = (party, by) => reward(`add_popularity = { ideology = ${party} popularity = ${by} }`);
  const { after } = await nation({ red: shift("communism", 0.2), old: shift("neutrality", -0.1), brown: shift("fascism", 0.01) });
  const shares = (result) => ["communism", "neutrality", "fascism", "democratic"].map((party) => +result.total(`once:popularity ${party}`).toFixed(4));
  const [red, old, brown] = shares(after("red"));
  assert.equal(red, 0.2);
  assert.ok(old < 0 && brown < 0 && Math.abs(old / brown - 6) < 0.01, `${old} ${brown}: 60% and 10% before`);
  assert.ok(shares(after("old"))[0] >= 0 && shares(after("old"))[1] === -0.1);
});

test("a share set for one party alone moves the others too, one for all of them stays as given", async () => {
  const { after } = await nation({
    one: reward("set_political_party = { ideology = communism popularity = 60 }"),
    all: reward("set_popularities = { communism = 60 neutrality = 10 fascism = 10 democratic = 20 }"),
  });
  const sum = (id) => ["communism", "neutrality", "fascism", "democratic"].reduce((all, party) => all + after(id).total(`once:popularity ${party}`), 0);
  assert.ok(Math.abs(sum("one")) < 1e-9 && Math.abs(sum("all")) < 1e-9, `${sum("one")} ${sum("all")}`);
});

test("a spirit whose end nobody can tell at first ends once it is certain", async () => {
  const { after } = await nation({
    give: reward("add_ideas = court"),
    turn: `prerequisite = { focus = give } ${reward("set_politics = { ruling_party = communism }")}`,
  }, { "common/ideas/court.txt": "ideas = { country = { court = { available = { has_government = neutrality num_of_nukes > 3 } modifier = { stability_factor = 0.2 } } } }" });
  assert.deepEqual(after("give").gained.map(({ thing }) => thing), ["court"]);
  assert.deepEqual(after("give", "turn").gained.map(({ thing }) => thing).filter((thing) => thing === "court"), []);
});

test("flags a mod keeps for the kind of government mean those governments", async () => {
  const { after, gains } = await nation({
    turn: reward("set_politics = { ruling_party = communism }"),
    then: `prerequisite = { focus = turn } available = { is_red = yes } ${reward("if = { limit = { has_country_flag = KIND_red } add_political_power = 10 } else = { add_political_power = 100 }")}`,
    alone: reward("if = { limit = { has_country_flag = KIND_red } add_political_power = 10 } else = { add_political_power = 100 }"),
    doubt: reward("if = { limit = { has_country_flag = KIND_perhaps } add_political_power = 1000 }"),
  }, {
    "common/on_actions/kinds.txt": "on_actions = { on_ruling_party_change_immediate = { effect = { set_kinds = yes } } }",
    "common/scripted_effects/kinds.txt": `set_kinds = { clr_country_flag = KIND_red clr_country_flag = KIND_perhaps
      if = { limit = { has_government = communism } set_country_flag = KIND_red } else = { if = { limit = { has_war = yes } set_country_flag = KIND_perhaps } } }`,
    "common/scripted_triggers/kinds.txt": "is_red = { custom_override_tooltip = { tooltip = red_tt has_country_flag = KIND_red } }",
  });
  assert.equal(after("turn", "then").total("once:add_political_power"), 10);
  assert.equal(after("alone").total("once:add_political_power"), 100);
  assert.deepEqual(gains.dates.then.rule, ["communism"]);
  assert.equal(after("doubt").total("once:add_political_power"), 0);
});

test("rewards for a list of the nation's own states count once for each", async () => {
  const slots = "add_extra_state_shared_building_slots = 2";
  const { after } = await nation({
    both: reward(`every_state = { limit = { is_owned_by = ROOT OR = { state = 1 state = 4 state = 1 } } ${slots} }`),
    ours: reward(`every_state = { limit = { OR = { state = 1 state = 2 } } ${slots} }`),
    twice: reward(`every_owned_state = { random_select_amount = 3 limit = { OR = { state = 1 state = 1 } } ${slots} }`),
    theirs: reward(`every_state = { limit = { state = 2 } ${slots} }`),
    any: reward(`every_owned_state = { limit = { is_coastal = yes } ${slots} }`),
  });
  const count = (id) => after(id).total("once:building_slots");
  const own = [1, 4].length;
  assert.deepEqual(["ours", "twice", "theirs", "any"].map(count), [2, 2, 0, 0]);
  assert.equal(count("both"), 2 * own);
});

test("a number one focus leaves unknown is still known without it", async () => {
  const { after } = await nation({
    show: reward("add_ideas = lab add_dynamic_modifier = { modifier = weapons }"),
    roll: reward("set_variable_to_random = bomb_speed"),
  }, { "common/dynamic_modifiers/w.txt": "weapons = { enable = { always = yes } stability_factor = bomb_speed }" });
  const grows = (result) => result.said.flatMap(({ lines }) => lines).filter(({ text }) => /grows and shrinks/.test(text)).length;
  assert.equal(grows(after("show")), 0);
  assert.equal(grows(after("show", "roll")), 1);
});

test("a reward the focus has already ruled out by its own flag isn't quoted", async () => {
  const { after } = await nation({ effort: reward("add_political_power = 5 set_country_flag = built if = { limit = { NOT = { has_country_flag = built } any_owned_state = { is_coastal = yes } } add_political_power = 7 }") });
  const result = after("effort");
  assert.deepEqual([result.total("once:add_political_power"), result.said], [5, []]);
});

// ─── The built-in maps ──────────────────────────────────────────────────────

for (const file of fs.readdirSync(new URL("../src/data/focusTrees/", import.meta.url))) {
  const map = file.replace(".json", "");
  test(`${map}: every path of every nation adds up`, () => {
    const late = new Set();
    const read = (path) => JSON.parse(fs.readFileSync(new URL(path, import.meta.url), "utf8"));
    for (const [tag, name] of Object.entries(read(`../src/data/focusTrees/${file}`))) {
      const tree = read(`../public/maps/focus/${map}/${name}.json`);
      const gains = read(`../public/maps/focus/${map}/${tree.gains}.json`);
      const picker = new Picker(tree.focuses, [...gains.order.rivals, ...gains.order.sides]);
      const groups = choicesOf(tree.parts);
      for (const value of firstChoices(tree.parts, null)) assert.ok(!value || groups.some(({ choices }) => choices.some((choice) => choice.value === value)), tag);
      for (const { choices } of groups) for (const { value, name: path } of choices) {
        const { focuses } = pickedBy(value, new Set(), [], tree, picker);
        const picked = new Set(focuses);
        const what = `${tag} ${path}`;
        assert.ok(picked.size > 0, what);
        for (const id of picked) {
          for (const rival of picker.rivalsOf(id)) assert.ok(!picked.has(rival), `${what}: ${id} and ${rival} rule each other out`);
          for (const oneOf of picker.get(id).needs) assert.ok(!oneOf.some((need) => picker.get(need)) || oneOf.some((need) => picked.has(need)), `${what}: ${id} needs ${oneOf}`);
        }
        const whole = picker.everythingWith(picked).focuses;
        assert.ok(focuses.every((id) => whole.includes(id)), `${what}: the whole tree has the path in it`);
        const outcome = addUp(tree.focuses, gains, focuses);
        let day = 0;
        for (const { id, from, days } of outcome.focuses) {
          assert.ok(from >= day, `${what}: ${id} before the last one is done`);
          day = from + days;
        }
        assert.equal(outcome.days, day, what);
        for (const { focus } of outcome.late) late.add(focus);
        for (const [at, { total, passing, from }] of outcome.stats) {
          assert.ok(Number.isFinite(total) && Number.isFinite(passing), `${what}: ${gains.stats[at].id}`);
          assert.ok(Math.abs(from.filter(({ days, until }) => !days && !until).reduce((sum, { amount }) => sum + amount, 0) - total) < 1e-6, `${what}: ${gains.stats[at].id} is the sum of what it comes from`);
          assert.doesNotMatch(amountText(total, gains.stats[at]), /undefined|NaN/);
        }
        for (const { text } of dangersOf(outcome)) assert.doesNotMatch(text, /undefined|§|\bFROM\b/, what);
      }
    }
    // Open until 2005, and at the end of a path that takes longer. The window says so.
    assert.deepEqual([...late], map === "modern_md" ? ["AZE_The_dust_settles"] : []);
  });
}
