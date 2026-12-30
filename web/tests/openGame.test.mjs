// Which game /map opens, and in what order it lists them (src/lib/openGame.ts).
import assert from "node:assert/strict";
import test from "node:test";
import { gameToOpen, inOrder, justPosted } from "../src/lib/openGame.ts";

const now = 1_798_000_000;
const game = (thread_id, start_timestamp = now + 3600, game_started = 0) => ({ thread_id, start_timestamp, game_started });

test("the link's game opens, also between others", () => {
  assert.equal(gameToOpen([game("1"), game("2"), game("3")], "2").game.thread_id, "2");
});

test("a link to a game that is over never opens another one", () => {
  assert.deepEqual(gameToOpen([game("1")], "9"), { choose: "over" });
  assert.deepEqual(gameToOpen([], "9"), { choose: "over" });
});

test("without a link only the only game opens", () => {
  assert.equal(gameToOpen([game("1")], null).game.thread_id, "1");
  assert.deepEqual(gameToOpen([game("1"), game("2")], null), { choose: "several" });
  assert.deepEqual(gameToOpen([], null), { choose: "none" });
});

test("running games come first, then the next ones, then those without a time or too late", () => {
  const list = [game("late", now - 7200), game("friday", now + 90_000), game("no time", null), game("running", now - 1800, 1), game("tonight", now + 600)];
  assert.deepEqual(inOrder(list, now).map((entry) => entry.thread_id), ["running", "tonight", "friday", "no time", "late"]);
  assert.equal(list[0].thread_id, "late");
});

test("a link to a game that was announced a moment ago is waited for, an old one isn't", () => {
  // A Discord id made at this time (milliseconds since 2015, then 22 bits).
  const idAt = (ms) => String((BigInt(ms) - 1_420_070_400_000n) << 22n);
  const nowMs = now * 1000;
  assert.equal(justPosted(idAt(nowMs - 4_000), nowMs), true);
  // The viewer's clock is a bit behind.
  assert.equal(justPosted(idAt(nowMs + 60_000), nowMs), true);
  assert.equal(justPosted(idAt(nowMs - 10 * 60_000), nowMs), false);
  assert.equal(justPosted("not an id", nowMs), false);
  assert.equal(justPosted("1", nowMs), false);
});
