// One at a time per game (src/lib/turns.ts).
import assert from "node:assert/strict";
import test from "node:test";
import { TurnTooLate, Turns } from "../src/lib/turns.ts";

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test("one at a time, in the order they came, and other games don't wait", async () => {
  const turns = new Turns(5000);
  const seen = [];
  let busy = 0;
  const work = (name) => async () => {
    busy += 1;
    assert.equal(busy, 1);
    await pause(5);
    busy -= 1;
    seen.push(name);
  };
  const line = ["a", "b", "c", "d"].map((name) => turns.take("game", work(name)));
  await turns.take("other game", async () => assert.deepEqual(seen, []));
  await Promise.all(line);
  assert.deepEqual(seen, ["a", "b", "c", "d"]);
});

test("one that fails doesn't stop the next one", async () => {
  const turns = new Turns(5000);
  const first = turns.take("game", async () => {
    throw new Error("no");
  });
  const second = turns.take("game", async () => "yes");
  await assert.rejects(first, /no/);
  assert.equal(await second, "yes");
});

test("who waits too long is told so, and nobody jumps the line because of it", async () => {
  const turns = new Turns(30);
  let inside = false;
  const slow = turns.take("game", async () => {
    inside = true;
    await pause(100);
    inside = false;
    return "slow";
  });
  const late = assert.rejects(turns.take("game", async () => assert.fail("its time was up")), TurnTooLate);
  await pause(80);
  const next = turns.take("game", async () => {
    assert.equal(inside, false);
    return "next";
  });
  await late;
  assert.equal(await next, "next");
  assert.equal(await slow, "slow");
  assert.equal(await turns.take("game", async () => "after"), "after");
});
