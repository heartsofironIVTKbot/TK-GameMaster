// Draws every state's outline from the game's province picture.
//
// Each border is traced once and shared by the two states it separates, so
// neighbors always fit together without gaps. A nation's outline is simply
// the borders that have that nation on one side only, which makes changing a
// state's owner instant: nothing is traced again.

export type Point = readonly [number, number];
export type Ring = Point[];

export class MapPictureError extends Error {}

export interface ProvincePicture {
  width: number;
  height: number;
  /** Province number per pixel, row by row from the top. */
  provinces: Uint16Array;
}

export interface ProvinceDefinition {
  id: number;
  land: boolean;
  /** Its place in map/continent.txt, from 1. 0 is none. */
  continent: number;
}

/** map/definition.csv: `id;red;green;blue;type;coastal;terrain;continent` */
export function readProvinceDefinitions(csv: string): Map<number, ProvinceDefinition> {
  const byColor = new Map<number, ProvinceDefinition>();
  for (const line of csv.split("\n")) {
    const parts = line.split(";");
    if (parts.length < 5) continue;
    const [id, red, green, blue] = parts.slice(0, 4).map(Number);
    if (![id, red, green, blue].every(Number.isInteger) || id <= 0) continue;
    const type = parts[4].trim().toLowerCase();
    byColor.set((red << 16) | (green << 8) | blue, { id, land: type !== "sea" && type !== "lake", continent: Number(parts[7]) || 0 });
  }
  return byColor;
}

/** map/provinces.bmp: every province is one flat color. */
export function readProvincePicture(
  bmp: Uint8Array,
  definitions: ReadonlyMap<number, ProvinceDefinition>,
): ProvincePicture {
  const view = new DataView(bmp.buffer, bmp.byteOffset, bmp.byteLength);
  if (bmp.length < 54 || view.getUint16(0, true) !== 0x4d42) throw new MapPictureError("provinces.bmp is not a BMP picture.");
  const start = view.getUint32(10, true);
  const width = view.getInt32(18, true);
  const signedHeight = view.getInt32(22, true);
  const height = Math.abs(signedHeight);
  const bits = view.getUint16(28, true);
  const compression = view.getUint32(30, true);
  if ((bits !== 24 && bits !== 32) || (compression !== 0 && compression !== 3)) {
    throw new MapPictureError(`provinces.bmp is saved in a format the game does not use (${bits} bit).`);
  }
  const bytesPerPixel = bits / 8;
  const rowSize = Math.ceil((width * bytesPerPixel) / 4) * 4;
  if (width <= 0 || width > 16384 || height > 16384 || start + rowSize * height > bmp.length) {
    throw new MapPictureError("provinces.bmp is cut off or damaged.");
  }
  const byColor = new Uint16Array(1 << 24);
  for (const [color, province] of definitions) byColor[color] = province.id;
  const provinces = new Uint16Array(width * height);
  for (let y = 0; y < height; y++) {
    // BMP rows run from the bottom up unless the height is negative.
    let from = start + rowSize * (signedHeight > 0 ? height - 1 - y : y);
    let to = y * width;
    for (let x = 0; x < width; x++, from += bytesPerPixel) {
      provinces[to++] = byColor[(bmp[from + 2] << 16) | (bmp[from + 1] << 8) | bmp[from]];
    }
  }
  return { width, height, provinces };
}

/** One stretch of border between two states (0 stands for sea). */
export interface Border {
  left: number;
  right: number;
  points: Ring;
  /** Junction numbers at both ends, or -1 for a border that closes on itself. */
  from: number;
  to: number;
  /** Direction it leaves its start in, and arrives at its end in. */
  leaves: number;
  arrives: number;
}

export interface MapShape {
  width: number;
  height: number;
  borders: Border[];
  /** Per junction: which border leaves in each of the 4 directions. Even
   * numbers are border × 2 walked forward, odd numbers walked backward. */
  junctions: Int32Array;
}

const NORTH = 0;
const EAST = 1;
const SOUTH = 2;
const STEP_X = [0, 1, 0, -1];
const STEP_Y = [-1, 0, 1, 0];
const NOTHING = -1;

