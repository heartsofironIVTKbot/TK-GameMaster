"use client";

import { Star } from "lucide-react";

/** Wanted system UI pieces (docs/wanted-system.md). */

/** A row of stars: filled up to `value`; past 10 it shows "★ 12". */
export function StarRow({ value, size = 14, className = "" }: { value: number; size?: number; className?: string }) {
  if (value > 10) {
    return (
      <span className={`inline-flex items-center gap-1 font-bold text-amber-300 ${className}`}>
        <Star aria-hidden style={{ width: size, height: size }} className="fill-amber-300" strokeWidth={1.5} />
        {value}
      </span>
    );
  }
  return (
    <span className={`inline-flex items-center gap-[1px] ${className}`} aria-label={`${value} stars`} title={`${value} ★`}>
      {Array.from({ length: Math.max(1, value) }, (_, index) => (
        <Star
          key={index}
          aria-hidden
          style={{ width: size, height: size }}
          className={value === 0 ? "text-ink-600" : "fill-amber-300 text-amber-300"}
          strokeWidth={1.5}
        />
      ))}
    </span>
  );
}

/** − value + for a signed change (stars or commends). */
export function DeltaStepper({
  value,
  min,
  max,
  onChange,
  label,
}: {
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  label: string;
}) {
  const clamp = (next: number) => Math.max(min, Math.min(max, next));
  const tone = value > 0 ? "text-emerald-300" : value < 0 ? "text-rose-300" : "text-ink-100";
  return (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        onClick={() => onChange(clamp(value - 1))}
        disabled={value <= min}
        className="gm-cut h-8 w-8 border border-ink-800 bg-ink-800 text-base text-ink-200 [--cut:6px] hover:border-brand-300/50 disabled:opacity-40"
        aria-label={`${label}: less`}
      >
        −
      </button>
      <input
        type="number"
        min={min}
        max={max}
        value={value}
        onChange={(event) => onChange(clamp(Math.trunc(Number(event.target.value)) || 0))}
        className={`gm-cut h-8 w-14 border border-ink-800 bg-ink-900/80 text-center text-sm font-bold [--cut:6px] [color-scheme:dark] focus:border-brand-300/50 focus:outline-none ${tone}`}
        aria-label={label}
      />
      <button
        type="button"
        onClick={() => onChange(clamp(value + 1))}
        disabled={value >= max}
        className="gm-cut h-8 w-8 border border-ink-800 bg-ink-800 text-base text-ink-200 [--cut:6px] hover:border-brand-300/50 disabled:opacity-40"
        aria-label={`${label}: more`}
      >
        +
      </button>
    </div>
  );
}

export const signed = (value: number) => (value > 0 ? `+${value}` : String(value));

/** POST /api/wanted and return {summary} or throw the host-readable error. */
export async function postWanted(body: unknown): Promise<{ summary: string; queued: number }> {
  const response = await fetch("/api/wanted", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await response.json().catch(() => null)) as { summary?: string; queued?: number; error?: string } | null;
  if (!response.ok || !data?.summary) throw new Error(data?.error ?? "Couldn't save that — try again.");
  return { summary: data.summary, queued: data.queued ?? 0 };
}
