/* eslint-disable @next/next/no-img-element -- small game pictures, already WebP */
import { useRef } from "react";
import type { FocusFilter } from "@/lib/focusTrees/types";
import { LOOK, PANEL } from "./look";

/** The game's own button: dark, or with a gold edge when it is on. */
export function FilterIcon({ src, on }: { src: string | null; on: boolean }) {
  return (
    <span className="flex size-[42px] shrink-0 items-center justify-center" style={{ backgroundImage: `url("${LOOK.filter}")`, backgroundPosition: on ? "-42px 0" : "0 0" }}>
      {src && <img src={src} alt="" className="max-h-7 max-w-7" />}
    </span>
  );
}

interface FocusFiltersProps {
  filters: readonly (FocusFilter & { count: number })[];
  chosen: ReadonlySet<string>;
  picture: (name: string) => string;
  onChange: (chosen: ReadonlySet<string>) => void;
}

/** The game's filters with their icons: light up every focus of a kind. */
export default function FocusFilters({ filters, chosen, picture, onChange }: FocusFiltersProps) {
  const panel = useRef<HTMLDivElement | null>(null);
  const toggle = (id: string) => {
    const next = new Set(chosen);
    if (!next.delete(id)) next.add(id);
    onChange(next);
  };
  return (
    <div ref={panel} id="focus-filters" tabIndex={-1} className="absolute right-2 top-full mt-1 flex max-h-[min(560px,calc(100dvh-9rem))] w-[290px] flex-col p-2.5 text-[13.5px] text-[#e6dfd0] outline-none lg:right-32" style={PANEL}>
      <div className="flex min-h-9 items-center justify-between gap-2 px-1.5">
        <p className="font-semibold text-white">Show only</p>
        {chosen.size > 0 && (
          <button
            type="button"
            onClick={() => {
              onChange(new Set());
              // This button goes away, and the keyboard would with it.
              panel.current?.focus();
            }}
            className="min-h-9 px-1.5 text-[#ffbd00] hover:underline focus-visible:outline-2 focus-visible:outline-[#ffbd00]"
          >
            Clear
          </button>
        )}
      </div>
      <ul className="min-h-0 overflow-y-auto overscroll-contain [scrollbar-color:#5b554b_transparent] [scrollbar-width:thin]">
        {filters.map(({ id, name, icon, count }) => (
          <li key={id}>
            <button
              type="button"
              aria-pressed={chosen.has(id)}
              onClick={() => toggle(id)}
              className={`flex w-full items-center gap-2 px-1 py-0.5 text-left hover:bg-white/8 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#ffbd00] ${chosen.has(id) ? "text-[#ffbd00]" : ""}`}
            >
              <FilterIcon src={icon && picture(icon)} on={chosen.has(id)} />
              <span className="min-w-0 flex-1">{name}</span>
              <span className="pr-1.5 text-[#b0b0b0]">{count}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
