/* eslint-disable @next/next/no-img-element -- small game pictures, already WebP */
import { Check } from "lucide-react";
import { memo } from "react";
import { cornerOf, ICON, NAME, PLATE } from "@/lib/focusTrees/layout";
import type { FocusEntry } from "@/lib/focusTrees/types";
import { stateOf } from "./FocusFacts";
import { LOOK } from "./look";

/** The button covers the icon and the plate, not the empty space around. */
const TOP = -24;
const HEIGHT = PLATE.y + PLATE.height - TOP;

export const focusElementId = (id: string) => `focus-${id}`;

interface FocusNodeProps {
  focus: FocusEntry;
  plate: string | null;
  icon: string | null;
  overlay: string | null;
  /** While searching: found, or not. */
  found: boolean | null;
  /** Of those found, the one it is at. */
  current: boolean;
  selected: boolean;
  /** One of those the player is putting together. */
  picked: boolean;
  /** The one the Tab key stops at. */
  inTabOrder: boolean;
}

const SAYS = { done: "completed", open: "can be started", closed: "not available yet" };

function FocusNode({ focus, plate, icon, overlay, found, current, selected, picked, inTabOrder }: FocusNodeProps) {
  const { x, y } = cornerOf(focus);
  const long = focus.name.length > 36;
  return (
    <button
      type="button"
      id={focusElementId(focus.id)}
      data-focus={focus.id}
      tabIndex={inTabOrder ? 0 : -1}
      aria-label={`${focus.name}, ${SAYS[stateOf(focus)]}`}
      aria-pressed={selected || picked}
      className={`group/focus absolute cursor-pointer select-none outline-none transition-opacity duration-150 ${found === false ? "opacity-25" : ""}`}
      style={{ left: x + PLATE.x, top: y + TOP, width: PLATE.width, height: HEIGHT }}
    >
      {found && <img src={LOOK.glow} alt="" draggable={false} className="pointer-events-none absolute max-w-none" style={{ left: 12, top: -16, width: 141, height: 115 }} />}
      {plate && (
        <img
          src={plate}
          alt=""
          draggable={false}
          className={`absolute left-0 max-w-none group-hover/focus:brightness-125 group-focus-visible/focus:brightness-150 ${selected ? "brightness-150 drop-shadow-[0_0_5px_#ffbd00]" : ""}`}
          style={{ top: PLATE.y - TOP, width: PLATE.width, height: PLATE.height }}
        />
      )}
      {icon && (
        <img
          src={icon}
          alt=""
          draggable={false}
          decoding="async"
          className="absolute max-w-none -translate-x-1/2 -translate-y-1/2 group-hover/focus:brightness-110"
          style={{ left: ICON.x - PLATE.x, top: ICON.y - TOP }}
        />
      )}
      {overlay && <img src={overlay} alt="" draggable={false} className="absolute max-w-none" style={{ left: -9 - PLATE.x, top: -28 - TOP }} />}
      <span
        className={`absolute line-clamp-2 -translate-x-1/2 -translate-y-1/2 text-balance text-center font-bold text-[#f3ecdc] [text-shadow:0_1px_2px_#000,0_0_2px_#000] ${long ? "text-[11.5px] leading-[12px]" : "text-[13px] leading-[14px]"}`}
        style={{ left: NAME.x - PLATE.x, top: NAME.y - TOP, width: NAME.width }}
      >
        {focus.name}
      </span>
      {picked && (
        <span className="pointer-events-none absolute right-6 top-0 flex size-7 items-center justify-center rounded-full bg-[#ffbd00] shadow-[0_0_0_2px_#1d1a18]">
          <Check aria-hidden strokeWidth={4} className="size-4 text-[#1d1a18]" />
        </span>
      )}
      <span aria-hidden className={`pointer-events-none absolute inset-x-1 bottom-0 h-0.5 bg-[#ffbd00] ${current ? "" : "hidden group-focus-visible/focus:block"}`} />
    </button>
  );
}

export default memo(FocusNode);
