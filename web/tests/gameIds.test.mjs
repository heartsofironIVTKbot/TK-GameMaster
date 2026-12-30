// Finding one game by its id (src/lib/gameIds.ts): straight to the game, and
// only for an id nobody stores, through the small list of moved games.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beforeEach, test } from "node:test";
import { openSite } from "./support/siteLoader.mjs";

openSite();
const HOME = "341585283881631744";
process.env.DISCORD_GUILD_ID = HOME;

const NEW = "1587534072589193329"; // stored under its own id
const OLD = "1400000000000000001"; // the first id of a game that was moved …
const KEPT = "1400000000000000002"; // … to this key
const game = (thread_id, data) => ({
  thread_id,
  mode: "Roleplay",
  status: "ended",
  thread_name: "Game",
  host_id: "1",
  guild_id: HOME,
  start_timestamp: 1,
  game_started: 1,
  game_data_text: JSON.stringify(data),
  data: "{}",
});
const GAMES = [game(NEW, { lobby_thread_id: NEW, original_thread_id: NEW }), game(KEPT, { lobby_thread_id: OLD, original_thread_id: OLD })];

let lists; // how often every game was read
let singles;
beforeEach(() => {
  for (const cache of globalThis.__gmCaches?.values() ?? []) cache.deleteWhere(() => true);
  lists = singles = 0;
  globalThis.__siteDb = {
    query: async (sql, params) => {
      if (/FROM game_reservations/.test(sql)) return [[]];
      if (/AS lobby[^]*FROM games$/.test(sql.trim())) {
        lists += 1;
        return [GAMES.map((row) => ({ thread_id: row.thread_id, lobby: JSON.parse(row.game_data_text).lobby_thread_id, original: null }))];
      }
      assert.match(sql, /thread_id = \?/);
      assert.doesNotMatch(sql, /\$\.(lobby|original)_thread_id'\)\) = \?/);
      singles += 1;
      return [GAMES.filter((row) => row.thread_id === params[0] && (params.length < 2 || row.guild_id === params[1]))];
    },
  };
});

const { loadRaw } = await import("../src/lib/gameControl.ts");
const { parseBigJson } = await import("../src/lib/attendance.ts");
const { loadPlayerGame } = await import("../src/lib/playerGame.ts");
const { loadRawArchiveGame } = await import("../src/lib/archive.ts");

test("a game is found by its id with one question", async () => {
  assert.equal((await loadRaw(NEW, HOME)).storage_key, NEW);
  assert.equal((await loadPlayerGame(NEW)).id, NEW);
  assert.equal((await loadRawArchiveGame(NEW)).id, NEW);
  assert.deepEqual([singles, lists], [3, 0]);
});

test("a moved game is still found by its first id, and by its key", async () => {
  assert.equal((await loadRaw(OLD, HOME)).storage_key, KEPT);
  assert.equal((await loadPlayerGame(OLD)).id, KEPT);
  assert.equal((await loadRawArchiveGame(OLD)).id, KEPT);
  assert.equal((await loadRaw(KEPT, HOME)).storage_key, KEPT);
  assert.equal(lists, 1);
});

test("a game on another server isn't found, by either id", async () => {
  assert.equal(await loadRaw(NEW, "1"), null);
  assert.equal(await loadRaw(OLD, "1"), null);
});

test("an id that doesn't exist reads every game once, not each time", async () => {
  await Promise.all([1, 2, 3].map(() => loadPlayerGame("1111111111111111111")));
  assert.equal(await loadPlayerGame("2222222222222222222"), null);
  assert.equal(lists, 1);
});

test("long ids in a game's data stay exact, and only those become text", () => {
  const id = "341585283881631744";
  assert.deepEqual(parseBigJson(`{"ids": [${id}, -${id}, 12], "a": ${id}, "b": 1.5e3, "c": 0.1234567890123456789, "d": -7}`), {
    ids: [id, `-${id}`, 12],
    a: id,
    b: 1500,
    c: 0.1234567890123456789,
    d: -7,
  });
  // Inside texts nothing changes, whatever they hold.
  const texts = { [`k ${id}`]: `say "${id}" \\`, end: "\\", quotes: '\\"', next: `\\\\" ${id}, ${id}`, empty: "" };
  assert.deepEqual(parseBigJson(JSON.stringify({ texts, id: 0 }).replace("0}", `${id}}`)), { texts, id });
  assert.equal(parseBigJson(id), id);
  for (const broken of ['{"a": "cut', '{"a": 1', ""]) assert.throws(() => parseBigJson(broken), SyntaxError);
});

test("the Attendance list asks for everything it reads of a game", () => {
  const source = readFileSync(new URL("../src/lib/attendance.ts", import.meta.url), "utf8");
  const between = (from, to) => source.slice(source.indexOf(from), source.indexOf(to));
  const fields = new Set(between("const SUMMARY_FIELDS", "const SUMMARY_COLUMNS").match(/"\w+"/g).map((field) => field.slice(1, -1)));
  const read = between("export function stableId", "export function buildAttendanceGame").matchAll(/\bdata\.(\w+)/g);
  const missing = [...new Set([...read].map((match) => match[1]))].filter((field) => !fields.has(field));
  assert.ok(fields.size > 15);
  assert.deepEqual(missing, []);
});
