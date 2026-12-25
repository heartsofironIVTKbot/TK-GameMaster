"use client";

import { Crown, X, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

/** Shared pieces of the preset editor (cut-plate look, docs/branding.md). */

/** One block of a step: a green line icon, a title, an optional note and a corner slot. */
export function Section({
  icon: Icon,
  title,
  subtitle,
  right,
  children,
}: {
  icon: LucideIcon;
  title: ReactNode;
  subtitle?: ReactNode;
  right?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="gm-cut bg-ink-900 p-3.5 [--cut:10px]">
      <div className="mb-3 flex items-start gap-2.5">
        <Icon aria-hidden className="mt-0.5 h-[17px] w-[17px] shrink-0 text-brand-400" strokeWidth={1.75} />
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-ink-100">{title}</h3>
          {subtitle && <p className="mt-0.5 text-xs text-ink-400">{subtitle}</p>}
        </div>
        {right}
      </div>
      {children}
    </section>
  );
}

/** A small count in a section's corner. */
export function Count({ children, tone = "ink" }: { children: ReactNode; tone?: "ink" | "rose" | "mint" }) {
  const color = tone === "rose" ? "bg-rose-950 text-rose-300" : tone === "mint" ? "bg-emerald-950 text-emerald-300" : "bg-ink-800 text-ink-300";
  return <span className={`gm-cut shrink-0 px-2 py-0.5 text-[11px] font-semibold [--cut:4px] ${color}`}>{children}</span>;
}

/** A nation with its flag. `onRemove` adds the × that takes it out. */
export function NationChip({
  name,
  flag,
  major = false,
  tone = "ink",
  onRemove,
  removeLabel,
  disabled = false,
}: {
  name: string;
  flag: string | null;
  major?: boolean;
  tone?: "ink" | "rose";
  onRemove?: () => void;
  removeLabel?: string;
  disabled?: boolean;
}) {
  return (
    <span
      className={`gm-cut inline-flex h-6 max-w-full items-center gap-1.5 pl-[5px] text-xs [--cut:5px] ${onRemove ? "pr-0.5" : "pr-2"} ${
        tone === "rose" ? "bg-rose-950 text-rose-100" : "bg-ink-950 text-ink-100"
      }`}
    >
      <Flag src={flag} />
      {major && <Crown aria-label="Major" className="h-3 w-3 shrink-0 text-yellow-300" strokeWidth={2} />}
      <span className="truncate">{name}</span>
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          disabled={disabled}
          className="grid h-5 w-5 shrink-0 place-items-center text-ink-400 hover:text-ink-100 disabled:opacity-40"
          aria-label={removeLabel ?? `Take ${name} out`}
        >
          <X aria-hidden className="h-3 w-3" strokeWidth={2} />
        </button>
      )}
    </span>
  );
}

/** A nation's flag (scraped game files), or a grey plate when the map doesn't draw it. */
export function Flag({ src }: { src: string | null }) {
  if (!src) return <i aria-hidden className="h-3 w-[18px] shrink-0 bg-ink-700" />;
  return (
    // Static scraped flag files, like the reservation list.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" className="h-3 w-[18px] shrink-0 object-cover outline outline-1 outline-white/10" />
  );
}
