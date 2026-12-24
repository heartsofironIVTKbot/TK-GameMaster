// Moving and zooming over a focus tree. The camera says where the tree's own
// corner is on the screen and how big it is drawn.
import type { Box } from "./layout.ts";

export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

export interface Size {
  width: number;
  height: number;
}

/** The game goes from 0.2 to life-size; a little closer helps on phones. */
export const ZOOM = { min: 0.2, max: 1.4 };
/** Free space kept around the tree, in screen pixels. */
const MARGIN = 48;

/** What lies over the tree on the right and at the bottom, in screen pixels. */
export interface Cover {
  right: number;
  bottom: number;
}
export const NO_COVER: Cover = { right: 0, bottom: 0 };

const between = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);
export const limitZoom = (zoom: number) => between(zoom, ZOOM.min, ZOOM.max);

/** Along one direction: a tree that fits stands still (`rest`: 0 at the start,
 * 0.5 in the middle), a longer one can go as far as its ends. */
function hold(offset: number, start: number, end: number, room: number, rest: number): number {
  const spare = room - (end - start) - 2 * MARGIN;
  if (spare >= 0) return MARGIN + spare * rest - start;
  return between(offset, room - MARGIN - end, MARGIN - start);
}

/** Keeps the tree on the part of the screen nothing lies over. */
export function keepInside(camera: Camera, tree: Box, screen: Size, cover: Cover = NO_COVER): Camera {
  const zoom = limitZoom(camera.zoom);
  return {
    zoom,
    x: hold(camera.x, tree.left * zoom, tree.right * zoom, screen.width - cover.right, 0.5),
    y: hold(camera.y, tree.top * zoom, tree.bottom * zoom, screen.height - cover.bottom, 0),
  };
}

/** Zooms so that what is under `point` on the screen stays there. */
export function zoomAt(camera: Camera, zoom: number, point: { x: number; y: number }): Camera {
  const next = limitZoom(zoom);
  const factor = next / camera.zoom;
  return { zoom: next, x: point.x - (point.x - camera.x) * factor, y: point.y - (point.y - camera.y) * factor };
}

/** Puts a point of the tree at `at` on the screen: 0.5, 0.5 is the middle. */
export function lookAt(point: { x: number; y: number }, zoom: number, screen: Size, at = { x: 0.5, y: 0.5 }): Camera {
  const next = limitZoom(zoom);
  return { zoom: next, x: screen.width * at.x - point.x * next, y: screen.height * at.y - point.y * next };
}

/** Further away than this the names can't be read. */
const READABLE = 0.5;

/** A box of the tree in the middle of a part of the screen that begins `left`
 * pixels from the edge. One too big for that shows its top around `from`. */
export function fitTo(box: Box, from: { x: number; y: number }, screen: Size, left = 0): Camera {
  const [wide, high] = [box.right - box.left, box.bottom - box.top];
  const zoom = between(Math.min((screen.width - MARGIN) / wide, (screen.height - MARGIN) / high), READABLE, 1);
  const [roomX, roomY] = [screen.width / zoom, screen.height / zoom];
  const x = wide > roomX ? between(from.x, box.left + roomX / 2, box.right - roomX / 2) : (box.left + box.right) / 2;
  const y = high > roomY ? box.top + roomY / 2 - MARGIN / zoom : (box.top + box.bottom) / 2;
  const camera = lookAt({ x, y }, zoom, screen);
  return { ...camera, x: camera.x + left };
}

/** What part of the tree is on the screen. */
export const viewOf = ({ x, y, zoom }: Camera, { width, height }: Size): Box => ({
  left: -x / zoom,
  top: -y / zoom,
  right: (width - x) / zoom,
  bottom: (height - y) / zoom,
});

/** The same in big steps with some to spare, so that what has to be drawn
 * changes now and then instead of with every pixel. */
export function drawnPart(camera: Camera, screen: Size): Box {
  const { left, top, right, bottom } = viewOf(camera, screen);
  // A few fixed sizes: otherwise every moment of a zoom would be another.
  const step = 320 / 2 ** Math.round(Math.log2(camera.zoom));
  const down = (value: number) => Math.floor(value / step - 0.5) * step;
  const up = (value: number) => Math.ceil(value / step + 0.5) * step;
  return { left: down(left), top: down(top), right: up(right), bottom: up(bottom) };
}

export const sameBox = (a: Box | null, b: Box | null) =>
  a === b || (a !== null && b !== null && a.left === b.left && a.top === b.top && a.right === b.right && a.bottom === b.bottom);
