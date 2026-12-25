// Run from web\:  node --test tests/focusParts.test.mjs
// Sorting a focus tree into politics with its paths, economy, army, navy,
// air, foreign policy and special trees, and picking one of them in the
// window (2026-12-24). The mods' own buttons and what players call the paths
// of the big nations are the answer key.
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { fitTo } from "../src/lib/focusTrees/camera.ts";
import { focusesIn, ideologiesOf, mainPiece, SECTION_NAMES, shownPaths } from "../src/lib/focusTrees/sections.ts";
import { boxOf } from "../src/lib/focusTrees/layout.ts";
import { leaningOf, partsOf } from "../src/lib/mapReader/focusParts.ts";
import { parseTextString } from "../src/lib/mapReader/textFormat.ts";

const focus = (id, x, y, needs = [], more = {}) => ({ id, name: id, description: "", icon: null, x, y, days: 70, needs: needs.map((id) => [id].flat()), excludes: [], filters: [], available: [], bypass: [], effects: [], ...more });
const filter = (...names) => ({ filters: names.map((name) => `FOCUS_FILTER_${name}`) });
const sort = (focuses, { leanings = {}, ...more } = {}) =>
  partsOf({ focuses, shortcuts: [], ruling: undefined, joint: new Set(), filterName: () => undefined, ...more, leanings: focuses.map(({ id }) => leanings[id] ?? {}) });
const part = (parts, kind) => parts.find((one) => one.kind === kind);
const pathsOf = (parts, kind = "politics") => (part(parts, kind)?.paths ?? []).map(({ name, ideology, level, focuses }) => [name, ideology, level, focuses.length]);
/** A branch of `size` focuses below `root`, one after the other. */
const branch = (root, size, x, more = {}) => Array.from({ length: size }, (_, step) => focus(step ? `${root}${step}` : root, x, step + 1, [step > 1 ? `${root}${step - 1}` : step ? root : "start"], more));

const ideologies = new Map([["democratic", { family: "democratic" }], ["communism", { family: "communism" }], ["fascism", { family: "fascism" }], ["neutrality", { family: "nonAligned" }]]);
const loc = new Map([["communism_drift", "Daily Communism Support"], ["fascism_drift", "Daily Fascism Support"]]);
const leans = (script, lines = []) => leaningOf(parseTextString(script), lines.map((text) => ({ depth: 0, text })), { ideologies, loc });

test("whose a focus is: who comes to power, who gains support, who has to rule", () => {
  assert.deepEqual(leans("completion_reward = { set_politics = { ruling_party = fascism } }"), { fascism: 8 });
  assert.deepEqual(leans("completion_reward = { if = { limit = { has_government = democratic } add_popularity = { ideology = communism popularity = 0.1 } } }"), { communism: 2 }, "a limit is no reward");
  assert.deepEqual(leans("completion_reward = { add_popularity = { ideology = communism popularity = -0.1 } }"), {});
  assert.deepEqual(leans("completion_reward = { GER = { set_politics = { ruling_party = fascism } } }"), {}, "another country's politics");
  assert.deepEqual(leans("available = { has_government = neutrality }"), { nonAligned: 4 });
  assert.deepEqual(leans("available = { OR = { has_government = neutrality has_government = fascism } }"), { nonAligned: 2, fascism: 2 });
  assert.deepEqual(leans("available = { NOT = { has_government = democratic } }"), {}, "anyone but them");
  assert.deepEqual(leans("completion_reward = { }", ["Daily Communism Support: §G+0.10§!"]), { communism: 2 });
  assert.deepEqual(leans("completion_reward = { }", ["Daily Communism Support: §R-0.10§!"]), {});
});

test("each focus belongs with what it is about and with what is around it", () => {
  const parts = sort([
    focus("start", 5, 0, [], filter("POLITICAL")),
    ...branch("tank", 5, 0, filter("ARMY_XP")), ...branch("ship", 5, 4, filter("NAVY_XP")), ...branch("mill", 5, 8, filter("INDUSTRY")),
    // Says nothing itself.
    focus("bonus", 0, 6, ["tank4"], filter("RESEARCH")), focus("more", 0, 7, ["bonus"], filter("ARMY_XP")),
  ]);
  const names = (kind) => part(parts, kind).focuses.map((at) => at);
  assert.ok(names("army").length >= 7 && names("navy").length >= 5 && names("economy").length >= 5);
  assert.ok(names("army").includes(16), "the research bonus in the middle of the tanks");
});

