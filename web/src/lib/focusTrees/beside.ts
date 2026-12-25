// Where the description of a clicked focus goes: right next to it, as in the
// game, and along with it when the tree is moved.
import type { Camera, Cover, Size } from "./camera.ts";
import { cornerOf, PLATE } from "./layout.ts";

/** How wide the description is. */
export const DETAILS_WIDTH = 400;
/** Between it and the focus, and from it to the edge. */
const GAP = 8;
/** The icon stands out above the plate. */
const ICON_TOP = -24;
/** So much of the focus's height it stays next to at least. */
const HELD = 40;

/** From here on there is room on one side of every focus. */
const ROOMY = 2 * (DETAILS_WIDTH + 2 * GAP) + PLATE.width;
/** What to keep free of the tree while a description is open. */
export const roomBeside = ({ width }: Size): Cover => ({ right: width < ROOMY ? DETAILS_WIDTH + 2 * GAP : 0, bottom: 0 });

const between = (value: number, low: number, high: number) => Math.max(Math.min(value, high), low);

/** The corner of a box of this size next to a focus: on its right, or on its
 * left when only that has room. It stays on the screen as long as its focus
 * does, and leaves with it. */
export function besideFocus(focus: { x: number; y: number }, { x, y, zoom }: Camera, box: Size, screen: Size): { x: number; y: number } {
  const corner = cornerOf(focus);
  const left = (corner.x + PLATE.x) * zoom + x;
  const right = left + PLATE.width * zoom;
  const top = (corner.y + ICON_TOP) * zoom + y;
  const bottom = (corner.y + PLATE.y + PLATE.height) * zoom + y;
  const [onRight, onLeft, last] = [right + GAP, left - GAP - box.width, screen.width - GAP - box.width];
  const across = onRight <= last ? onRight : onLeft >= GAP ? onLeft : Math.max(last, GAP);
  const inside = between(top, GAP, Math.max(screen.height - GAP - box.height, GAP));
  const held = Math.min(HELD, (bottom - top) / 2);
  return { x: across, y: between(inside, top + held - box.height, bottom - held) };
}
