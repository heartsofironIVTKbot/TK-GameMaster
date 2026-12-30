// What the site remembers for a short while (src/lib/ttlCache.ts), and that it
// never hides something new: against a stand-in database that counts questions.
import assert from "node:assert/strict";
import { register } from "node:module";
import { beforeEach, test } from "node:test";
import { openSite } from "./support/siteLoader.mjs";

openSite();
register(
  `data:text/javascript,${encodeURIComponent(`
export const resolve = (specifier, context, next) => specifier === "@/lib/session"
  ? { url: "data:text/javascript,${encodeURIComponent("export const getSession = async () => globalThis.__who;")}", shortCircuit: true }
  : next(specifier, context);`)}`,
);

const HOME = "341585283881631744";
process.env.DISCORD_GUILD_ID = HOME;

let asked;
let answer;
beforeEach(() => {
  globalThis.__who = { discord_id: "341585283881631999", username: "ivan" };
  // A fresh memory for every test.
  for (const cache of globalThis.__gmCaches?.values() ?? []) cache.deleteWhere(() => true);
  asked = [];
  answer = () => [];
  globalThis.__siteDb = {
    query: async (sql, params) => {
      asked.push(sql);
      return [answer(sql, params)];
    },
  };
});
const times = (pattern) => asked.filter((sql) => pattern.test(sql)).length;

const { TtlCache } = await import("../src/lib/ttlCache.ts");
const { gameGuildOf, getHostRosterEntry } = await import("../src/lib/scheduleStore.ts");
const { mapAccessFor } = await import("../src/lib/mapAccess.ts");
const { moderationOptions } = await import("../src/lib/playerIndex.ts");
const { settingsOf } = await import("../src/lib/serverSettings.ts");
const { GET: listGames } = await import("../src/app/api/games/route.ts");

test("many who ask at once cost one question", async () => {
  const cache = new TtlCache(1000);
  let loads = 0;
  const load = async () => (loads += 1);
  assert.deepEqual(await Promise.all([1, 2, 3].map(() => cache.get("a", load))), [1, 1, 1]);
  assert.equal(await cache.get("a", load), 1);
});

test("an answer from before a change isn't kept", async () => {
  const cache = new TtlCache(1000);
  let finish;
  const old = cache.get("a", () => new Promise((resolve) => (finish = resolve)));
  cache.delete("a");
  const fresh = cache.get("a", async () => "new");
  finish("old");
  assert.equal(await old, "old");
  assert.equal(await fresh, "new");
  assert.equal(await cache.get("a", async () => assert.fail("it is known")), "new");
});

test("what isn't worth keeping and what failed is asked again", async () => {
  const cache = new TtlCache(1000);
  assert.equal(await cache.get("a", async () => null, (value) => value !== null), null);
  await assert.rejects(cache.get("a", async () => Promise.reject(new Error("no"))), /no/);
  assert.equal(await cache.get("a", async () => "there"), "there");
});

test("a game that isn't saved yet is found as soon as it is", async () => {
  assert.equal(await gameGuildOf("1587000000000000001"), null);
  answer = () => [{ guild_id: HOME }];
  assert.equal(await gameGuildOf("1587000000000000001"), HOME);
  assert.equal(await gameGuildOf("1587000000000000001"), HOME);
  assert.equal(asked.length, 2);
});

test("a member is remembered, someone who isn't one yet is asked about again", async () => {
  answer = () => [{ member: 0, mirrored: 1 }];
  assert.equal((await mapAccessFor(HOME)).ok, false);
  answer = () => [{ member: 1, mirrored: 1 }];
  assert.deepEqual(await mapAccessFor(HOME), { ok: true, userId: "341585283881631999" });
  await mapAccessFor(HOME);
  assert.equal(asked.length, 2);
  // Never one player's answer for another.
  answer = () => [{ member: 0, mirrored: 1 }];
  globalThis.__who = { discord_id: "341585283881631998", username: "someone else" };
  assert.equal((await mapAccessFor(HOME)).ok, false);
  // Nor one server's for another, nor for someone who logged out.
  globalThis.__who = { discord_id: "341585283881631999", username: "ivan" };
  assert.equal((await mapAccessFor("1434977277115891725")).ok, false);
  globalThis.__who = null;
  assert.equal((await mapAccessFor(HOME)).reason, "login");
});

test("nation lists, settings and hosts are asked for once per server", async () => {
  answer = (sql) =>
    /bot_config/.test(sql) ? [{ config_value: JSON.stringify({ nations: { a: 1 }, mode_nations: {} }) }]
    : /FROM guild_settings/.test(sql) ? [{ settings: "{}", guild_name: "Home" }]
    : /web_host_roster/.test(sql) ? [{ username: "ivan", display_name: null, is_senior: 1, branches: "RP" }]
    : [];
  for (let i = 0; i < 3; i++) {
    assert.deepEqual((await moderationOptions(HOME)).nations, { a: 1 });
    assert.ok(await settingsOf(HOME));
    assert.equal((await getHostRosterEntry("341585283881631999", HOME)).is_staff, true);
  }
  assert.deepEqual([times(/bot_config/), times(/FROM guild_settings/), times(/web_host_roster/)], [1, 1, 1]);
});

test("settings that couldn't be read are asked for again", async () => {
  globalThis.__siteDb = { query: async () => Promise.reject(new Error("down")) };
  assert.equal(await settingsOf(HOME), null);
  globalThis.__siteDb = { query: async (sql) => [/^SELECT/.test(sql) ? [{ settings: "{}", guild_name: "Home" }] : []] };
  assert.ok(await settingsOf(HOME));
});

test("a game announced a moment after the list was read is on it for its link", async () => {
  const game = (id) => ({ thread_id: id, mode: "Roleplay", status: null, thread_name: id, game_started: 0, host_id: "1", start_timestamp: null });
  let games = [game("1587000000000000001")];
  answer = (sql, params) =>
    /AS member/.test(sql) ? [{ member: 1, mirrored: 1 }]
    : /^SELECT CAST\(guild_id AS CHAR\) AS guild_id FROM games/.test(sql) ? (games.some(({ thread_id: id }) => id === params[0]) ? [{ guild_id: HOME }] : [])
    : /FROM games/.test(sql) ? games
    : [];
  const open = async (id) => {
    const { NextRequest } = await import("next/server.js");
    return (await listGames(new NextRequest(`http://site/api/games?game=${id}`))).json();
  };
  assert.equal((await open("1587000000000000001")).games.length, 1);
  assert.equal((await open("1587000000000000002")).missing, true);
  games = [...games, game("1587000000000000002")];
  const now = await open("1587000000000000002");
  assert.equal(now.missing, false);
  assert.deepEqual(now.games.map((entry) => entry.thread_id), ["1587000000000000001", "1587000000000000002"]);
  const lists = times(/ORDER BY game_started/);
  await Promise.all([open("1587000000000000001"), open("1587000000000000002")]);
  assert.equal(times(/ORDER BY game_started/), lists);
});