test("a choice between ideologies: a path each, by name, left to right, one inside the other", () => {
  const tree = [
    focus("start", 5, 0),
    ...branch("red", 10, 6), ...branch("black", 8, 2),
    focus("left", 6, 20, ["red9"], { excludes: ["right"] }), ...["l1", "l2", "l3"].map((id, step) => focus(id, 6, 21 + step, [step ? `l${step}` : "left"])),
    focus("right", 8, 20, ["red9"], { excludes: ["left"] }), ...["r1", "r2", "r3"].map((id, step) => focus(id, 8, 21 + step, [step ? `r${step}` : "right"])),
  ];
  tree.find(({ id }) => id === "red").excludes = ["black"];
  tree.find(({ id }) => id === "black").excludes = ["red"];
  const leanings = { red: { communism: 8 }, black: { fascism: 8 }, left: { communism: 8 }, right: { democratic: 8 } };
  assert.deepEqual(pathsOf(sort(tree, { leanings })), [
    ["black", "fascism", 0, 8],
    ["red", undefined, 0, 18],
    ["left", "communism", 1, 4],
    ["right", "democratic", 1, 4],
  ], "red is still open until the next choice");
  const named = sort(tree, { leanings, shortcuts: [{ name: "Politics: The Reds", to: "red" }] });
  assert.equal(pathsOf(named)[1][0], "The Reds", "what the mod's own button calls it");
  // A focus is reached this way only when every way to it goes through here.
  const joined = [...tree, focus("both", 4, 30, [["black7", "red9"]])];
  assert.ok(pathsOf(sort(joined, { leanings })).every(([, , , size], at) => size === [8, 18, 4, 4][at]));
});

test("nothing rules it out, but it is another ideology's: a path too", () => {
  const tree = [focus("start", 5, 0), ...branch("deal", 9, 2), ...branch("reds", 9, 6)];
  const leanings = { start: { democratic: 4 }, deal: { democratic: 4 }, reds: { communism: 8 } };
  assert.deepEqual(pathsOf(sort(tree, { leanings, ruling: "democratic" })), [["reds", "communism", 0, 9]]);
  assert.deepEqual(pathsOf(sort(tree, { leanings, ruling: "communism" })).map(([name]) => name), ["deal"], "who rules already is no news");
});

test("special: what nations do together, a nation's own mechanics, and labelled choices", () => {
  const tree = [focus("start", 5, 0), ...branch("pact", 4, 0), ...branch("circle", 6, 4, filter("INNER_CIRCLE")), ...branch("empire", 10, 8), ...branch("free", 4, 12)];
  tree.find(({ id }) => id === "empire").excludes = ["free"];
  tree.find(({ id }) => id === "free").excludes = ["empire"];
  const parts = sort(tree, {
    joint: new Set(["pact", "pact1", "pact2", "pact3"]),
    filterName: (id) => (id === "FOCUS_FILTER_INNER_CIRCLE" ? "Inner Circle" : undefined),
    shortcuts: [{ name: "Colonies: Empire", to: "empire" }],
  });
  assert.deepEqual(pathsOf(parts, "special").map(([name, , , size]) => [name, size]).sort(), [["Colonies: Empire", 10], ["Inner Circle", 6], ["free", 4], ["pact", 4]]);
});

test("focuses that need each other in a circle don't stop it", () => {
  assert.doesNotThrow(() => sort([focus("a", 0, 0, ["b"]), focus("b", 0, 1, ["a"], { excludes: ["c"] }), focus("c", 2, 1, [], { excludes: ["b"] })]));
  assert.deepEqual(sort([]), []);
});

