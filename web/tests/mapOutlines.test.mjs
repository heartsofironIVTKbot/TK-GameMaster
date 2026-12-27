import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

/** The nation outlines copy the land's shapes after every zoom, so on each map
 * they have to be connected after the land (React runs effects in this order).
 * The other way round they keep the shape from the zoom before. `next dev`
 * hides it: it connects everything twice. */
for (const file of ["MapViewer.tsx", "NationMap.tsx", "greatgame/GGMap.tsx"]) {
  test(`${file}: the outlines come after the land`, () => {
    const source = readFileSync(new URL(`../src/components/${file}`, import.meta.url), "utf8");
    const land = source.search(/<GeoJSON\b/);
    const outlines = source.search(/<HighlightsBridge\b/);
    assert.ok(land > 0 && outlines > 0, "the map has land and outlines");
    assert.ok(outlines > land, "the outlines are listed after the land");
  });
}