/** Shorter borders keep every corner; smoothing would swallow tiny islands. */
const MIN_POINTS_TO_SIMPLIFY = 12;
const TOLERANCE = 0.5;

/** Trace every border on the map. `stateOf` maps province number → state. */
export function traceBorders(picture: ProvincePicture, stateOf: Uint16Array): MapShape {
  const { width, height, provinces } = picture;
  // One pixel of sea around the map saves checking the edges everywhere.
  const stride = width + 2;
  const grid = new Uint16Array(stride * (height + 2));
  for (let y = 0; y < height; y++) {
    const from = y * width;
    const to = (y + 1) * stride + 1;
    for (let x = 0; x < width; x++) grid[to + x] = stateOf[provinces[from + x]];
  }

  const corners = width + 1;
  // Bit 1: the border running east from this corner is done; bit 2: south.
  const done = new Uint8Array(corners * (height + 1));
  const junctionAt = new Map<number, number>();
  const outgoing: number[] = [];
  const borders: Border[] = [];

  const exits = (x: number, y: number): number => {
    const at = y * stride + x;
    const [a, b, c, d] = [grid[at], grid[at + 1], grid[at + stride], grid[at + stride + 1]];
    return (a !== b ? 1 : 0) | (b !== d ? 2 : 0) | (c !== d ? 4 : 0) | (a !== c ? 8 : 0);
  };
  const isJunction = (open: number) => open === 15 || open === 7 || open === 11 || open === 13 || open === 14;
  const isDone = (x: number, y: number, direction: number): boolean => {
    if (direction === EAST) return (done[y * corners + x] & 1) !== 0;
    if (direction === SOUTH) return (done[y * corners + x] & 2) !== 0;
    if (direction === NORTH) return (done[(y - 1) * corners + x] & 2) !== 0;
    return (done[y * corners + x - 1] & 1) !== 0;
  };
  const markDone = (x: number, y: number, direction: number): void => {
    if (direction === EAST) done[y * corners + x] |= 1;
    else if (direction === SOUTH) done[y * corners + x] |= 2;
    else if (direction === NORTH) done[(y - 1) * corners + x] |= 2;
    else done[y * corners + x - 1] |= 1;
  };

  const trace = (startX: number, startY: number, first: number, from: number): void => {
    let x = startX;
    let y = startY;
    let direction = first;
    const at = y * stride + x;
    const [a, b, c, d] = [grid[at], grid[at + 1], grid[at + stride], grid[at + stride + 1]];
    const [left, right] = [[a, b], [b, d], [d, c], [c, a]][direction];
    const loop = from < 0;
    const points: [number, number][] = loop ? [] : [[x, y]];
    let to = -1;
    for (;;) {
      markDone(x, y, direction);
      // Cutting through the middle of each pixel side rounds off the stairs.
      points.push([x + STEP_X[direction] / 2, y + STEP_Y[direction] / 2]);
      x += STEP_X[direction];
      y += STEP_Y[direction];
      if (loop && x === startX && y === startY) break;
      const open = exits(x, y);
      if (isJunction(open)) {
        to = junctionAt.get(y * corners + x) ?? -1;
        points.push([x, y]);
        break;
      }
      const back = (direction + 2) % 4;
      direction = [0, 1, 2, 3].find((next) => next !== back && (open & (1 << next)) !== 0) ?? back;
    }
    const index = borders.length;
    borders.push({ left, right, points: loop ? simplifyLoop(points) : simplifyLine(points), from, to, leaves: first, arrives: direction });
    if (!loop) {
      outgoing[from * 4 + first] = index * 2;
      outgoing[to * 4 + ((direction + 2) % 4)] = index * 2 + 1;
    }
  };

  const starts: number[] = [];
  for (let y = 0; y <= height; y++) {
    for (let x = 0; x <= width; x++) {
      if (!isJunction(exits(x, y))) continue;
      junctionAt.set(y * corners + x, starts.length / 2);
      starts.push(x, y);
      outgoing.push(NOTHING, NOTHING, NOTHING, NOTHING);
    }
  }
  for (let junction = 0; junction < starts.length / 2; junction++) {
    const [x, y] = [starts[junction * 2], starts[junction * 2 + 1]];
    const open = exits(x, y);
    for (let direction = 0; direction < 4; direction++) {
      if ((open & (1 << direction)) !== 0 && !isDone(x, y, direction)) trace(x, y, direction, junction);
    }
  }
  // What is left are borders without any junction: islands and enclaves.
  for (let y = 0; y <= height; y++) {
    for (let x = 0; x < width; x++) {
      if ((exits(x, y) & (1 << EAST)) !== 0 && !isDone(x, y, EAST)) trace(x, y, EAST, -1);
    }
  }
  return { width, height, borders, junctions: Int32Array.from(outgoing) };
}

