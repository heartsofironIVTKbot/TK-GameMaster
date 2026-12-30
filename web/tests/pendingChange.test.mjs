// A player's own click on the map, shown while the server saves it (src/lib/pendingChange.ts),
// and questions that are asked only once while a page opens.
import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { openSite } from "./support/siteLoader.mjs";

openSite();
const { isDone, notYetSaved, slotsOf, withChange } = await import("../src/lib/pendingChange.ts");
const { askedOnce } = await import("../src/components/site/whoAmI.ts");
const { askLobbyEarly, fetchLobby } = await import("../src/components/live/lobby.ts");

const ME = "100000000000000001";
const held = (slot_key, user_id, more = {}) => ({ slot_key, user_id, ...more });
const nation = (name, tag) => ({ tag, slot_key: name, name });
const change = (kind, from, to, tag) => ({
  threadId: "1", kind, userId: ME, from, held: null,
  to: to ? { nation: nation(to, tag), entry: held(to, ME, { username: "me" }) } : null,
});
const shown = (list) => Object.fromEntries(list.map((entry) => [entry.slot_key, String(entry.user_id)]));

test("reserving: the nation is the player's at once, until the server says so itself", () => {
  const lobby = [held("Poland", "2")];
  const wish = change("reserve", [], "France", "FRA");
  assert.deepEqual(shown(withChange(lobby, wish)), { Poland: "2", France: ME });
  const saved = [...lobby, held("France", ME, { username: "real" })];
  assert.equal(withChange(saved, wish), saved);
  assert.equal(notYetSaved(saved, wish), false);
});

test("someone else was faster: their nation stays theirs, also under the bot's name for it", () => {
  const wish = change("reserve", [], "German Reich", "GER");
  for (const name of ["German Reich", "Germany"]) {
    const lobby = [held(name, "2")];
    assert.equal(withChange(lobby, wish), lobby);
  }
});

test("switching: the old nation is free at once, or its co-op's", () => {
  const wish = change("switch", ["Germany"], "France", "FRA");
  assert.deepEqual(shown(withChange([held("Germany", ME)], wish)), { France: ME });
  const lobby = [held("Germany", ME), held("Germany_coop", "2"), held("Germany_coop_2", "3"), held("Italy_coop", "4")];
  assert.deepEqual(shown(withChange(lobby, wish)), { Germany: "2", Germany_coop: "3", Italy_coop: "4", France: ME });
  assert.deepEqual(slotsOf(lobby, ME), ["Germany"], "the server's lobby itself is left alone");
});

test("leaving, as the main player and as a co-op", () => {
  const lobby = [held("Germany", "2"), held("Germany_coop", ME), held("Italy", "4")];
  assert.deepEqual(shown(withChange(lobby, change("leave", ["Germany_coop"], null))), { Germany: "2", Italy: "4" });
  assert.deepEqual(withChange([held("Germany", ME)], change("leave", ["Germany"], null)), []);
});

test("the host moved the player in the meantime: the server's word counts", () => {
  const lobby = [held("Italy", Number("4")), held("Spain", ME)];
  for (const wish of [change("reserve", [], "France", "FRA"), change("switch", ["Germany"], "France", "FRA"), change("leave", ["Germany"], null)]) {
    assert.equal(withChange(lobby, wish), lobby);
  }
});

test("whether the server has what the player wanted, whatever its answer said", () => {
  const wish = change("reserve", [], "German Reich", "GER");
  assert.equal(isDone([held("Germany", ME)], wish), true);
  assert.equal(isDone([held("Germany", "2")], wish), false);
  assert.equal(isDone([held("Italy", ME)], wish), false);
  assert.equal(isDone([], wish), false);
  assert.equal(isDone([held("Germany", "2")], change("leave", ["Germany"], null)), true);
  assert.equal(isDone([held("Germany", ME)], change("leave", ["Germany"], null)), false);
});

afterEach(() => mock.timers.reset());

test("who asks at the same time gets the same answer; a page opened later asks anew", async () => {
  mock.timers.enable({ apis: ["Date"], now: 1000 });
  let asked = 0;
  let fail = false;
  const ask = askedOnce(async () => {
    asked += 1;
    if (fail) throw new Error("no network");
    return asked;
  });
  assert.deepEqual(await Promise.all([ask(), ask(), ask()]), [1, 1, 1]);
  mock.timers.tick(1500);
  assert.equal(await ask(), 1);
  mock.timers.tick(1000);
  assert.equal(await ask(), 2);
  mock.timers.tick(5000);
  fail = true;
  await assert.rejects(ask());
  fail = false;
  assert.equal(await ask(), 4, "a failed answer isn't passed on");
});

test("the lobby asked for early is used once, if it has the game", async (t) => {
  const asked = [];
  let game = { lockdown: false };
  t.mock.method(globalThis, "fetch", async (url) => {
    asked.push(url);
    return Response.json({ version: `v${asked.length}`, game, reservations: [held("France", ME)] });
  });
  askLobbyEarly("1");
  assert.equal((await fetchLobby("1", null)).version, "v1");
  assert.equal(asked.length, 1);
  assert.equal((await fetchLobby("1", "v1")).version, "v2");
  assert.match(asked[1], /known=v1/);
  // For another game, or before the game was saved: asked again.
  askLobbyEarly("1");
  assert.equal((await fetchLobby("2", null)).version, "v4");
  game = null;
  askLobbyEarly("3");
  assert.equal((await fetchLobby("3", null)).version, "v6");
  assert.equal(asked.length, 6);
});
