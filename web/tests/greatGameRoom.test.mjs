// Run from web\:  node --test tests/greatGameRoom.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { genericTree } from "../src/components/greatgame/nationRules.ts";
import { shownAccount } from "../src/lib/greatGame/accounts.ts";
import { PUPPETS, puppetsOf, puppetTeam } from "../src/lib/greatGame/puppets.ts";
import { GONE_MS, PAGE_RE, watch } from "../src/lib/greatGame/watching.ts";

const read = (path) => JSON.parse(readFileSync(new URL(`../public${path}`, import.meta.url), "utf8"));
const team = (id, major, picks = [], ban = null) => ({ id, major, picks, ban });

test("puppets belong to their major's team, and nobody else has any", () => {
  const teams = [team("t1", "USA", ["AST"]), team("t5", "ENG", ["BRA"], "RAJ")];
  assert.deepEqual(puppetsOf("ENG").sort(), ["EGY", "MAL", "NZL", "SAF"]);
  assert.deepEqual([puppetsOf("USA"), puppetsOf("JAP"), puppetsOf("ITA"), puppetsOf("FRA")], [["PHI"], ["MAN"], ["ETH"], []]);
  // Ethiopia is Italy's, but the two start at war.
  assert.deepEqual(Object.keys(PUPPETS).filter((tag) => PUPPETS[tag].war), ["ETH"]);
  for (const tag of puppetsOf("ENG")) assert.equal(puppetTeam({ teams }, tag)?.id, "t5");
  assert.equal(puppetTeam({ teams }, "RAJ"), null);
  // Without a United Kingdom in the draft, or drafted by a team themselves, they are nobody's puppet.
  assert.equal(puppetTeam({ teams: [teams[0]] }, "SAF"), null);
  assert.equal(puppetTeam({ teams: [team("t1", "USA", ["SAF"]), teams[1]] }, "SAF"), null);
});

test("every puppet is on the Great Game's map", () => {
  const tags = new Set(read("/maps/greatgame/world-1.geojson").features.map(({ properties }) => properties.tag));
  for (const tag of Object.keys(PUPPETS)) assert.ok(tags.has(tag), tag);
});

test("Canada and the Dutch East Indies have the generic focus tree, everyone else their own", () => {
  for (const tag of ["CAN", "INS"]) assert.equal(read(genericTree(tag).file).tree, "generic_focus", tag);
  for (const tag of ["GER", "ENG", "MAL"]) assert.equal(genericTree(tag), null, tag);
});

test("an open map counts once, and drops out when it goes quiet", () => {
  assert.equal(watch("a", "page-one-1", null, 0), 1);
  assert.equal(watch("a", "page-two-2", null, 1000), 2);
  assert.equal(watch("a", "page-one-1", null, 2000), 2);
  assert.equal(watch("b", "page-one-1", null, 2000), 1);
  assert.equal(watch("a", "page-one-1", null, 1000 + GONE_MS + 1), 1);
});

test("one address can't make up a crowd", () => {
  let count = 0;
  for (let i = 0; i < 200; i++) count = watch("c", `made-up-${i}`, "203.0.113.7", 0);
  assert.equal(count, 25);
  assert.equal(watch("c", "someone-else", "203.0.113.8", 0), 26);
  assert.ok(!PAGE_RE.test("short") && !PAGE_RE.test("x".repeat(41)) && PAGE_RE.test("3f2b1c9e-0000-4000-8000-000000000000"));
});

test("a player's other account is only looked up for showing them", () => {
  assert.equal(shownAccount("333705352413577226"), "541087367184908288");
  assert.equal(shownAccount("199959678023630848"), "199959678023630848");
});
