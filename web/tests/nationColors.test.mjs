// Run from web\:  node --test tests/nationColors.test.mjs
// Colours and icons for nations and groups, and the host's note (2026-12-26).
import assert from "node:assert/strict";
import { test } from "node:test";
import { colorDistance, fromHex } from "../src/lib/mapReader/colors.ts";
import { NATION_COLORS, TOO_ALIKE, groupLooks, hexOf, lookAlikes, onMap, paintNations, readColors, readLook } from "../src/lib/nationColors.ts";
import { noteTimes, plainNote } from "../src/lib/plainNote.ts";
import { presetDiff } from "../src/lib/presetTypes.ts";

const apart = (a, b) => colorDistance(fromHex(a), fromHex(b));

test("the ready colours can be told apart, and from the map's own signs", () => {
  const shown = NATION_COLORS.map(({ hex }) => onMap(hex));
  shown.forEach((color, index) => {
    for (const other of shown.slice(index + 1)) assert.ok(apart(color, other) > TOO_ALIKE, `${color} and ${other}`);
    // Picked, yours, can't be had, co-op, taken, empty land.
    for (const sign of ["#ffe14d", "#19f57a", "#ff2442", "#3cc4ff", "#232a35", "#4b5563"]) assert.ok(apart(color, sign) > TOO_ALIKE, `${color} and the sign ${sign}`);
  });
});

test("only known colours and icons are kept, and nothing is stored when nothing was picked", () => {
  assert.deepEqual(readLook({ color: "navy", icon: "crown" }), { color: "navy", icon: "crown" });
  assert.deepEqual(Object.keys(readLook({ color: "#ff0000", icon: "skull" })), []);
  assert.deepEqual(Object.keys(readLook({ color: "constructor", icon: null })), []);
  assert.equal(JSON.stringify(readColors({ Italy: "sage", Germany: "navy", France: "pink", Atlantis: "navy" }, new Set(["Germany", "Italy", "France"]))), '{"Germany":"navy","Italy":"sage"}', "always in the same order");
  for (const nothing of [null, undefined, [], "navy", 3]) assert.deepEqual(readColors(nothing), {});
});

test("a nation's own colour beats its group's, and neighbours in a group get other shades", () => {
  const groups = [
    { color: "navy", tiers: [{ nations: ["Germany", "Italy"] }, { nations: ["Hungary"] }] },
    { color: "brick", enabled: false, tiers: [{ nations: ["Spain"] }] },
    { icon: "star", tiers: [{ nations: ["France"] }] },
  ];
  const paint = paintNations(groups, { Hungary: "sand", Sweden: "teal" });
  assert.deepEqual([...paint.keys()].sort(), ["Germany", "Hungary", "Italy", "Sweden"], "off and uncoloured groups stay as the map has them");
  assert.equal(paint.get("Germany"), hexOf("navy"));
  assert.notEqual(paint.get("Italy"), paint.get("Germany"));
  assert.equal(paint.get("Hungary"), hexOf("sand"));
  assert.equal(paintNations(null, { Sweden: "teal" }).get("Sweden"), hexOf("teal"), "also when the preset plays the whole map");
  assert.equal(paintNations(null, null).size, 0);
});

test("a group renamed in the preset since keeps its look in games already scheduled", () => {
  const group = (name, ...nations) => ({ name, tiers: [{ nations }] });
  const now = (name, color, ...nations) => ({ name, nations, look: { color } });
  const game = [group("Axis", "Germany", "Italy", "Hungary"), group("Allies ", "France", "Poland"), group("Rest", "Spain")];
  assert.deepEqual(
    groupLooks(game, [now("Axis powers", "brown", "Germany", "Italy", "Japan"), now("allies", "navy"), now("New", "pink", "Brazil")]),
    [{ color: "brown" }, { color: "navy" }, {}], "by its nations, by its name, and not at all");
  assert.deepEqual(groupLooks([group("Axis", "Germany", "Italy")], [now("Split off", "brown", "Germany")]), [{}], "half of it isn't it");
  assert.deepEqual(groupLooks([group("Axis", "Germany"), group("Empty")], [now("Axis", "brown"), now("Other", "pink", "Germany")]), [{ color: "brown" }, {}], "its own name first");
});

test("neighbours that look almost the same are named", () => {
  const colors = { AAA: "#B04A3A", BBB: "#B24C3C", CCC: "#30437E", DDD: "#B04A3A" };
  const neighbors = { AAA: ["BBB", "CCC"], BBB: ["AAA"] };
  assert.deepEqual(lookAlikes("AAA", neighbors, (tag) => colors[tag]), ["BBB"], "DDD is the same but far away");
  assert.deepEqual(lookAlikes("DDD", neighbors, (tag) => colors[tag]), []);
});

test("updating a copied preset says which colours change", () => {
  const preset = (group, colors) => ({
    layout: [{ id: "1", name: "Axis", enabled: true, builtin: false, tiers: [{ label: null, nations: ["Germany"] }], ...group }],
    nation_locks: [], major_lock_level: "Trusted", minor_lock_level: "All Users", rules: null, mods: null, ...(colors && { colors }),
  });
  assert.deepEqual(presetDiff(preset({}), preset({})), []);
  assert.deepEqual(presetDiff(preset({ color: "navy" }, { Italy: "sand", Spain: "teal" }), preset({ color: "brown", icon: "swords" }, { Italy: "navy", Poland: "navy" })), [
    { kind: "change", label: "Axis's colour", detail: "", from: "Navy", to: "Brown" },
    { kind: "change", label: "Axis's icon", detail: "", from: "None", to: "Swords" },
    { kind: "add", label: "Coloured navy", detail: "Italy, Poland" },
    { kind: "remove", label: "Back to the normal colour", detail: "Spain" },
  ]);
});

test("the host's note loses Discord's marks, not its words", () => {
  assert.equal(plainNote("**Mods updated:** re-download\n> *no* 2*3*4 __here__\n# Rules"), "Mods updated: re-download\nno 2*3*4 here\nRules");
  assert.equal(plainNote("<:tk:12345> [guide](https://a.b/c) <https://d.e/f> snake_case_name @\u200beveryone"), ":tk: guide (https://a.b/c) https://d.e/f snake_case_name @everyone");
  assert.equal(plainNote("a ** b ** c"), "a ** b ** c");
  assert.equal(plainNote("__**Rules**__ and _please_, ***read***"), "Rules and please, read", "marks inside marks");
  assert.equal(plainNote("**https://x.y/a__b__c** and [it](https://x.y/_d_)."), "https://x.y/a__b__c and it (https://x.y/_d_).", "links stay whole");
  assert.equal(plainNote("Win: ||civil **war**||!"), "Win: (hidden, see Discord)!", "a spoiler stays one");
  assert.equal(plainNote("Ask <@\u200b123> or <@&9> in <#456>, </rules:7>"), "Ask @player or @role in the channel linked in Discord, /rules");
  assert.match(noteTimes(plainNote("Mods close <t:1767225600:R>.")), /^Mods close \w+ \d+ \w+, \d\d:\d\d\.$/, "times are written out");
  assert.ok(plainNote("https://".repeat(20_000) + "_*".repeat(20_000)).length > 0);
  for (const nothing of [null, undefined, "", "  \n "]) assert.equal(plainNote(nothing), "");
});
