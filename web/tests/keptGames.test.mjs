// What the site keeps about each game until the game changes (src/lib/keptGames.ts).
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { openSite } from "./support/siteLoader.mjs";

openSite();
const { KeptByMark, gamesByActivity, keptTimes } = await import("../src/lib/keptGames.ts");

let games; // id → the row as the database has it
let opened; // ids whose data was read
beforeEach(() => {
  keptTimes.clear();
  opened = [];
  games = {
    a: { status: "ended", start: 100, data: { game_started_at: 110, ended_at: 200, game_end_completed_at: 210 } },
    b: { status: null, start: 50, data: {} },
    c: { status: "ended", start: 900, data: { ended_at: "150" } },
    d: { status: "cancelled", start: 20, data: { cancelled_at: 5000.7, game_started_at: null } },
  };
  const list = (data, ...names) => {
    const values = names.filter((name) => name in data).map((name) => data[name]);
    return values.length ? JSON.stringify(values) : null;
  };
  globalThis.__siteDb = {
    query: async (sql, params) => {
      if (!/thread_id IN/.test(sql)) {
        assert.doesNotMatch(sql, /game_data/, "looking at the marks opens no game");
        return [Object.entries(games).map(([id, game]) => ({
          thread_id: id, is_open: game.status === null ? 1 : 0, start_timestamp: game.start, mark: `${game.rev ?? 0}:${game.changed ?? 1}`, settled: game.fresh ? 0 : 1,
        }))];
      }
      opened.push(...params[0]);
      return [params[0].filter((id) => games[id]).map((id) => ({
        thread_id: id,
        finished: list(games[id].data, "game_end_completed_at", "ended_at", "cancelled_at"),
        started: list(games[id].data, "game_started_at", "game_started_at"),
      }))];
    },
  };
});
const order = async () => (await gamesByActivity("1", [])).map((game) => game.id).join("");

test("open games first, then by what happened last in them", async () => {
  assert.equal(await order(), "bdca");
  const [, d, , a] = await gamesByActivity("1", []);
  assert.deepEqual([d.finished_at, d.active_at, d.open], [5000, 5000, false]);
  assert.deepEqual([a.finished_at, a.active_at], [210, 210]);
});

test("only a game that changed is opened again", async () => {
  await order();
  assert.equal(opened.join(""), "abcd");
  opened = [];
  await order();
  assert.deepEqual(opened, []);
  games.a = { ...games.a, changed: 2, data: { ended_at: 9000 } };
  assert.equal(await order(), "badc");
  games.c.rev = 1;
  await order();
  assert.equal(opened.join(""), "ac");
});

test("one that changed this very moment isn't kept: it may change again in the same second", async () => {
  games.c.fresh = true;
  await order();
  games.c.data = { ended_at: 8000 };
  opened = [];
  assert.equal(await order(), "bcda");
  assert.deepEqual(opened, ["c"]);
});

test("a deleted game is gone, a failed read keeps nothing wrong", async () => {
  await order();
  delete games.d;
  games.e = { status: "ended", start: 1, data: { ended_at: 7000 } };
  assert.equal(await order(), "beca");
  const kept = new KeptByMark();
  await assert.rejects(kept.of([{ id: "a", mark: "1" }], async () => Promise.reject(new Error("no"))), /no/);
  assert.deepEqual([...(await kept.of([{ id: "a", mark: "1" }], async () => new Map([["a", 5]])))], [["a", 5]]);
  assert.equal((await kept.of([{ id: "z", mark: "1" }], async () => new Map())).size, 0);
});

test("the oldest go when there are too many", async () => {
  const kept = new KeptByMark(2);
  const ask = async (...ids) => {
    const loaded = [];
    await kept.of(ids.map((id) => ({ id, mark: "1" })), async (unknown) => (loaded.push(...unknown), new Map(unknown.map((id) => [id, id]))));
    return loaded.join("");
  };
  assert.equal(await ask("a", "b", "c"), "abc");
  assert.equal(await ask("b", "c"), "");
  assert.equal(await ask("a"), "a");
});
