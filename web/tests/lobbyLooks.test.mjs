// Run from web\:  node --test tests/lobbyLooks.test.mjs
// The live map takes colours and icons from the game's preset, and the note
// from the game (lib/lobbySnapshot.ts). The database is a stand-in (2026-12-26).
import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";

const db = {
  asked: [],
  game: null,
  preset: null,
  down: false,
  async query(sql) {
    db.asked.push(sql);
    if (/FROM games WHERE/.test(sql)) return [[db.game]];
    if (/FROM game_presets/.test(sql)) {
      if (db.down) throw new Error("too many connections");
      return [db.preset ? [db.preset] : []];
    }
    return [[]];
  },
};
globalThis.__lobbyLooksDb = db;
const root = new URL("../src/", import.meta.url).href;
register(
  `data:text/javascript,${encodeURIComponent(`
import { existsSync, readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { fileURLToPath } from "node:url";
const stub = (code) => ({ url: "data:text/javascript," + encodeURIComponent(code), shortCircuit: true });
export async function resolve(specifier, context, next) {
  if (specifier === "@/lib/db") return stub("export const getPool = () => globalThis.__lobbyLooksDb; export class DatabaseConfigError extends Error {}");
  if (/^next\\/\\w+$/.test(specifier)) return next(specifier + ".js", context);
  if (specifier.startsWith("@/")) {
    const url = ${JSON.stringify(root)} + specifier.slice(2);
    for (const end of ["", ".ts", ".tsx", "/index.ts"]) if (/\\.[a-z]+$/.test(url + end) && existsSync(fileURLToPath(url + end))) return next(url + end, end || /ts$/.test(url) ? context : { ...context, importAttributes: { type: "json" } });
  }
  return next(specifier, context);
}
export async function load(url, context, next) {
  // Some of the site's files use TypeScript that has to be rewritten, not just taken out.
  if (/^file:.*\\/src\\/.*\\.tsx?$/.test(url)) return { format: "module", shortCircuit: true, source: stripTypeScriptTypes(readFileSync(fileURLToPath(url), "utf8"), { mode: "transform" }) };
  return next(url, url.endsWith(".json") ? { ...context, importAttributes: { type: "json" } } : context);
}`)}`,
);
const { lobbySnapshot } = await import("../src/lib/lobbySnapshot.ts");

const ID = "ab".repeat(16);
const GUILD = "1434977277115891725";
const layout = [{ name: "Axis", tiers: [{ label: "Leaders", nations: ["Germany"] }, { label: null, nations: ["Hungary"] }] }, { name: "Allies", tiers: [{ label: null, nations: ["France"] }] }];
const game = (data) => ({ thread_id: "1", guild_id: GUILD, mode: "Roleplay", status: "open", game_started: 0, host_id: "2", thread_name: "Game", co_hosts_raw: null, game_data: JSON.stringify({ preset_id: ID, nation_layout: layout, ...data }) });
const preset = (data, more) => ({
  guild_id: GUILD, shared: 0, ...more,
  data: JSON.stringify({ layout: [{ id: "a", name: "axis", enabled: true, builtin: false, color: "#30437E", icon: "swords", tiers: [{ label: null, nations: ["Germany"] }] }], nation_locks: [], major_lock_level: "Trusted", minor_lock_level: "All Users", ...data }),
});
let build = 0;
/** Every look on the map asks again: another server, so nothing is remembered. */
async function seen(gameData, row, guild = GUILD) {
  db.game = { ...game(gameData), guild_id: guild };
  db.preset = row;
  return (await lobbySnapshot("1", `v${build++}`)).game;
}

test("groups keep what the game was scheduled with, and look like the preset", async () => {
  const shown = await seen({ description: "**Bring** mods" }, preset({ colors: { Hungary: "#D3BC8C" }, water: "#1b3a5c" }));
  assert.deepEqual(shown.nation_layout, [{ ...layout[0], color: "#30437E", icon: "swords" }, layout[1]]);
  assert.deepEqual(shown.nation_colors, { Hungary: "#D3BC8C" });
  assert.equal(shown.water, "#1B3A5C");
  assert.equal(shown.note, "Bring mods");
  assert.deepEqual(db.asked.filter((sql) => sql.includes("game_presets")).map((sql) => sql.split(" ")[0]), ["SELECT"], "the live map never waits for table checks");
});

test("a renamed group keeps its colour in the game", async () => {
  const row = preset({}, { guild_id: "10" });
  const shown = await seen({}, { ...row, data: row.data.replace('"axis"', '"The Axis powers"').replace('["Germany"]', '["Germany","Hungary"]') }, "10");
  assert.deepEqual(shown.nation_layout, [{ ...layout[0], color: "#30437E", icon: "swords" }, layout[1]], "under the name players know");
});

test("a database that doesn't answer leaves the colours as they were", async () => {
  const now = Date.now;
  Date.now = () => now() + 60_000;
  db.down = true;
  const log = console.error;
  console.error = () => {};
  try {
    const shown = await seen({}, null);
    assert.equal(shown.nation_layout[0].color, "#30437E");
    assert.equal(shown.note, null);
  } finally {
    [db.down, console.error, Date.now] = [false, log, now];
  }
});

test("no colours: no preset, a deleted or another server's own one, a custom map", async () => {
  for (const [why, gameData, row, guild] of [
    ["deleted", {}, null, "11"],
    ["another server's own", {}, preset({}, { guild_id: "99" }), "12"],
    ["no preset", { preset_id: null }, preset({}, { guild_id: "13" }), "13"],
    ["a custom map", { custom_map: { id: ID } }, preset({ water: "#1B3A5C" }, { guild_id: "14" }), "14"],
  ]) {
    const shown = await seen(gameData, row, guild);
    assert.deepEqual(shown.nation_layout, layout, why);
    assert.equal(shown.nation_colors, null, why);
    assert.equal(shown.water, null, why);
  }
  const shared = await seen({}, preset({}, { guild_id: "99", shared: 1 }), "15");
  assert.equal(shared.nation_layout[0].color, "#30437E", "a shared one from another server counts");
});

test("a preset with only another water has looks too", async () => {
  db.game = null;
  const row = preset({ water: "#1B3A5C" }, { guild_id: "16" });
  const shown = await seen({ nation_layout: null }, { ...row, data: row.data.replace('"color":"#30437E","icon":"swords",', "") }, "16");
  assert.deepEqual([shown.nation_layout, shown.water], [null, "#1B3A5C"]);
});