/** Drop points that move the line by less than half a pixel. */
function simplifyLine(points: [number, number][]): Ring {
  const last = points.length - 1;
  const tolerance = points.length < MIN_POINTS_TO_SIMPLIFY ? 1e-9 : TOLERANCE;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[last] = 1;
  const stack = [0, last];
  while (stack.length > 0) {
    const end = stack.pop()!;
    const start = stack.pop()!;
    const [ax, ay] = points[start];
    const dx = points[end][0] - ax;
    const dy = points[end][1] - ay;
    const length = dx * dx + dy * dy;
    let worst = tolerance * tolerance;
    let at = -1;
    for (let i = start + 1; i < end; i++) {
      const px = points[i][0] - ax;
      const py = points[i][1] - ay;
      const along = length > 0 ? Math.max(0, Math.min(1, (px * dx + py * dy) / length)) : 0;
      const [ox, oy] = [px - along * dx, py - along * dy];
      const distance = ox * ox + oy * oy;
      if (distance > worst) {
        worst = distance;
        at = i;
      }
    }
    if (at > 0) {
      keep[at] = 1;
      stack.push(start, at, at, end);
    }
  }
  return points.filter((_, i) => keep[i] === 1);
}

/** The same for a closed loop, split at its two most distant points. */
function simplifyLoop(points: [number, number][]): Ring {
  let far = 0;
  let best = -1;
  for (let i = 1; i < points.length; i++) {
    const distance = (points[i][0] - points[0][0]) ** 2 + (points[i][1] - points[0][1]) ** 2;
    if (distance > best) {
      best = distance;
      far = i;
    }
  }
  const first = simplifyLine(points.slice(0, far + 1));
  const second = simplifyLine([...points.slice(far), points[0]]);
  const ring = [...first, ...second.slice(1)];
  return ring;
}

export interface Area {
  /** Outline first, then holes; every ring ends where it starts. */
  polygons: Ring[][];
}

export function signedArea(ring: Ring): number {
  let total = 0;
  for (let i = 0; i + 1 < ring.length; i++) total += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  return total / 2;
}

function contains(ring: Ring, [px, py]: Point): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** An outline can meet itself at a corner, like a lake touching the coast at
 * one point. Cut there, it becomes clean separate loops. */
function splitWhereTouching(ring: Ring): Ring[] {
  const parts: Ring[] = [];
  const open: Point[] = [];
  const placed = new Map<number, number>();
  // Coordinates are whole or half pixels, so this number is exact.
  const spot = ([x, y]: Point) => y * 2 * 65536 + x * 2;
  for (const point of ring) {
    const key = spot(point);
    const before = placed.get(key);
    if (before === undefined) {
      placed.set(key, open.length);
      open.push(point);
      continue;
    }
    const loop = open.splice(before + 1);
    for (const gone of loop) placed.delete(spot(gone));
    if (loop.length >= 2) parts.push([open[before], ...loop, open[before]]);
  }
  return parts;
}

/** Outline every group of states. `groupOf` maps state → group; group 0 is
 * "not drawn". Use state → itself for single states, state → owner for nations. */
