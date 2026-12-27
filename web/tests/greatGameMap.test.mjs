import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

const file = (path) => new URL(`../public/maps/${path}`, import.meta.url);
const read = (path) => JSON.parse(readFileSync(file(path), "utf8"));

/** Every nation's box, by tag: [left, bottom, right, top]. */
function boxes(world) {
  const found = new Map();
  for (const { properties, geometry } of world.features) {
    const tag = properties.tag ?? properties.TAG ?? properties.id;
    const box = found.get(tag) ?? [Infinity, Infinity, -Infinity, -Infinity];
    for (const [x, y] of geometry.coordinates.flat(geometry.type === "MultiPolygon" ? 2 : 1)) {
      box[0] = Math.min(box[0], x);
      box[1] = Math.min(box[1], y);
      box[2] = Math.max(box[2], x);
      box[3] = Math.max(box[3], y);
    }
    found.set(tag, box);
  }
  return found;
}

test("the Great Game's smoothed map has the same nations in the same places as Road to 56", () => {
  const real = boxes(read("road_to_56.geojson"));
  const smooth = boxes(read("greatgame/world-1.geojson"));
  assert.ok(real.size > 50);
  assert.deepEqual([...smooth.keys()].sort(), [...real.keys()].sort());
  for (const [tag, box] of real) {
    box.forEach((edge, i) => assert.ok(Math.abs(edge - smooth.get(tag)[i]) <= 6, `${tag} moved by ${Math.abs(edge - smooth.get(tag)[i]).toFixed(1)}`));
  }
});

test("every step of the draft has its film and its picture", () => {
  const source = readFileSync(new URL("../src/components/greatgame/front/GGDraftFilm.tsx", import.meta.url), "utf8");
  const names = JSON.parse(source.match(/const FILMS = (\[[^\]]+\])/)[1]);
  assert.equal(names.length, 8);
  for (const name of names) for (const kind of ["mp4", "webp"]) assert.ok(existsSync(file(`greatgame/draft/${name}-1.${kind}`)), `${name}.${kind}`);
});
