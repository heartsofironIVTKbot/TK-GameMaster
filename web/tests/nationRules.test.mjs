// The Great Game map's nation drawer: each nation's factory boost and special rules, read from the ruleset.
import assert from "node:assert/strict";
import test from "node:test";
import { GG_RULESET } from "../src/components/greatgame/ggRuleset.ts";
import { boostText, factories, MENTIONS, nationRules } from "../src/components/greatgame/nationRules.ts";
import { R56_DRAFT_LOCKS, R56_MAJORS } from "../src/lib/greatGame/road56.ts";

const text = (tag) => nationRules(tag).rules.map((rule) => rule.text).join("\n");

test("all seven majors have their line in the boost table, with or without a boost", () => {
  const boosted = R56_MAJORS.filter((tag) => nationRules(tag).boost?.boost);
  for (const tag of R56_MAJORS) assert.ok(nationRules(tag).boost, tag);
  assert.deepEqual(boosted.sort(), ["ENG", "FRA", "ITA", "JAP"]);
  assert.equal(boostText(nationRules("ITA").boost.boost), "+7 civs, +4 mils");
  assert.match(factories(nationRules("ITA").boost.total), /^29 civs and 23 mils$/);
  assert.equal(nationRules("SWE").boost, null);
  assert.deepEqual(nationRules("SWE").rules, []);
});

test("every rule under a nation's own heading is in that nation's drawer, with its number", () => {
  for (const part of GG_RULESET)
    for (const group of part.groups) {
      if (!group.flag) continue;
      const shown = nationRules(group.flag).rules;
      for (const rule of group.rules ?? []) assert.ok(shown.some((entry) => entry.text === rule.text && entry.n > 0), `${group.flag}: ${rule.text}`);
    }
});

test("sentences about several nations are still in the ruleset, and shown for each of them", () => {
  const all = GG_RULESET.flatMap((part) => part.groups.flatMap((group) => [...(group.points ?? []), ...(group.rules ?? []).map((rule) => rule.text)]));
  for (const { has, tags } of MENTIONS) {
    assert.equal(all.filter((entry) => entry.includes(has)).length, 1, `"${has}" changed in ggRuleset.ts: update MENTIONS`);
    for (const tag of tags) assert.ok(text(tag).includes(has), `${tag}: ${has}`);
  }
});

test("a nation only one major may draft says so, and so does that major", () => {
  for (const [minor, major] of Object.entries(R56_DRAFT_LOCKS)) {
    assert.match(text(minor), /can only be chosen by/, minor);
    assert.match(text(major), /can only be chosen by/, major);
  }
});