test("picking a section, a path or an ideology", () => {
  const parts = [{ kind: "politics", focuses: [0, 1, 2, 3, 4], paths: [
    { name: "Reds", ideology: "communism", level: 0, focuses: [1, 2, 3, 4] },
    { name: "Turncoats", ideology: "fascism", level: 1, focuses: [3, 4] },
  ] }];
  assert.deepEqual(focusesIn(parts, { kind: "politics" }), [0, 1, 2, 3, 4]);
  assert.deepEqual(focusesIn(parts, { kind: "politics", path: 1 }), [3, 4]);
  assert.deepEqual(focusesIn(parts, { kind: "politics", ideology: "communism" }), [1, 2], "without those who changed sides");
  assert.deepEqual(focusesIn(parts, { kind: "navy" }), []);
  assert.deepEqual(ideologiesOf(parts[0]).map(({ family }) => family), ["communism", "fascism"]);
});

test("a long list of paths starts folded", () => {
  const paths = [0, 1, 2, 2, 1, 0, 1, 0].map((level, at) => ({ name: `${at}`, level, focuses: [at] }));
  const lines = (...unfolded) => shownPaths(paths, new Set(unfolded)).map(({ index, holds }) => `${index}${holds ? "+" : ""}`).join(" ");
  assert.equal(lines(), "0+ 5+ 7");
  assert.equal(lines(0), "0+ 1+ 4 5+ 7");
  assert.equal(lines(0, 1, 5), "0+ 1+ 2 3 4 5+ 6 7");
  assert.equal(lines(1), "0+ 5+ 7", "unfolded inside a folded one stays out of sight");
  assert.deepEqual(shownPaths([], new Set()), []);
});

test("a section is shown whole when it stays readable, otherwise from its top", () => {
  const tree = [focus("a", 0, 0), focus("b", 0, 1, ["a"]), focus("far", 40, 0), focus("c", 1, 1, ["a"])];
  const { box, top } = mainPiece(tree, [0, 1, 2, 3]);
  assert.equal(top.id, "a");
  assert.equal(box.right, boxOf(tree[3]).right, "the biggest piece, without the one far away");
  assert.equal(mainPiece(tree, []), null);
  const screen = { width: 1000, height: 700 };
  const seen = (camera, { x, y }) => ({ x: x * camera.zoom + camera.x, y: y * camera.zoom + camera.y });
  const small = fitTo({ left: 0, top: 0, right: 400, bottom: 300 }, { x: 10, y: 10 }, screen, 240);
  assert.deepEqual([small.zoom, seen(small, { x: 200, y: 150 })], [1, { x: 740, y: 350 }], "in the middle of what the list leaves free");
  const huge = fitTo({ left: 0, top: 0, right: 9000, bottom: 9000 }, { x: 4000, y: 10 }, screen);
  assert.equal(huge.zoom, 0.5);
  assert.deepEqual(seen(huge, { x: 4000, y: 0 }), { x: 500, y: 48 });
});

// ─── The built-in maps ──────────────────────────────────────────────────────

