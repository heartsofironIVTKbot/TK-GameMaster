// Many players reserve in one game at the same moment (src/app/api/reserve/route.ts),
// against a stand-in database with ten connections, like the site's own pool.
import assert from "node:assert/strict";
import { register } from "node:module";
import { beforeEach, test } from "node:test";
import { openSite } from "./support/siteLoader.mjs";

openSite();
// Who is logged in: whoever the request says.
register(
  `data:text/javascript,${encodeURIComponent(`
export const resolve = (specifier, context, next) => specifier === "@/lib/session"
  ? { url: "data:text/javascript,${encodeURIComponent("export const getSession = async () => globalThis.__who.getStore();")}", shortCircuit: true }
  : next(specifier, context);`)}`,
);
const { AsyncLocalStorage } = await import("node:async_hooks");
globalThis.__who = new AsyncLocalStorage();

const GAME = "1587000000000000001";
const HOME = "341585283881631744";
process.env.DISCORD_GUILD_ID = HOME;
const NATIONS = Array.from({ length: 60 }, (_, index) => `Nation ${index}`);
const tick = () => new Promise((resolve) => setImmediate(resolve));

/** A game, its reservations, a pool of ten connections and one lock on the game's row. */
function database() {
  const db = {
    game: { thread_id: GAME, guild_id: HOME, thread_name: "Rush", mode: "Roleplay", status: null, game_started: 0, start_timestamp: null },
    data: {},
    rev: 0,
    slots: new Map(),
    queue: [],
    free: 10,
    waiting: [],
    owner: null,
    forLock: [],
    /** Most connections that were held by reservations being saved. */
    mostSaving: 0,
    saving: 0,
    onLock: () => {},
    /** The next connection never answers. */
    dead: false,
    destroyed: 0,
    async acquire() {
      if (db.free > 0) db.free -= 1;
      else await new Promise((resolve) => db.waiting.push(resolve));
    },
    giveBack() {
      const next = db.waiting.shift();
      if (next) next();
      else db.free += 1;
    },
    async run(sql, params, who) {
      await tick();
      if (/^SELECT[\s\S]*FROM games WHERE thread_id = \?/.test(sql)) {
        if (/FOR UPDATE$/.test(sql)) {
          while (db.owner && db.owner !== who) await new Promise((resolve) => db.forLock.push(resolve));
          db.owner = who;
          db.onLock();
        }
        return [db.game && params[0] === GAME ? [{ ...db.game, game_data: JSON.stringify(db.data) }] : []];
      }
      if (/config_value FROM bot_config/.test(sql)) return [params[0] === "web_moderation_options" ? [{ config_value: { nations: NATIONS, mode_nations: { Roleplay: { majors: [], minors: NATIONS } } } }] : []];
      if (/AS member/.test(sql)) return [[{ member: 1, mirrored: 1 }]];
      if (/^SELECT slot_key, .*user_id FROM game_reservations/.test(sql)) {
        // Like the real one: a number loses a Discord id's last digits, text doesn't.
        const asText = /CAST\(user_id AS CHAR\)/.test(sql);
        const rows = [...db.slots].map(([slot_key, user_id]) => ({ slot_key, user_id: asText ? user_id : Number(user_id) }));
        return [params.length > 1 ? rows.filter((row) => String(row.user_id) === String(params[1])) : rows];
      }
      if (/^INSERT INTO game_reservations/.test(sql)) {
        assert.equal(db.owner, who, "saved without the game's lock");
        if (db.slots.has(params[1])) throw Object.assign(new Error("dup"), { code: "ER_DUP_ENTRY" });
        db.slots.set(params[1], String(params[2]));
        return [{ affectedRows: 1 }];
      }
      if (/^DELETE FROM game_reservations WHERE thread_id = \? AND slot_key = \?/.test(sql)) return [{ affectedRows: Number(db.slots.delete(params[1])) }];
      if (/^DELETE FROM game_reservations WHERE thread_id = \? AND user_id = \?/.test(sql)) {
        const mine = [...db.slots].filter(([, user]) => user === String(params[1]));
        for (const [slot] of mine) db.slots.delete(slot);
        return [{ affectedRows: mine.length }];
      }
      if (/^UPDATE games SET reservations_rev/.test(sql)) return [{ affectedRows: (db.rev += 1) && 1 }];
      if (/INSERT INTO reservation_sync_queue/.test(sql)) return [{ affectedRows: db.queue.push(params) && 1 }];
      return [[]];
    },
    unlock(who) {
      if (db.owner !== who) return;
      db.owner = null;
      for (const next of db.forLock.splice(0)) next();
    },
    async query(sql, params = []) {
      await db.acquire();
      try {
        return await db.run(sql, params, null);
      } finally {
        db.giveBack();
      }
    },
    async getConnection() {
      await db.acquire();
      db.mostSaving = Math.max(db.mostSaving, (db.saving += 1));
      const me = {};
      const dead = db.dead;
      db.dead = false;
      return {
        beginTransaction: () => (dead ? new Promise(() => {}) : tick()),
        destroy: () => {
          db.destroyed += 1;
          db.saving -= 1;
          db.unlock(me);
          db.giveBack();
        },
        query: (sql, params = []) => db.run(sql, params, me),
        commit: async () => db.unlock(me),
        rollback: async () => db.unlock(me),
        release: () => {
          db.saving -= 1;
          db.giveBack();
        },
      };
    },
  };
  return db;
}

