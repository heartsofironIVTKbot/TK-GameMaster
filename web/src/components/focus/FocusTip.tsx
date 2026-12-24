import { useLayoutEffect, useRef } from "react";
import { plainText } from "@/lib/focusTrees/text";
import type { FocusEntry } from "@/lib/focusTrees/types";
import { Abandoned, Effects, Part, Requirements, type Neighbors } from "./FocusFacts";
import { focusElementId } from "./FocusNode";
import { PANEL } from "./look";

/** From the focus and from the edges. */
const GAP = 10;
/** Lines of one part that fit. */
const MOST = 14;

interface FocusTipProps extends Omit<Neighbors, "onGo"> {
  focus: FocusEntry;
  /** What the game's filters call this kind of focus. */
  kinds: readonly string[];
}

/** The box next to a focus the mouse is on, put together like the game's. */
export default function FocusTip({ focus, kinds, ...neighbors }: FocusTipProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    // The box is placed in what holds the tree, frame and all.
    const [tip, host, at] = [ref.current, ref.current?.offsetParent?.getBoundingClientRect(), document.getElementById(focusElementId(focus.id))?.getBoundingClientRect()];
    if (!tip || !host || !at) return;
    const { offsetWidth: width, offsetHeight: height } = tip;
    const [right, left] = [at.right - host.left + GAP, at.left - host.left - width - GAP];
    const inside = (value: number, size: number, room: number) => Math.max(Math.min(value, room - size - GAP), GAP);
    let [x, y] = [right, inside(at.top - host.top, height, host.height)];
    if (right + width + GAP > host.width) x = left;
    if (x < GAP) {
      // No room on either side: below the focus, or else above it.
      x = inside(at.left - host.left, width, host.width);
      const below = at.bottom - host.top + GAP;
      const above = at.top - host.top - height - GAP;
      y = inside(below + height + GAP <= host.height || above < GAP ? below : above, height, host.height);
    }
    tip.style.transform = `translate(${x}px, ${y}px)`;
  }, [focus]);
  return (
    <div ref={ref} aria-hidden className="pointer-events-none absolute left-0 top-0 z-30 max-h-[calc(100%-20px)] w-[360px] space-y-2 overflow-hidden p-4 text-[13px] leading-[1.35] text-[#efe9dc]" style={PANEL}>
      <div>
        <p className="text-[15px] font-bold text-[#ffbd00]">{plainText(focus.name)}</p>
        <p>
          Completion time: <span className="text-[#ffbd00]">{focus.days}</span> {focus.days === 1 ? "day" : "days"}
        </p>
      </div>
      <Requirements focus={focus} most={MOST} {...neighbors} />
      <Part title="Effect:">
        <Effects focus={focus} most={MOST} />
      </Part>
      <Abandoned focus={focus} most={MOST} />
      <div className="border-t border-dashed border-white/25 pt-1.5">
        {kinds.length > 0 && <p>Filters: {kinds.join(", ")}</p>}
        <p className="text-[#6fdc78]">Click for details</p>
      </div>
    </div>
  );
}
