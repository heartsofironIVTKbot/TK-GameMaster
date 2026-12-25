"use client";

/** Small pieces the Custom maps page is built from. */

import { CircleAlert, CircleCheck, X, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Spinner } from "@/components/schedule/ui";
import { placeholderFlag } from "@/data/scenarioData";
import type { Pictures } from "./pictures";
import type { Message, Work } from "./useMapMaker";

interface PickButtonProps {
  id: string;
  label: string;
  icon: LucideIcon;
  folder?: boolean;
  disabled: boolean;
  /** Tells what is being waited for while the folder window is open. */
  onWait: (work: Work | null) => void;
  onPick: (files: FileList) => void;
  /** Copied on the way: pasted into the window, it leads straight there. */
  copies?: string;
  className?: string;
}

/** Opens the browser's own window to pick a save or a folder. */
export function PickButton({ id, label, icon: Icon, folder = false, disabled, onWait, onPick, copies, className = "gm-btn-secondary" }: PickButtonProps) {
  const input = useRef<HTMLInputElement>(null);
  /** Whether the folder window is open or its answer still on the way. */
  const asking = useRef(false);
  const choose = async () => {
    const element = input.current;
    if (!element) return;
    // The same folder can be picked again after a mistake.
    element.value = "";
    // Before the window opens: a page behind another window may not copy.
    if (copies) await Promise.race([navigator.clipboard?.writeText(copies).catch(() => {}), new Promise((resolve) => setTimeout(resolve, 400))]);
    if (folder) {
      asking.current = true;
      onWait({ text: copies ? "The folder's address is copied. Paste it into the window and press Enter" : "Waiting for you to pick a folder" });
      // The page only hears about the folder once the browser has listed all
      // of it. The window closing is the first sign that this has begun.
      const closed = () => {
        if (asking.current) onWait({ text: "The browser is listing the files. Big folders take up to a minute" });
      };
      window.addEventListener("focus", closed, { once: true });
    }
    element.click();
  };
  useEffect(() => {
    const element = input.current;
    const cancel = () => {
      asking.current = false;
      onWait(null);
    };
    element?.addEventListener("cancel", cancel);
    return () => element?.removeEventListener("cancel", cancel);
  }, [onWait]);
  return (
    <>
      <button type="button" className={`gm-btn ${className}`} disabled={disabled} onClick={() => void choose()}>
        <Icon aria-hidden strokeWidth={1.75} /> {label}
      </button>
      <input
        ref={input} id={id} type="file" className="hidden" multiple={folder} accept={folder ? undefined : ".hoi4"} tabIndex={-1}
        {...((folder ? { webkitdirectory: "" } : {}) as Record<string, string>)}
        onChange={(event) => {
          asking.current = false;
          if (event.target.files?.length) onPick(event.target.files);
          else onWait(null);
        }}
      />
    </>
  );
}

/** A folder on the host's PC. Pasted into the folder window's address bar it
 * jumps straight there. */
export function PathRow({ label, path }: { label: string; path: string }) {
  const [copied, setCopied] = useState(false);
  /** Some browsers don't let a page copy: then the path is there to copy by hand. */
  const [refused, setRefused] = useState(false);
  useEffect(() => {
    if (!copied) return undefined;
    const timer = window.setTimeout(() => setCopied(false), 2500);
    return () => window.clearTimeout(timer);
  }, [copied]);
  return (
    <div className="gm-cut flex items-center gap-2 bg-ink-950 py-1.5 pl-3 pr-1.5 [--cut:7px]">
      <div className="min-w-0 flex-1">
        <p className="text-[12.5px] font-semibold text-ink-200">{label}</p>
        {/* The end of a path says the most, so the start is what gets cut off. */}
        <p className={refused ? "select-all break-all text-[11.5px] text-ink-300" : "truncate text-left text-[11.5px] text-ink-500 [direction:rtl]"} title={path}>
          <bdi>{path}</bdi>
        </p>
      </div>
      {!refused && (
        <button
          type="button" className="gm-btn gm-btn-secondary h-7 shrink-0 px-2.5 text-[11.5px] [--cut:6px]" aria-label={`Copy the path: ${label}`}
          onClick={() => void navigator.clipboard.writeText(path).then(() => setCopied(true), () => setRefused(true))}
        >
          {copied ? "Copied" : "Copy"}
        </button>
      )}
    </div>
  );
}

/** One of a few ways to go on, with a line on what it means. */
export function ChoiceCard({ icon: Icon, title, text, active, disabled, onClick }: { icon: LucideIcon; title: string; text: ReactNode; active: boolean; disabled: boolean; onClick: () => void }) {
  return (
    <button
      type="button" role="radio" aria-checked={active} disabled={disabled} onClick={onClick}
      className={`gm-plate flex w-full items-start gap-3 p-3.5 text-left transition-colors [--cut:12px] focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-ink-100 disabled:opacity-60 ${
        active ? "bg-brand-950/60 [--line:var(--color-brand-400)]" : "hover:[--line:var(--color-ink-600)]"
      }`}
    >
      <Icon aria-hidden className={`mt-0.5 h-5 w-5 shrink-0 ${active ? "text-brand-400" : "text-ink-400"}`} strokeWidth={1.75} />
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-ink-100">{title}</span>
        <span className="mt-0.5 block text-[12.5px] text-ink-400">{text}</span>
      </span>
    </button>
  );
}