let db;
beforeEach(() => {
  db = globalThis.__siteDb = database();
});

const { POST, DELETE } = await import("../src/app/api/reserve/route.ts");
// Real Discord ids don't fit a JavaScript number: these would all lose their last digits.
const userId = (index) => String(341585283881631744n + BigInt(index) * 1001n);
async function ask(handler, index, body) {
  const response = await globalThis.__who.run({ discord_id: userId(index), username: `player ${index}` }, () =>
    handler(new Request("http://site/api/reserve", { method: "POST", body: JSON.stringify({ thread_id: GAME, ...body }) })),
  );
  return { status: response.status, ...(await response.json()) };
}
const reserve = (index, nation = NATIONS[index], more = {}) => ask(POST, index, { slot_key: nation, ...more });

test("57 players at once: everyone gets their nation, on one connection at a time", { timeout: 10_000 }, async () => {
  const answers = await Promise.all(Array.from({ length: 57 }, (_, index) => reserve(index)));
  assert.deepEqual([...new Set(answers.map((answer) => answer.status))], [200]);
  assert.equal(db.slots.size, 57);
  assert.equal(db.rev, 57);
  assert.equal(db.queue.length, 57);
  assert.equal(db.mostSaving, 1);
});

test("one nation goes to one player, and one player gets one nation", { timeout: 10_000 }, async () => {
  const same = await Promise.all(Array.from({ length: 20 }, (_, index) => reserve(index, "Nation 7")));
  assert.equal(same.filter((answer) => answer.status === 200).length, 1);
  assert.ok(same.filter((answer) => answer.status !== 200).every((answer) => answer.error === "Nation 7 is already reserved"));
  const greedy = await Promise.all([10, 11, 12, 13].map((nation) => reserve(40, NATIONS[nation])));
  assert.equal(greedy.filter((answer) => answer.status === 200).length, 1);
  assert.equal(db.slots.size, 2);
});

test("rules the host changes between the checks and the save count", { timeout: 10_000 }, async () => {
  let first = true;
  db.onLock = () => {
    if (first) db.data = { locked_regions: ["Nation 3"] };
    first = false;
  };
  const answer = await reserve(3);
  assert.equal(answer.status, 409);
  assert.equal(answer.error, "Nation 3 is locked in this game");
  assert.equal(db.slots.size, 0);
  // Another nation stays free: checked again, then saved.
  db.data = {};
  first = true;
  assert.equal((await reserve(4)).status, 200);
});

test("rules that change every time end in a request to try again", { timeout: 10_000 }, async () => {
  let round = 0;
  db.onLock = () => {
    db.data = { minor_lock_level: "All Users", locked_regions: [`Nation ${50 + (round += 1)}`] };
  };
  const answer = await reserve(3);
  assert.equal(answer.status, 409);
  assert.match(answer.error, /changing this game/);
  assert.equal(db.slots.size, 0);
});

test("leaving and switching", { timeout: 10_000 }, async () => {
  await reserve(1);
  assert.equal((await reserve(1, "Nation 2")).error, "You already have a reservation in this game");
  assert.equal((await reserve(1, "Nation 2", { switch: true })).status, 200);
  assert.deepEqual([...db.slots.keys()], ["Nation 2"]);
  assert.equal((await ask(DELETE, 1, {})).status, 200);
  assert.equal(db.slots.size, 0);
  assert.equal((await ask(DELETE, 1, {})).error, "You have no reservation in this game");
  db.data = { host_locks: { [userId(1)]: 0 } };
  await reserve(1);
  assert.match((await ask(DELETE, 1, {})).error, /The host placed you/);
  assert.match((await reserve(1, "Nation 9", { switch: true })).error, /The host placed you/);
  assert.equal(db.free, 10);
});

test("a main player who leaves or switches hands the nation to exactly their co-op", { timeout: 10_000 }, async () => {
  for (const leave of [() => ask(DELETE, 1, {}), () => reserve(1, "Nation 9", { switch: true })]) {
    db.slots.clear();
    db.queue.length = 0;
    await reserve(1);
    assert.equal((await reserve(2, "Nation 1_coop")).status, 200);
    assert.equal((await leave()).status, 200);
    assert.equal(db.slots.get("Nation 1"), userId(2));
    assert.equal(db.slots.has("Nation 1_coop"), false);
    assert.ok(db.queue.some((row) => row[1] === userId(2) && row[2] === "Nation 1"));
  }
});

test("a dead connection is given up, and the others go on", { timeout: 10_000 }, async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  db.dead = true;
  const stuck = reserve(1);
  while (db.saving === 0) await tick();
  const next = reserve(2);
  for (let i = 0; i < 20; i++) await tick();
  t.mock.timers.tick(15_000);
  const answer = await stuck;
  assert.equal(answer.status, 503);
  assert.match(answer.error, /very busy/);
  assert.equal((await next).status, 200);
  assert.equal(db.destroyed, 1);
  // The audit entry is written after the answer.
  for (let i = 0; i < 20; i++) await tick();
  assert.equal(db.free, 10);
});

test("a game that isn't there or has started takes nobody", { timeout: 10_000 }, async () => {
  db.game.game_started = 1;
  assert.match((await reserve(1)).error, /has started or ended/);
  assert.match((await ask(DELETE, 1, {})).error, /has started or ended/);
  db.game = null;
  assert.equal((await reserve(1)).status, 404);
  assert.equal((await ask(DELETE, 1, {})).status, 404);
});
