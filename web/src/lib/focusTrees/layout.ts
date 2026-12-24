// Where everything in a focus tree goes, in the game's own measures
// (interface/nationalfocusview.gui). One unit is one pixel at full size.
import type { FocusEntry } from "./types.ts";

/** From one focus to the next, across and down. */
export const STEP = { x: 96, y: 130 };
/** Of the plate with the name on it, from the focus's own corner. */
export const PLATE = { x: 5, y: 40, width: 164, height: 50 };
/** The middle of the icon. */
export const ICON = { x: 87, y: 20 };
/** The middle of the name. */
export const NAME = { x: 88, y: 68, width: 147 };
/** All a focus can cover, icon and plate: for what is in view. */
export const REACH = { left: -10, top: -48, right: 180, bottom: 96 };
/** Lines leave a focus here and turn a little lower. */
const LINE = { x: 86, from: 64, turn: 104, to: 10 };

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export const cornerOf = ({ x, y }: { x: number; y: number }) => ({ x: x * STEP.x, y: y * STEP.y });

export const boxOf = (focus: { x: number; y: number }): Box => {
  const { x, y } = cornerOf(focus);
  return { left: x + REACH.left, top: y + REACH.top, right: x + REACH.right, bottom: y + REACH.bottom };
};

export const touches = (a: Box, b: Box) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

/** Around the whole tree. */
export function boundsOf(focuses: readonly { x: number; y: number }[]): Box {
  const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (const focus of focuses) {
    const own = boxOf(focus);
    box.left = Math.min(box.left, own.left);
    box.top = Math.min(box.top, own.top);
    box.right = Math.max(box.right, own.right);
    box.bottom = Math.max(box.bottom, own.bottom);
  }
  return focuses.length ? box : { left: 0, top: 0, right: 0, bottom: 0 };
}

export interface Line extends Box {
  /** From this focus to that one. */
  from: string;
  to: string;
  /** For an SVG path. */
  path: string;
  /** One of several that would do: drawn as dots. */
  either: boolean;
  /** What it comes from is finished. */
  met: boolean;
}

/** The lines from every focus to those that need it: down, across just below
 * it, and down again right above the next. */
export function linesOf(focuses: readonly FocusEntry[]): Line[] {
  const byId = new Map(focuses.map((focus) => [focus.id, focus]));
  const lines: Line[] = [];
  for (const focus of focuses) {
    const end = cornerOf(focus);
    for (const group of focus.needs) {
      for (const id of group) {
        const before = byId.get(id);
        if (!before) continue;
        const start = cornerOf(before);
        const [x1, y1, x2, y2] = [start.x + LINE.x, start.y + LINE.from, end.x + LINE.x, end.y + LINE.to];
        const turn = start.y + LINE.turn;
        lines.push({
          from: id,
          to: focus.id,
          path: x1 === x2 ? `M${x1} ${y1}V${y2}` : `M${x1} ${y1}V${turn}H${x2}V${y2}`,
          either: group.length > 1,
          met: before.done === true,
          left: Math.min(x1, x2) - 2,
          right: Math.max(x1, x2) + 2,
          top: Math.min(y1, y2) - 2,
          bottom: Math.max(turn, y2) + 2,
        });
      }
    }
  }
  return lines;
}

/** Two focuses of which only one can be taken: arrows at both ends, a mark in
 * the middle, and the line in between where there is room for one. */
export interface Rivals extends Box {
  id: string;
  /** The two focuses, left and right. */
  sides: [string, string];
  /** For an SVG path; may be empty. */
  path: string;
  /** Where the three pictures go. */
  from: { x: number; y: number };
  mark: { x: number; y: number };
  to: { x: number; y: number };
}

const RIVALS_Y = 70;
/** Half a picture, and the free space the game leaves around one. */
const ARROW = { half: 12, gap: 24 };
const MARK_GAP = 15;

export function rivalsOf(focuses: readonly FocusEntry[]): Rivals[] {
  const byId = new Map(focuses.map((focus) => [focus.id, focus]));
  const found = new Map<string, Rivals>();
  for (const focus of focuses) {
    for (const rival of focus.excludes) {
      const other = byId.get(rival);
      if (!other || other.x === focus.x) continue;
      const [a, b] = focus.x < other.x ? [focus, other] : [other, focus];
      const [left, right] = [cornerOf(a), cornerOf(b)];
      const [x1, x2, y1, y2] = [left.x + PLATE.x + PLATE.width - 2, right.x + PLATE.x + 2, left.y + RIVALS_Y, right.y + RIVALS_Y];
      const middle = (x1 + x2) / 2;
      // Above each other there is no room for a line between them.
      if (x2 <= x1) continue;
      const across = (y: number, from: number, to: number) => (to - from > 2 ? `M${from} ${y}H${to}` : "");
      const id = `${a.id} ${b.id}`;
      found.set(id, {
        id,
        sides: [a.id, b.id],
        path: y1 === y2
          ? across(y1, x1 + ARROW.gap, middle - MARK_GAP) + across(y1, middle + MARK_GAP, x2 - ARROW.gap)
          : `M${Math.min(x1 + ARROW.gap, middle)} ${y1}H${middle}V${y2}H${Math.max(x2 - ARROW.gap, middle)}`,
        from: { x: x1 + ARROW.half, y: y1 },
        mark: { x: middle, y: (y1 + y2) / 2 },
        to: { x: x2 - ARROW.half, y: y2 },
        left: x1, right: x2, top: Math.min(y1, y2) - 16, bottom: Math.max(y1, y2) + 16,
      });
    }
  }
  return [...found.values()];
}

export type Direction = "left" | "right" | "up" | "down";

/** The closest focus that way, for the arrow keys. */
export function nextTo(focuses: readonly FocusEntry[], from: { x: number; y: number }, way: Direction): FocusEntry | null {
  let best: FocusEntry | null = null;
  let shortest = Infinity;
  for (const focus of focuses) {
    const [dx, dy] = [focus.x - from.x, focus.y - from.y];
    const [ahead, aside] = way === "left" ? [-dx, dy] : way === "right" ? [dx, dy] : way === "up" ? [-dy, dx] : [dy, dx];
    if (ahead <= 0) continue;
    // Staying in the row or column counts for more than being close.
    const distance = ahead + Math.abs(aside) * (way === "left" || way === "right" ? 12 : 1);
    if (distance < shortest) [best, shortest] = [focus, distance];
  }
  return best;
}
