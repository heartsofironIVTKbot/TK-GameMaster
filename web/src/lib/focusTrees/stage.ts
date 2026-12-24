// Drag, wheel, pinch and glide over a focus tree. It moves the tree's own
// element directly, so React only draws again when other focuses come into
// view.
import { fitTo, keepInside, limitZoom, lookAt, NO_COVER, viewOf, zoomAt, type Camera, type Cover, type Size } from "./camera.ts";
import type { Box } from "./layout.ts";

interface Point {
  x: number;
  y: number;
}

/** Less than this is a click, not a drag. */
const DRAG_FROM = 6;
const GLIDE_MS = 380;
/** How much of the speed is left after a millisecond without a finger. */
const SLOWING = 0.995;
/** One picture at 60 a second. */
const FRAME_MS = 16;

/** For people who asked their system for less motion. */
const standsStill = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export class Stage {
  camera: Camera;
  size: Size;
  private readonly host: HTMLElement;
  private readonly world: HTMLElement;
  private readonly tree: Box;
  private readonly changed: (camera: Camera, size: Size) => void;
  private readonly fingers = new Map<number, Point>();
  private readonly watcher: ResizeObserver;
  private readonly away = new AbortController();
  private frame = 0;
  private dragged = false;
  private speed: Point = { x: 0, y: 0 };
  private lastMove = 0;
  /** The zoom it is on its way to: turning the wheel on adds up. */
  private zooming: { goal: number; point: Point } | null = null;
  /** What lies over the tree, and how much that is in a window of this size. */
  private cover: Cover = NO_COVER;
  private coverIn: (size: Size) => Cover = () => NO_COVER;
  /** Where the glide under way ends: asked again when the window changes. */
  private aim: (() => Camera) | null = null;
  /** Called after the window got another size. */
  resized: (() => void) | null = null;

  constructor(host: HTMLElement, world: HTMLElement, tree: Box, start: (size: Size) => Camera, changed: (camera: Camera, size: Size) => void) {
    this.host = host;
    this.world = world;
    this.tree = tree;
    this.changed = changed;
    this.size = { width: host.clientWidth, height: host.clientHeight };
    this.camera = start(this.size);
    this.set(this.camera);
    const { signal } = this.away;
    host.addEventListener("pointerdown", this.down, { signal });
    host.addEventListener("pointermove", this.move, { signal });
    host.addEventListener("pointerup", this.up, { signal });
    host.addEventListener("pointercancel", this.up, { signal });
    host.addEventListener("lostpointercapture", this.up, { signal });
    host.addEventListener("wheel", this.wheel, { signal, passive: false });
    // Letting go after a drag is not a click on the focus under the pointer.
    host.addEventListener("click", this.click, { signal, capture: true });
    this.watcher = new ResizeObserver(() => {
      const size = { width: host.clientWidth, height: host.clientHeight };
      if (!size.width || !size.height || (size.width === this.size.width && size.height === this.size.height)) return;
      // What was in the middle stays in the middle.
      const { x, y, zoom } = this.camera;
      const middle = { x: (this.middle.x - x) / zoom, y: (this.middle.y - y) / zoom };
      this.size = size;
      this.cover = this.coverIn(size);
      this.set(this.at(middle, zoom));
      if (this.aim) this.glideTo(this.aim);
      this.resized?.();
    });
    this.watcher.observe(host);
  }

  destroy() {
    this.stop();
    this.away.abort();
    this.watcher.disconnect();
  }

  get dragging() {
    return this.dragged && this.fingers.size > 0;
  }

  panBy(x: number, y: number) {
    this.stop();
    this.set({ ...this.camera, x: this.camera.x + x, y: this.camera.y + y });
  }

  /** Something lies over the tree now, or no longer. What it may hide can
   * then be moved out from under it. */
  setCover(coverIn: (size: Size) => Cover) {
    const { right, bottom } = this.cover;
    this.coverIn = coverIn;
    this.cover = coverIn(this.size);
    if (right === this.cover.right && bottom === this.cover.bottom) return;
    // A glide or zoom under way goes on, to an end that fits.
    const end = this.zooming ? zoomAt(this.camera, this.zooming.goal, this.zooming.point) : this.camera;
    this.glideTo(this.aim ?? (() => this.inside(end)));
  }

  /** Closer or further, around a point on the screen (the middle otherwise). */
  zoomBy(factor: number, point: Point = this.middle) {
    const goal = limitZoom((this.zooming?.goal ?? this.camera.zoom) * factor);
    if (standsStill()) {
      this.stop();
      this.set(zoomAt(this.camera, goal, point));
      return;
    }
    // One that is under way goes on: starting over with every small step of a
    // wheel would never get anywhere.
    if (!this.zooming) {
      this.run((ms) => {
        const { goal: end, point: around } = this.zooming!;
        const left = Math.log(end / this.camera.zoom);
        const done = Math.abs(left) < 0.002;
        this.set(zoomAt(this.camera, done ? end : this.camera.zoom * Math.exp(left * (1 - Math.exp(-ms / 55))), around));
        return !done;
      });
    }
    this.zooming = { goal, point };
  }

  /** Moves a point of the tree to the middle. */
  goTo(point: Point, { zoom = this.camera.zoom, jump = false }: { zoom?: number; jump?: boolean } = {}) {
    this.glideTo(() => this.inside(this.at(point, zoom)), jump);
  }

  /** Shows a part of the tree: all of it when that stays readable, otherwise
   * where it begins. `left`: screen pixels something lies over on that side. */
  show(box: Box, from: Point, left = 0) {
    this.glideTo(() => {
      const [wide, high] = [this.size.width - this.cover.right - left, this.size.height - this.cover.bottom];
      return this.inside(fitTo(box, from, { width: wide, height: high }, left));
    });
  }

  private glideTo(aim: () => Camera, jump = false) {
    const [from, to] = [this.camera, aim()];
    const there = from.x === to.x && from.y === to.y && from.zoom === to.zoom;
    if (jump || there || standsStill()) {
      this.stop();
      this.set(to);
      return;
    }
    let passed = 0;
    this.run((ms) => {
      passed = Math.min(passed + ms / GLIDE_MS, 1);
      const part = 1 - (1 - passed) ** 3;
      const between = (a: number, b: number) => a + (b - a) * part;
      // Not kept inside on the way: where it comes from may be outside now
      // that something else lies over the tree, and it would jump.
      this.put({ x: between(from.x, to.x), y: between(from.y, to.y), zoom: between(from.zoom, to.zoom) });
      return passed < 1;
    });
    this.aim = aim;
  }

  /** Whether all of a box is on the screen, with nothing over it. */
  sees(box: Box): boolean {
    const { left, top, right, bottom } = viewOf(this.camera, { width: this.size.width - this.cover.right, height: this.size.height - this.cover.bottom });
    return box.left >= left && box.top >= top && box.right <= right && box.bottom <= bottom;
  }

  /** The middle of the part nothing lies over. */
  private get middle(): Point {
    return { x: (this.size.width - this.cover.right) / 2, y: (this.size.height - this.cover.bottom) / 2 };
  }

  /** The camera that has a point of the tree in that middle. */
  private at(point: Point, zoom: number): Camera {
    const { x, y } = this.middle;
    return lookAt(point, zoom, this.size, { x: x / this.size.width, y: y / this.size.height });
  }

  private inside(camera: Camera): Camera {
    return keepInside(camera, this.tree, this.size, this.cover);
  }

  private set(camera: Camera) {
    this.put(this.inside(camera));
  }

  private put(camera: Camera) {
    this.camera = camera;
    const { x, y, zoom } = camera;
    this.world.style.transform = `translate(${x}px, ${y}px) scale(${zoom})`;
    // Lines stay visible from far away.
    this.world.style.setProperty("--line", String(Math.max(2, 1.1 / zoom)));
    this.changed(this.camera, this.size);
  }

  /** Runs `step` every frame until it returns false. */
  private run(step: (ms: number) => boolean) {
    this.stop();
    let before: number | null = null;
    const next = (now: number) => {
      // The first picture's time can lie before the moment that asked for it.
      const more = step(before === null ? FRAME_MS : Math.min(Math.max(now - before, 0), 50));
      before = now;
      if (more) this.frame = requestAnimationFrame(next);
      else this.stop();
    };
    this.frame = requestAnimationFrame(next);
  }

  private stop() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.zooming = null;
    this.aim = null;
  }

  private place(event: MouseEvent): Point {
    const { left, top } = this.host.getBoundingClientRect();
    return { x: event.clientX - left, y: event.clientY - top };
  }

  private readonly down = (event: PointerEvent) => {
    if (event.button > 1) return;
    // The middle button would start the browser's own scrolling.
    if (event.button === 1) event.preventDefault();
    const gliding = this.aim !== null;
    this.stop();
    if (gliding) this.set(this.camera);
    if (this.fingers.size === 0) this.dragged = false;
    this.speed = { x: 0, y: 0 };
    this.lastMove = event.timeStamp;
    this.fingers.set(event.pointerId, this.place(event));
  };

  private readonly move = (event: PointerEvent) => {
    const from = this.fingers.get(event.pointerId);
    if (!from) return;
    // Let go of outside the window, where nobody told us.
    if (event.pointerType === "mouse" && event.buttons === 0) return this.up(event);
    const to = this.place(event);
    const [dx, dy] = [to.x - from.x, to.y - from.y];
    const other = [...this.fingers].find(([id]) => id !== event.pointerId)?.[1];
    if (!this.dragged) {
      if (!other && Math.hypot(dx, dy) < DRAG_FROM) return;
      this.dragged = true;
      this.host.dataset.dragging = "";
    }
    if (!this.host.hasPointerCapture(event.pointerId)) this.host.setPointerCapture(event.pointerId);
    this.fingers.set(event.pointerId, to);
    if (other) {
      const middle = (a: Point) => ({ x: (a.x + other.x) / 2, y: (a.y + other.y) / 2 });
      const apart = (a: Point) => Math.max(Math.hypot(a.x - other.x, a.y - other.y), 1);
      const [before, after] = [middle(from), middle(to)];
      const moved = { ...this.camera, x: this.camera.x + after.x - before.x, y: this.camera.y + after.y - before.y };
      this.set(zoomAt(moved, (moved.zoom * apart(to)) / apart(from), after));
      return;
    }
    const ms = Math.max(event.timeStamp - this.lastMove, 1);
    this.lastMove = event.timeStamp;
    this.speed = { x: this.speed.x * 0.6 + (dx / ms) * 0.4, y: this.speed.y * 0.6 + (dy / ms) * 0.4 };
    this.set({ ...this.camera, x: this.camera.x + dx, y: this.camera.y + dy });
  };

  private readonly up = (event: PointerEvent) => {
    if (!this.fingers.delete(event.pointerId) || this.fingers.size > 0) return;
    delete this.host.dataset.dragging;
    // A finger's swing carries on for a moment.
    const { x, y } = this.speed;
    const swings = event.type === "pointerup" && event.pointerType === "touch" && event.timeStamp - this.lastMove < 60 && Math.hypot(x, y) > 0.2;
    if (!this.dragged || !swings || standsStill()) return;
    this.run((ms) => {
      this.set({ ...this.camera, x: this.camera.x + this.speed.x * ms, y: this.camera.y + this.speed.y * ms });
      const left = SLOWING ** ms;
      this.speed = { x: this.speed.x * left, y: this.speed.y * left };
      return Math.hypot(this.speed.x, this.speed.y) > 0.02;
    });
  };

  private readonly click = (event: MouseEvent) => {
    // A click from the keyboard has no pointer behind it.
    if (!this.dragged || event.detail === 0) return;
    this.dragged = false;
    event.preventDefault();
    event.stopPropagation();
  };

  private readonly wheel = (event: WheelEvent) => {
    event.preventDefault();
    // Lines and pages instead of pixels on some mice; a pinch on a touchpad
    // comes as small steps with Ctrl. A mouse's own steps are big ones.
    const pixels = event.deltaY * (event.deltaMode === 1 ? 33 : event.deltaMode === 2 ? 400 : 1);
    if (event.ctrlKey && Math.abs(pixels) < 50) {
      this.stop();
      this.set(zoomAt(this.camera, this.camera.zoom * Math.exp(-pixels * 0.01), this.place(event)));
      return;
    }
    this.zoomBy(Math.exp(-pixels * 0.0016), this.place(event));
  };
}
