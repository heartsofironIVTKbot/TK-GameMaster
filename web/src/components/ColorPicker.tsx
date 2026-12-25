"use client";

import { Check, Pipette, Undo2 } from "lucide-react";
import { inkOn } from "@/components/GroupMark";
import { NATION_COLORS, onMap } from "@/lib/nationColors";

const swatch = "gm-cut relative grid h-8 place-items-center [--cut:6px] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink-100 disabled:opacity-40";

/**
 * The ready colours, shown the way the map draws them. `value` null is the
 * normal colour. `own`: any other colour can be picked too.
 */
export default function ColorPicker({
  label,
  value,
  onChange,
  normal = "Normal colour",
  own = false,
  disabled = false,
}: {
  /** What gets the colour, for screen readers. */
  label: string;
  value: string | null;
  onChange: (hex: string | null) => void;
  /** Names the way back. */
  normal?: string;
  own?: boolean;
  disabled?: boolean;
}) {
  const chosen = value?.toUpperCase() ?? null;
  const ready = NATION_COLORS.some((color) => color.hex === chosen);
  const other = chosen !== null && !ready ? chosen : null;
  return (
    <div role="group" aria-label={label}>
      <div className="grid grid-cols-8 gap-1">
        {NATION_COLORS.map(({ id, name, hex }) => {
          const shown = onMap(hex);
          return (
            <button
              key={id} type="button" title={name} aria-label={name} aria-pressed={chosen === hex} disabled={disabled}
              onClick={() => onChange(hex)}
              className={`${swatch} transition-[filter] hover:brightness-125`} style={{ background: shown, color: inkOn(shown) }}
            >
              {chosen === hex && <Check aria-hidden className="h-4 w-4" strokeWidth={2.5} />}
            </button>
          );
        })}
      </div>
      <div className="mt-1.5 flex gap-1.5">
        <button
          type="button" aria-pressed={value === null} disabled={disabled} onClick={() => onChange(null)}
          className={`gm-btn h-8 flex-1 px-2.5 text-xs [--cut:6px] ${value === null ? "gm-btn-secondary text-ink-100" : "gm-btn-quiet"}`}
        >
          {value === null ? <Check aria-hidden strokeWidth={2} /> : <Undo2 aria-hidden strokeWidth={1.75} />} {normal}
        </button>
        {own && (
          <label
            className={`gm-btn relative h-8 flex-1 cursor-pointer px-2.5 text-xs [--cut:6px] focus-within:outline-2 focus-within:-outline-offset-2 focus-within:outline-ink-100 ${other ? "gm-btn-secondary text-ink-100" : "gm-btn-quiet"}`}
          >
            {other ? <span aria-hidden className="gm-cut h-4 w-4 [--cut:3px]" style={{ background: onMap(other) }} /> : <Pipette aria-hidden strokeWidth={1.75} />} Another colour
            <input
              type="color" aria-label={`Another colour for ${label}`} value={(chosen ?? "#808080").toLowerCase()} disabled={disabled}
              onChange={(event) => onChange(event.target.value.toUpperCase())}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            />
          </label>
        )}
      </div>
    </div>
  );
}
