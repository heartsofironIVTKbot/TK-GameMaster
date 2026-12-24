import { useEffect, useImperativeHandle, useRef, type PointerEvent, type Ref } from "react";
import { viewOf, type Camera, type Size } from "@/lib/focusTrees/camera";
import { boxOf, STEP, type Box } from "@/lib/focusTrees/layout";
import type { FocusEntry } from "@/lib/focusTrees/types";
import { stateOf } from "./FocusFacts";
import { PANEL } from "./look";

export interface MiniMapHandle {
  /** Moves the frame that shows what is on the screen. */
  follow: (camera: Camera, size: Size) => void;
}

interface MiniMapProps {
  focuses: readonly FocusEntry[];
  tree: Box;
  found: ReadonlySet<string> | null;
  onGo: (point: { x: number; y: number }) => void;
  ref: Ref<MiniMapHandle>;
}

const MOST = { width: 230, height: 120 };
const COLORS = { done: "#e0a63a", open: "#9fb4e8", closed: "#6d675d" };

/** The whole tree in the corner, as the game has it: click to go there. */
export default function MiniMap({ focuses, tree, found, onGo, ref }: MiniMapProps) {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const frame = useRef<HTMLDivElement | null>(null);
  const [wide, high] = [tree.right - tree.left, tree.bottom - tree.top];
  const scale = Math.min(MOST.width / wide, MOST.height / high);
  const [width, height] = [Math.round(wide * scale), Math.round(high * scale)];

  useImperativeHandle(ref, () => ({
    follow(camera, size) {
      const view = viewOf(camera, size);
      const [left, top] = [Math.max((view.left - tree.left) * scale, 0), Math.max((view.top - tree.top) * scale, 0)];
      const [right, bottom] = [Math.min((view.right - tree.left) * scale, width), Math.min((view.bottom - tree.top) * scale, height)];
      if (frame.current) Object.assign(frame.current.style, { transform: `translate(${left}px, ${top}px)`, width: `${right - left}px`, height: `${bottom - top}px` });
    },
  }));

  useEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (!context) return;
    const sharp = Math.min(window.devicePixelRatio || 1, 2);
    context.canvas.width = width * sharp;
    context.canvas.height = height * sharp;
    context.scale(sharp, sharp);
    const [w, h] = [Math.max(STEP.x * 1.5 * scale, 2), Math.max(STEP.y * 0.5 * scale, 1.6)];
    for (const focus of focuses) {
      const box = boxOf(focus);
      const seen = !found || found.has(focus.id);
      context.globalAlpha = seen ? 1 : 0.35;
      context.fillStyle = found && seen ? "#ffbd00" : COLORS[stateOf(focus)];
      context.fillRect(((box.left + box.right) / 2 - tree.left) * scale - w / 2, ((box.top + box.bottom) / 2 - tree.top) * scale - h / 2, w, h);
    }
  }, [focuses, found, tree, scale, width, height]);

  const go = (event: PointerEvent<HTMLDivElement>) => {
    if (event.buttons !== 1) return;
    const { left, top } = event.currentTarget.getBoundingClientRect();
    onGo({ x: tree.left + (event.clientX - left) / scale, y: tree.top + (event.clientY - top) / scale });
  };
  return (
    <div aria-hidden className="absolute bottom-7 right-7 z-10 hidden p-2 sm:block" style={PANEL}>
      <div
        className="relative cursor-pointer touch-none"
        style={{ width, height }}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          go(event);
        }}
        onPointerMove={go}
      >
        <canvas ref={canvas} className="block" style={{ width, height }} />
        <div ref={frame} className="pointer-events-none absolute left-0 top-0 border border-white/80 bg-white/10" />
      </div>
    </div>
  );
}