export function Switch({ on, label, disabled, onChange }: { on: boolean; label: string; disabled?: boolean; onChange: (on: boolean) => void }) {
  return (
    <button
      type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}
      className={`relative h-5 w-9 shrink-0 rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-100 disabled:cursor-not-allowed disabled:opacity-40 ${on ? "bg-brand-600 hover:bg-brand-500" : "bg-ink-700 hover:bg-ink-600"}`}
    >
      <span className={`absolute left-0.5 top-0.5 h-4 w-4 rounded-full transition-transform ${on ? "translate-x-4 bg-brand-50" : "bg-ink-300"}`} />
    </button>
  );
}

/** On or off, in the row of a nation. */
export function MajorButton({ on, name, onChange }: { on: boolean; name: string; onChange: (on: boolean) => void }) {
  return (
    <button
      type="button" aria-pressed={on} aria-label={`${name} is a major`} onClick={() => onChange(!on)}
      className={`gm-cut h-6 shrink-0 px-2 text-[11.5px] font-semibold transition-colors [--cut:5px] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink-100 ${
        on ? "bg-sky-900 text-sky-100 hover:bg-sky-800" : "bg-ink-800 text-ink-500 hover:text-ink-200"
      }`}
    >
      Major
    </button>
  );
}

/** What the page is busy with, with a bar once it is known how much is left. */
export function WorkBar({ work, className = "" }: { work: Work; className?: string }) {
  const known = work.total !== undefined && work.total > 0;
  const share = known ? Math.min(1, (work.done ?? 0) / (work.total as number)) : 0;
  return (
    <div className={className}>
      <p className="flex items-center gap-2.5 text-sm font-semibold text-ink-100">
        <Spinner className="h-4 w-4 shrink-0 text-brand-400" />
        <span className="min-w-0 flex-1">{work.text}…</span>
        {known && (work.total as number) > 10 && (
          <span className="shrink-0 text-xs font-normal tabular-nums text-ink-400">
            {(work.done ?? 0).toLocaleString("en")} of {(work.total as number).toLocaleString("en")}
          </span>
        )}
      </p>
      <div className="mt-2.5 h-1.5 overflow-hidden bg-ink-800">
        <div
          className={`h-full origin-left bg-brand-400 ${known ? "transition-transform duration-500" : "gm-work-unknown"}`}
          style={known ? { transform: `scaleX(${Math.max(0.03, share)})` } : undefined}
        />
      </div>
    </div>
  );
}

export function MessageStrip({ message, onClose }: { message: Message; onClose: () => void }) {
  const good = message.tone === "good";
  const Icon = good ? CircleCheck : CircleAlert;
  return (
    <div className={`gm-cut flex items-start gap-2.5 py-2 pl-3 pr-1.5 text-[12.5px] [--cut:8px] ${good ? "bg-emerald-950/70 text-emerald-100" : "bg-rose-950/70 text-rose-100"}`}>
      <Icon aria-hidden className={`mt-0.5 h-4 w-4 shrink-0 ${good ? "text-emerald-300" : "text-rose-300"}`} strokeWidth={1.75} />
      <p className="min-w-0 flex-1 break-words py-px">{message.text}</p>
      <button type="button" aria-label="Close this message" onClick={onClose} className="shrink-0 p-1 opacity-70 hover:opacity-100">
        <X aria-hidden className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

/** Something to know before going on. */
export function Note({ tone, icon: Icon, children, id }: { tone: "warning" | "info"; icon: LucideIcon; children: ReactNode; id?: string }) {
  const look = tone === "warning" ? "bg-yellow-950/50 text-yellow-100 shadow-[inset_3px_0_0_var(--color-yellow-300)]" : "bg-sky-950/60 text-ink-300 shadow-[inset_3px_0_0_var(--color-sky-300)]";
  return (
    <div id={id} className={`gm-cut flex gap-2.5 px-3 py-2.5 text-[12.5px] [--cut:10px] ${look}`}>
      <Icon aria-hidden className={`mt-px h-4 w-4 shrink-0 ${tone === "warning" ? "text-yellow-300" : "text-sky-300"}`} strokeWidth={1.75} />
      <div className="min-w-0 flex-1 space-y-1.5">{children}</div>
    </div>
  );
}

/** A nation's flag out of the mod files, fetched once it scrolls into view. */
export function ShelfFlag({ shelf, path, tag, className = "h-5 w-8" }: { shelf: Pictures; path: string | null; tag: string; className?: string }) {
  const box = useRef<HTMLSpanElement>(null);
  const [found, setFound] = useState<{ path: string; url: string | null } | null>(null);
  useEffect(() => {
    if (!path || !box.current) return undefined;
    let gone = false;
    const watch = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      watch.disconnect();
      void shelf.get(path, 96).then((url) => {
        if (!gone) setFound({ path, url });
      });
    });
    watch.observe(box.current);
    return () => {
      gone = true;
      watch.disconnect();
    };
  }, [shelf, path]);
  const arrived = found !== null && found.path === path;
  // Nations without a flag get the same stand-in as on the live map.
  const url = !path || (arrived && !found.url) ? placeholderFlag(tag) : arrived ? found.url : null;
  return (
    <span ref={box} className={`block shrink-0 overflow-hidden bg-ink-800 ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element -- made in this tab, nothing to optimize */}
      {url && <img src={url} alt="" className="h-full w-full object-cover" />}
    </span>
  );
}