export function outlineGroups(shape: MapShape, groupOf: Uint16Array): Map<number, Area> {
  const { borders, junctions } = shape;
  const rings = new Map<number, Ring[]>();
  const used = new Uint8Array(borders.length * 2);
  const leftOf = (walk: number) => groupOf[walk & 1 ? borders[walk >> 1].right : borders[walk >> 1].left];
  const rightOf = (walk: number) => groupOf[walk & 1 ? borders[walk >> 1].left : borders[walk >> 1].right];

  for (let start = 0; start < used.length; start++) {
    const group = leftOf(start);
    if (used[start] || group === 0 || rightOf(start) === group) continue;
    const ring: Ring = [];
    let walk = start;
    for (;;) {
      used[walk] = 1;
      const border = borders[walk >> 1];
      const forward = (walk & 1) === 0;
      const count = border.points.length;
      for (let i = ring.length > 0 ? 1 : 0; i < count; i++) ring.push(border.points[forward ? i : count - 1 - i]);
      if (border.from < 0) break;
      const junction = forward ? border.to : border.from;
      const heading = forward ? border.arrives : (border.leaves + 2) % 4;
      // Hugging the left keeps areas that only touch at a corner separate.
      let next = NOTHING;
      for (const turn of [3, 0, 1]) {
        const option = junctions[junction * 4 + ((heading + turn) % 4)];
        if (option !== NOTHING && leftOf(option) === group && rightOf(option) !== group) {
          next = option;
          break;
        }
      }
      if (next === NOTHING || next === start) break;
      walk = next;
    }
    const list = rings.get(group);
    const parts = splitWhereTouching(ring);
    if (list) list.push(...parts);
    else rings.set(group, parts);
  }

  const areas = new Map<number, Area>();
  for (const [group, list] of rings) {
    const outer: { ring: Ring; area: number; polygon: Ring[] }[] = [];
    const holes: Ring[] = [];
    for (const ring of list) {
      const area = signedArea(ring);
      // With the land on the left and y pointing down, outlines come out negative.
      if (area < 0) outer.push({ ring, area: -area, polygon: [ring] });
      else holes.push(ring);
    }
    outer.sort((a, b) => a.area - b.area);
    for (const hole of holes) {
      const probe: Point = [(hole[0][0] + hole[1][0]) / 2, (hole[0][1] + hole[1][1]) / 2];
      const size = signedArea(hole);
      outer.find((shell) => shell.area > size && contains(shell.ring, probe))?.polygon.push(hole);
    }
    outer.sort((a, b) => b.area - a.area);
    areas.set(group, { polygons: outer.map((shell) => shell.polygon) });
  }
  return areas;
}

/** Which groups share a border, for telling similar colors apart. */
export function findNeighbors(shape: MapShape, groupOf: Uint16Array): Map<number, Set<number>> {
  const neighbors = new Map<number, Set<number>>();
  const link = (a: number, b: number) => {
    const known = neighbors.get(a);
    if (known) known.add(b);
    else neighbors.set(a, new Set([b]));
  };
  for (const border of shape.borders) {
    const [a, b] = [groupOf[border.left], groupOf[border.right]];
    if (a === b || a === 0 || b === 0) continue;
    link(a, b);
    link(b, a);
  }
  return neighbors;
}

/** The middle of each wanted province, as a pixel that is really inside it. */
export function findProvinceCenters(picture: ProvincePicture, wanted: ReadonlySet<number>): Map<number, Point> {
  const { width, provinces } = picture;
  const sums = new Map([...wanted].map((id) => [id, { x: 0, y: 0, count: 0, best: Infinity, at: 0 }]));
  const isWanted = new Uint8Array(65536);
  for (const id of wanted) isWanted[id] = 1;
  for (let i = 0; i < provinces.length; i++) {
    if (!isWanted[provinces[i]]) continue;
    const sum = sums.get(provinces[i])!;
    sum.x += i % width;
    sum.y += Math.floor(i / width);
    sum.count++;
  }
  for (let i = 0; i < provinces.length; i++) {
    if (!isWanted[provinces[i]]) continue;
    const sum = sums.get(provinces[i])!;
    const distance = ((i % width) - sum.x / sum.count) ** 2 + (Math.floor(i / width) - sum.y / sum.count) ** 2;
    if (distance < sum.best) {
      sum.best = distance;
      sum.at = i;
    }
  }
  const centers = new Map<number, Point>();
  for (const [id, sum] of sums) {
    if (sum.count > 0) centers.set(id, [(sum.at % width) + 0.5, Math.floor(sum.at / width) + 0.5]);
  }
  return centers;
}
