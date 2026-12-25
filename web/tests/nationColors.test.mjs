// Run from web\:  node --test tests/nationColors.test.mjs
// Colours and icons for nations and groups, and the host's note (2026-12-26).
import assert from "node:assert/strict";
import { test } from "node:test";
import { colorDistance, fromHex } from "../src/lib/mapReader/colors.ts";
import { NORMAL_WATER, colorName, groupLooks, hexToHsv, hsvToHex, landFill, lookAlikes, looksReserved, onMap, paintNations, readColors, readHex, readLook } from "../src/lib/nationColors.ts";
import { noteTimes, plainNote } from "../src/lib/plainNote.ts";
import { presetDiff } from "../src/lib/presetTypes.ts";

const apart = (a, b) => colorDistance(fromHex(a), fromHex(b));

test("every colour of the square survives being stored", () => {
  for (let step = 0; step < 4096; step++) {
    const hex = `#${((step * 4099) % 0x1000000).toString(16).padStart(6, "0")}`.toUpperCase();
    assert.equal(hsvToHex(hexToHsv(hex)), hex);
  }
  assert.deepEqual(hexToHsv("#0000FF"), { h: 240, s: 1, v: 1 });
  assert.deepEqual(hexToHsv("#808080").s, 0);
});

test("a typed code is read the way people write them", () => {
  assert.deepEqual(["#30437e", " 30437E ", "#abc", "abc"].map(readHex), ["#30437E", "#30437E", "#AABBCC", "#AABBCC"]);
  for (const nothing of ["", "#12", "#1234", "#30437E;", "red", "#30437G", null, undefined, 303030, ["#30437E"]]) assert.equal(readHex(nothing), null);
});

test("colours get the names people use", () => {
  const names = { "#000000": "black", "#FFFFFF": "white", "#808080": "grey", "#30437E": "dark blue", "#B04A3A": "red", "#6B4A32": "brown", "#FF8800": "orange", "#FFE14D": "yellow", "#75793A": "olive", "#33663F": "dark green", "#2B8580": "dark turquoise", "#AD91CB": "light purple", "#7FB2D9": "light blue", "#FFC0D8": "light pink", "#7A2440": "dark pink" };
  for (const [hex, name] of Object.entries(names)) assert.equal(colorName(hex), name, hex);
  for (let step = 0; step < 4096; step++) assert.match(colorName(`#${((step * 4099) % 0x1000000).toString(16).padStart(6, "0")}`), /^[a-z]+( [a-z]+)?$/);
});

test("only real colours and known icons are kept, and nothing is stored when nothing was picked", () => {
  assert.deepEqual(readLook({ color: "#30437e", icon: "crown" }), { color: "#30437E", icon: "crown" });
  assert.deepEqual(Object.keys(readLook({ color: "url(//x)", icon: "skull" })), []);
  assert.deepEqual(Object.keys(readLook({ color: "constructor", icon: null })), []);
  assert.equal(JSON.stringify(readColors({ Italy: "#8FAE83", Germany: "#30437e", France: "pink", Atlantis: "#30437E" }, new Set(["Germany", "Italy", "France"]))), '{"Germany":"#30437E","Italy":"#8FAE83"}', "always in the same order");
  for (const nothing of [null, undefined, [], "#30437E", 3]) assert.deepEqual(readColors(nothing), {});
});

test("a nation's own colour beats its group's, and neighbours in a group get other shades", () => {
  const groups = [
    { color: "#30437E", tiers: [{ nations: ["Germany", "Italy"] }, { nations: ["Hungary"] }] },
    { color: "#B04A3A", enabled: false, tiers: [{ nations: ["Spain"] }] },
    { icon: "star", tiers: [{ nations: ["France"] }] },
  ];
  const paint = paintNations(groups, { Hungary: "#D3BC8C", Sweden: "#2B8580" });
  assert.deepEqual([...paint.keys()].sort(), ["Germany", "Hungary", "Italy", "Sweden"], "off and uncoloured groups stay as the map has them");
  assert.equal(paint.get("Germany"), "#30437E", "exactly as picked");
  assert.equal(paint.get("Hungary"), "#D3BC8C");
  assert.equal(paintNations(null, { Sweden: "#2B8580" }).get("Sweden"), "#2B8580", "also when the preset plays the whole map");
  assert.equal(paintNations(null, null).size, 0);
  const nations = ["a", "b", "c", "d", "e"];
  for (const color of ["#FFFFFF", "#000000", "#FFFF00", "#0000FF", "#FF0000", "#00FF00", "#808080", "#30437E", "#F4E9D8", "#101018"]) {
    const shades = [...paintNations([{ color, tiers: [{ nations }] }], null).values()];
    shades.forEach((shade, index) => shades.slice(index + 1).forEach((other) => assert.ok(apart(shade, other) > 20, `${color}: ${shade} and ${other}`)));
  }
});

test("the land looks the same on any water, and what was picked is drawn exactly so", () => {
  const seen = ({ fillColor, fillOpacity }, water) => fromHex(fillColor).map((part, at) => part * fillOpacity + fromHex(water)[at] * (1 - fillOpacity));
  const before = seen(landFill("#C82828", false, false), NORMAL_WATER);
  assert.equal(landFill("#C82828", false, false).fillOpacity, 0.8, "nothing changes on maps without colours");
  seen(landFill("#C82828", false, true), "#FFFFFF").forEach((part, at) => assert.ok(Math.abs(part - before[at]) <= 1));
  for (const water of [true, false]) assert.deepEqual(landFill("#C82828", true, water), { fillColor: "#C82828", fillOpacity: 1 });
  // Austria, Argentina and Bolivia the way they look once they are reserved.
  for (const grey of ["#484F5B", "#3C4560", "#574A48", "#2F3640"]) assert.ok(looksReserved(grey), grey);
  for (const fine of ["#C82828", "#30437E", "#33663F", "#6B4A32", "#808080", "#000000", "#4C7BA8", "#7A2440"]) assert.ok(!looksReserved(fine), fine);
  assert.equal(onMap("#0F1D21"), NORMAL_WATER);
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
  const preset = (group, more) => ({
    layout: [{ id: "1", name: "Axis", enabled: true, builtin: false, tiers: [{ label: null, nations: ["Germany"] }], ...group }],
    nation_locks: [], major_lock_level: "Trusted", minor_lock_level: "All Users", rules: null, mods: null, ...more,
  });
  assert.deepEqual(presetDiff(preset({}), preset({})), []);
  assert.deepEqual(
    presetDiff(preset({ color: "#30437E" }, { colors: { Italy: "#D3BC8C", Spain: "#2B8580" } }), preset({ color: "#6B4A32", icon: "swords" }, { colors: { Italy: "#30437E", Poland: "#30437E" }, water: "#1B3A5C" })),
    [
      { kind: "change", label: "Axis's colour", detail: "", from: "Dark blue (#30437E)", to: "Brown (#6B4A32)" },
      { kind: "change", label: "Axis's icon", detail: "", from: "None", to: "Swords" },
      { kind: "add", label: "Coloured dark blue (#30437E)", detail: "Italy, Poland" },
      { kind: "remove", label: "Back to the normal colour", detail: "Spain" },
      { kind: "change", label: "Water", detail: "", from: "Normal", to: "Dark blue (#1B3A5C)" },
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