for (const map of ["road_to_56", "road_to_56_tk"]) {
  const out = new URL(`../public/maps/focus/${map}/`, import.meta.url);
  const files = fs.readdirSync(out).filter((name) => !name.includes("-gains-"));
  const treeOf = (tag) => JSON.parse(fs.readFileSync(new URL(files.find((name) => name.startsWith(tag)), out), "utf8"));

  test(`${map}: every focus of every nation is in a section`, () => {
    for (const file of files) {
      const { focuses, parts } = JSON.parse(fs.readFileSync(new URL(file, out), "utf8"));
      const seen = new Set();
      assert.equal(new Set(parts.map(({ kind }) => kind)).size, parts.length, file);
      for (const { kind, focuses: own, paths } of parts) {
        assert.ok(SECTION_NAMES[kind] && own.length > 0, `${file} ${kind}`);
        const here = new Set(own);
        assert.equal(here.size, own.length, `${file} ${kind}: no focus twice`);
        for (const at of own) {
          assert.ok(focuses[at], `${file} ${kind}: ${at}`);
          seen.add(at);
        }
        for (const { name, level, focuses: inside } of paths) {
          assert.ok(name && !name.includes("_") && level >= 0 && inside.length > 0, `${file} ${kind}: ${name}`);
          assert.ok(inside.every((at) => here.has(at)), `${file} ${kind} ${name}: part of its section`);
        }
      }
      assert.equal(seen.size, focuses.length, file);
    }
  });

  test(`${map}: the mod's own buttons lead into the section of that name`, () => {
    const NAMES = [["politics", /^politics:/i], ["navy", /navy/i], ["air", /air ?force/i], ["army", /army|military|armed forces/i], ["economy", /economy/i]];
    let checked = 0;
    for (const file of files) {
      const { focuses, parts, shortcuts } = JSON.parse(fs.readFileSync(new URL(file, out), "utf8"));
      for (const { name, to } of shortcuts) {
        const kind = NAMES.find(([, words]) => words.test(name))?.[0];
        if (!kind) continue;
        const at = focuses.findIndex(({ id }) => id === to);
        assert.ok(part(parts, kind).focuses.includes(at), `${file}: ${name}`);
        checked++;
      }
    }
    assert.ok(checked >= 40, `${checked} buttons`);
  });

  test(`${map}: the big nations' paths are there, each with its ideology`, () => {
    const ideologyOf = (tag, name) => {
      const path = part(treeOf(tag).parts, "politics").paths.find((one) => one.name === name);
      assert.ok(path, `${tag}: ${name}`);
      return path.ideology;
    };
    for (const [tag, name, ideology] of [
      ["SOV", "The Centre", "communism"], ["SOV", "The Left Opposition", "communism"], ["SOV", "The Right Opposition", "communism"],
      ["SOV", "Reconvene the Zemsky Sobor", "nonAligned"], ["SOV", "Solidify the Provisional Government", "democratic"], ["SOV", "Beaten, but not Defeated", undefined],
      ["GER", "Historical", "fascism"], ["GER", "KPD in Coalition", "communism"], ["GER", "The Republik Restored", "democratic"], ["GER", "Coup Hitler", undefined],
      ["USA", "Continue the New Deal", "democratic"], ["USA", "Suspend the Persecution", "communism"], ["USA", "America First", "fascism"],
      ["ENG", "Democracy", "democratic"], ["ENG", "Fascism", "fascism"], ["ENG", "Communism", "communism"], ["ENG", "Monarchy", "nonAligned"],
      ["FRA", "Radicalize the Left", "communism"], ["FRA", map === "road_to_56" ? "Form the Popular Front" : "Keep the System", "democratic"], ["FRA", "Far-Right Leagues", "fascism"], ["FRA", "Action Française", "nonAligned"],
      ["ITA", "The Popular Front", "communism"], ["ITA", "Italian Socialism", "democratic"], ["ITA", "Convene the Grand Council", "fascism"],
      ["JAP", "The Red Sun Rises for a New Era", "communism"], ["JAP", "Organize a General Election", "democratic"],
    ]) assert.equal(ideologyOf(tag, name), ideology, `${tag}: ${name}`);
    const special = (tag) => part(treeOf(tag).parts, "special").paths.map(({ name }) => name);
    assert.ok(special("GER").includes("Inner Circle") && special("USA").includes("Congress") && special("SOV").includes("Political Paranoia"));
    assert.ok(special("ENG").includes("Establish the ABDACOM") && special("ENG").includes("Colonies: Imperialism"));
    const inSection = (tag, kind, name) => {
      const { focuses, parts } = treeOf(tag);
      return part(parts, kind).focuses.some((at) => focuses[at].name === name);
    };
    for (const [tag, kind, name] of [
      ["GER", "air", "Dive Bombers"], ["GER", "navy", "U-Boat Efforts"], ["GER", "army", "Panzergrenadier"], ["GER", "economy", "The Four-Year Plan"],
      ["ENG", "navy", "Destroyer Focus"], ["ENG", "economy", "The Shadow Scheme"], ["SOV", "army", "Soviet Artillery"], ["SOV", "economy", "Heavy Industry"], ["SOV", "navy", "Submarine Warfare"], ["USA", "economy", "WPA"], ["USA", "air", "Flying Fortresses"],
    ]) assert.ok(inSection(tag, kind, name), `${tag} ${kind}: ${name}`);
    for (const [tag, kind, name] of [["ENG", "economy", "Destroyer Focus"], ["ENG", "economy", "Fighter Command"], ["GER", "economy", "Dive Bombers"], ["SOV", "economy", "Sing Katyusha Sing!"]]) {
      assert.ok(!inSection(tag, kind, name), `${tag}: ${name} is not ${kind}`);
    }
  });
}
