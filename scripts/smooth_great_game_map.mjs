/**
 * The Great Game's own world: the Road to 56 map with its borders smoothed.
 *
 * The game's borders are pixel staircases. In the live maps' muted colours they
 * read as borders; in the Great Game's neon team colours every step shows. This
 * rounds them off and drops the points that no longer matter, so the file is
 * also smaller. Neighbours keep sharing one line: the borders are smoothed as a
 * network (every point once, whatever nations meet there), never per nation.
 *
 *   node scripts/smooth_great_game_map.mjs
 *
 * Reads web/public/maps/road_to_56.geojson, writes web/public/maps/greatgame/world-1.geojson.
 * The browser keeps the file for a year: give a changed one a new number
 * (and tell GGMap.tsx).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const at = (path) => fileURLToPath(new URL(`../web/public/${path}`, import.meta.url));
const source = JSON.parse(readFileSync(at("maps/road_to_56.geojson"), "utf8"));

/** Smoothing passes, and how far (map units) a border may move when points are dropped. One game pixel is 0.25. */
const PASSES = 6;
const TOLERANCE = 0.05;

// Every point once, with the points it's connected to.
const ids = new Map();
const xs = [];
const ys = [];
const links = [];
const idOf = ([x, y]) => {
  const key = `${Math.round(x * 100)},${Math.round(y * 100)}`;
  let id = ids.get(key);
  if (id === undefined) {
    id = xs.length;
    ids.set(key, id);
    xs.push(x);
    ys.push(y);
    links.push(new Set());
  }
  return id;
};
const polygonsOf = (geometry) => (geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates);
const rings = source.features.map((feature) =>
  polygonsOf(feature.geometry).map((polygon) =>
    polygon.map((ring) => {
      const out = [];
      for (const point of ring) {
        const id = idOf(point);
        if (out.at(-1) !== id) out.push(id);
      }
      if (out.length > 1 && out[0] === out.at(-1)) out.pop();
      out.forEach((id, i) => {
        const next = out[(i + 1) % out.length];
        if (next === id) return;
        links[id].add(next);
        links[next].add(id);
      });
      return out;
    }),
  ),
);

// Fixed: where three or more borders meet, and the world's own edges (the copies have to join up).
const minX = Math.min(...source.features.flatMap((f) => polygonsOf(f.geometry).flatMap((p) => p.map((r) => Math.min(...r.map((c) => c[0]))))));
const maxX = Math.max(...source.features.flatMap((f) => polygonsOf(f.geometry).flatMap((p) => p.map((r) => Math.max(...r.map((c) => c[0]))))));
const minY = Math.min(...source.features.flatMap((f) => polygonsOf(f.geometry).flatMap((p) => p.map((r) => Math.min(...r.map((c) => c[1]))))));
const maxY = Math.max(...source.features.flatMap((f) => polygonsOf(f.geometry).flatMap((p) => p.map((r) => Math.max(...r.map((c) => c[1]))))));
const fixed = xs.map((x, i) => links[i].size !== 2 || x === minX || x === maxX || ys[i] === minY || ys[i] === maxY);

// Smooth, then push back out by a hair less: islands and capes keep their size.
let px = Float64Array.from(xs);
let py = Float64Array.from(ys);
const ends = links.map((set) => [...set]);
const pass = (amount) => {
  const nx = Float64Array.from(px);
  const ny = Float64Array.from(py);
  for (let i = 0; i < px.length; i++) {
    if (fixed[i]) continue;
    const [a, b] = ends[i];
    nx[i] += amount * ((px[a] + px[b]) / 2 - px[i]);
    ny[i] += amount * ((py[a] + py[b]) / 2 - py[i]);
  }
  px = nx;
  py = ny;
};
for (let i = 0; i < PASSES; i++) {
  pass(0.6);
  pass(-0.62 * 0.95);
  pass(0.5);
}

// Walk every line between two fixed points (or around an island) once and drop what a straight line covers.
const keep = Uint8Array.from(fixed, Number);
const walked = new Set();
const edge = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`);
const thin = (line) => {
  const stack = [[0, line.length - 1]];
  keep[line[0]] = 1;
  keep[line.at(-1)] = 1;
  while (stack.length) {
    const [from, to] = stack.pop();
    const ax = px[line[from]];
    const ay = py[line[from]];
    const dx = px[line[to]] - ax;
    const dy = py[line[to]] - ay;
    const long = Math.hypot(dx, dy);
    let worst = 0;
    let where = -1;
    for (let i = from + 1; i < to; i++) {
      const x = px[line[i]] - ax;
      const y = py[line[i]] - ay;
      const off = long ? Math.abs(x * dy - y * dx) / long : Math.hypot(x, y);
      if (off > worst) [worst, where] = [off, i];
    }
    if (worst > TOLERANCE) {
      keep[line[where]] = 1;
      stack.push([from, where], [where, to]);
    }
  }
};
const walk = (start, next) => {
  const line = [start];
  let [before, here] = [start, next];
  walked.add(edge(before, here));
  while (!fixed[here] && here !== start) {
    line.push(here);
    const [a, b] = ends[here];
    const on = a === before ? b : a;
    walked.add(edge(here, on));
    [before, here] = [here, on];
  }
  line.push(here);
  return line;
};
for (let i = 0; i < xs.length; i++) if (fixed[i]) for (const next of ends[i]) if (!walked.has(edge(i, next))) thin(walk(i, next));
for (let i = 0; i < xs.length; i++) {
  if (fixed[i] || walked.has(edge(i, ends[i][0]))) continue;
  // An island: split it at the point farthest from its first, or a straight line covers all of it.
  const line = walk(i, ends[i][0]);
  let far = 1;
  for (let k = 1; k < line.length - 1; k++) {
    const d = (j) => (px[line[j]] - px[i]) ** 2 + (py[line[j]] - py[i]) ** 2;
    if (d(k) > d(far)) far = k;
  }
  thin(line.slice(0, far + 1));
  thin(line.slice(far));
}

const round = (n) => Math.round(n * 100) / 100;
let before = 0;
let after = 0;
const features = source.features.map((feature, f) => {
  const polygons = rings[f].map((polygon) =>
    polygon.map((ring) => {
      before += ring.length;
      // Never less than a triangle: a tiny island keeps all its points.
      const kept = ring.filter((id) => keep[id]);
      const use = kept.length >= 4 ? kept : ring;
      after += use.length;
      const out = use.map((id) => [round(px[id]), round(py[id])]);
      out.push(out[0]);
      return out;
    }),
  );
  const geometry = feature.geometry.type === "Polygon" ? { type: "Polygon", coordinates: polygons[0] } : { type: "MultiPolygon", coordinates: polygons };
  return { ...feature, geometry };
});
const text = JSON.stringify({ ...source, features });
writeFileSync(at("maps/greatgame/world-1.geojson"), text);
console.log(`${features.length} nations, ${before} points to ${after}, ${(text.length / 1e6).toFixed(2)} MB`);
