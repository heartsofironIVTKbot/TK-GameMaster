"use client";

import { Check, Undo2 } from "lucide-react";
import { useState, type KeyboardEvent, type PointerEvent } from "react";
import { colorName, hexToHsv, hsvToHex, looksReserved, readHex, type Hsv } from "@/lib/nationColors";

const share = (value: number) => Math.max(0, Math.min(1, value));
/** How far an arrow key goes in the square. */
const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };

/**
 * Any colour: a square for strength and brightness, the rainbow below it, and
 * a box for its code. `value` null is the normal colour.
 */
export default function ColorPicker({
  label,
  value,
  onChange,
  normal = "Normal colour",
  used = [],
  start = "#4C7BA8",
  water = false,
  disabled = false,
}: {
  /** What gets the colour, for screen readers. */
  label: string;
  value: string | null;
  onChange: (hex: string | null) => void;
  /** Names the way back. */
  normal?: string;
  /** Colours picked before, to use them again. */
  used?: readonly string[];
  /** Where the square starts while there is only the normal colour. */
  start?: string;
  /** For the water, not for nations. */
  water?: boolean;
  /** While a pick would be ignored. */
  disabled?: boolean;
}) {
  // Kept here too: a hex code forgets the hue of grey and black.
  const [hsv, setHsv] = useState<Hsv>(() => hexToHsv(value ?? start));
  const [typed, setTyped] = useState<string | null>(null);
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    if (value && value !== hsvToHex(hsv)) setHsv(hexToHsv(value));
  }

  const pick = (next: Hsv) => {
    setHsv(next);
    setTyped(null);
    onChange(hsvToHex(next));
  };
  const pickHex = (hex: string) => {
    setHsv(hexToHsv(hex));
    onChange(hex);
  };
  const pickAt = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    pick({ h: hsv.h, s: share((event.clientX - box.left) / box.width), v: share(1 - (event.clientY - box.top) / box.height) });
  };
  const pickByKey = (event: KeyboardEvent) => {
    const step = ARROWS[event.key];
    if (!step || disabled) return;
    event.preventDefault();
    const size = event.shiftKey ? 0.1 : 0.02;
    pick({ h: hsv.h, s: share(hsv.s + step[0] * size), v: share(hsv.v + step[1] * size) });
  };
  const shown = value ?? hsvToHex(hsv);
  return (
    <div role="group" aria-label={label} className={`space-y-2 ${disabled ? "opacity-50" : ""}`}>
      <div
        role="slider" tabIndex={disabled ? -1 : 0} aria-disabled={disabled} aria-label="Strength and brightness" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(hsv.s * 100)}
        aria-valuetext={value ? `${colorName(value)}, ${value}` : normal}
        onKeyDown={pickByKey}
        onPointerDown={(event) => {
          if (event.button !== 0 || disabled) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          pickAt(event);
        }}
        onPointerMove={(event) => !disabled && event.currentTarget.hasPointerCapture(event.pointerId) && pickAt(event)}
        className="group relative h-32 w-full cursor-crosshair touch-none select-none outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-100"
      >
        <span
          aria-hidden className="gm-cut absolute inset-0 [--cut:8px]"
          style={{ background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, transparent), ${hsvToHex({ h: hsv.h, s: 1, v: 1 })}` }}
        />
        <span
          aria-hidden className={`pointer-events-none absolute h-4 w-4 -translate-x-1/2 translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1.5px_rgb(0_0_0/0.7)] ${value ? "" : "opacity-50"}`}
          style={{ left: `${hsv.s * 100}%`, bottom: `${hsv.v * 100}%`, background: value ?? "transparent" }}
        />
      </div>
      <input
        type="range" disabled={disabled} min={0} max={359} value={Math.round(hsv.h) % 360} aria-label="Hue" className="gm-hue"
        // White, grey and black have no hue: moving the slider makes them one.
        onChange={(event) => pick({ h: Number(event.target.value), s: hsv.s < 0.05 ? 0.6 : hsv.s, v: hsv.v < 0.05 ? 0.6 : hsv.v })}
      />
      <div className="flex items-center gap-1.5">
        <span aria-hidden className="gm-cut h-9 w-9 shrink-0 [--cut:6px]" style={{ background: shown, opacity: value ? 1 : 0.4 }} />
        <input
          type="text" disabled={disabled} aria-label="Colour code" placeholder="#RRGGBB" spellCheck={false} autoComplete="off" maxLength={20} value={typed ?? value ?? ""}
          onChange={(event) => {
            const code = event.target.value.trim();
            setTyped(code);
            // A short code may still become a long one: see onBlur.
            const hex = code.replace("#", "").length === 6 && readHex(code);
            if (hex) pickHex(hex);
          }}
          onBlur={() => {
            const hex = typed === null ? null : readHex(typed);
            if (hex && hex !== value) pickHex(hex);
            setTyped(null);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
            if (event.key !== "Escape" || typed === null) return;
            // Only the half-typed code goes, not the panel around it.
            event.stopPropagation();
            setTyped(null);
          }}
          className="gm-input w-[92px] shrink-0 px-2.5 font-mono text-xs uppercase [--cut:6px] placeholder:normal-case"
        />
        <button
          type="button" disabled={disabled} aria-pressed={value === null} onClick={() => onChange(null)}
          className={`gm-btn h-9 min-w-0 flex-1 px-2 text-xs [--cut:6px] ${value === null ? "gm-btn-secondary text-ink-100" : "gm-btn-quiet"}`}
        >
          {value === null ? <Check aria-hidden strokeWidth={2} /> : <Undo2 aria-hidden strokeWidth={1.75} />} {normal}
        </button>
      </div>
      {used.length > 0 && (
        <div className="flex flex-wrap items-center gap-1">
          <span className="mr-1 text-[11.5px] text-ink-400">Used here</span>
          {used.map((hex) => (
            <button
              key={hex} type="button" disabled={disabled} title={`${colorName(hex)}, ${hex}`} aria-label={`${colorName(hex)}, ${hex}`} aria-pressed={hex === value} onClick={() => pickHex(hex)}
              className={`gm-cut h-6 w-6 [--cut:5px] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink-100 ${hex === value ? "shadow-[inset_0_0_0_2px_#fff]" : "hover:brightness-125"}`}
              style={{ background: hex }}
            />
          ))}
        </div>
      )}
      {!water && value && looksReserved(value) && <p role="status" className="text-xs text-yellow-200">Reserved nations turn almost this grey, so players may think it is taken.</p>}
    </div>
  );
}
