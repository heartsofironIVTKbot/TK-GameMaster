// The Great Game's ruleset on /greatgame: its numbers, and the search over it.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { countEntries, numberedParts, pieces, searchRuleset, searchWords } from "../src/components/greatgame/front/rulesetSearch.ts";
import { GG_RULESET } from "../src/components/greatgame/ggRuleset.ts";

const parts = numberedParts(GG_RULESET);
const rules = (list) => list.flatMap((part) => part.groups.flatMap((group) => group.rules ?? []));
const numbers = (query) => rules(searchRuleset(parts, query)).map((rule) => rule.n);

test("the rules are numbered 1 to 83, like the official document", () => {
  assert.deepEqual(rules(parts).map((rule) => rule.n), Array.from({ length: 83 }, (_, i) => i + 1));
  assert.deepEqual(parts.map((part) => [part.id, part.first, part.last]), [
    ["winning", 1, 16],
    ["draft", null, null],
    ["diplomacy", 17, 36],
    ["war", 37, 48],
    ["forces", 49, 73],
    ["nations", 74, 83],
  ]);
  const at = (n) => rules(parts).find((rule) => rule.n === n).text;
  assert.match(at(16), /^Airframe exploit/);
  assert.match(at(41), /^Minor players can go to war or annex/);
  assert.match(at(63), /^Atomic bombs/);
  assert.match(at(83), /^Allowed to form the United Front/);
});

test("every group shows something, bold marks come in pairs, and every flag is there", () => {
  for (const part of parts)
    for (const group of part.groups) {
      const texts = [...(group.rules ?? []).flatMap((rule) => [rule.text, ...(rule.sub ?? [])]), ...(group.points ?? []), ...(group.dates ?? []).flatMap((entry) => entry.points)];
      assert.ok(texts.length + (group.boosts?.length ?? 0) > 0, group.title);
      for (const text of texts) assert.equal(text.split("**").length % 2, 1, text);
      for (const flag of [group.flag, ...(group.boosts ?? []).map((row) => row.flag)].filter(Boolean))
        assert.ok(existsSync(new URL(`../public/assets_rt56/flags/${flag}.png`, import.meta.url)), flag);
    }
});

test("search finds words, numbers and whole groups", () => {
  assert.deepEqual(numbers("submarines"), [64, 66]);
  assert.deepEqual(numbers("SUBMARINES convoy"), [66]);
  assert.deepEqual(numbers("navy"), [64, 65, 66, 67, 68]);
  assert.ok(numbers("41").includes(41));
  assert.ok(numbers("rule 41").includes(41));
  assert.ok(numbers("#41").includes(41));
  assert.ok(numbers("team's faction").includes(17));
  const italy = searchRuleset(parts, "italy");
  assert.deepEqual(italy.flatMap((part) => part.groups.flatMap((group) => group.boosts ?? [])).map((row) => row.nation), ["Italy"]);
  assert.ok(numbers("italy").includes(77));
  assert.deepEqual(searchRuleset(parts, "zeppelin"), []);
  assert.equal(searchRuleset(parts, "  "), parts);
  assert.equal(countEntries(searchRuleset(parts, "submarines")), 2);
});

test("a text comes apart into bold and found pieces, and nothing gets lost", () => {
  assert.deepEqual(pieces("go **TWO AI-countries** now", ["ai"]), [
    { text: "go ", bold: false, hit: false },
    { text: "TWO ", bold: true, hit: false },
    { text: "AI", bold: true, hit: true },
    { text: "-countries", bold: true, hit: false },
    { text: " now", bold: false, hit: false },
  ]);
  for (const rule of rules(parts))
    for (const query of ["", "a (", "tommy's", "1939."]) assert.equal(pieces(rule.text, searchWords(query)).map((piece) => piece.text).join(""), rule.text.replaceAll("**", ""));
});
