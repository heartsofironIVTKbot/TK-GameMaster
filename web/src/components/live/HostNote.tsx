"use client";

import { MessageSquareText } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { noteTimes } from "@/lib/plainNote";

/** The note the host wrote for the announcement, on top of the players' list. */
export default function HostNote({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  const line = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    const element = line.current;
    if (!element || open) return undefined;
    // Also when the list was folded away at first and has no size yet.
    const watch = new ResizeObserver(() => setLong(element.scrollHeight > element.clientHeight + 2));
    watch.observe(element);
    return () => watch.disconnect();
  }, [text, open]);
  return (
    <section aria-label="Note from the host" className="gm-cut mt-2.5 flex gap-2.5 bg-ink-900 px-3 py-2.5 [--cut:9px]">
      <MessageSquareText aria-hidden className="mt-px h-4 w-4 shrink-0 text-brand-400" strokeWidth={1.75} />
      <div className="min-w-0 flex-1 text-[13px] leading-snug text-ink-200">
        <p ref={line} className={`whitespace-pre-line break-words ${open ? "roster-scroll max-h-[40vh] overflow-y-auto" : "line-clamp-3"}`}>
          {noteTimes(text)}
        </p>
        {(long || open) && (
          <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="mt-1 text-xs font-semibold text-ink-400 hover:text-ink-100">
            {open ? "Show less" : "Show all"}
          </button>
        )}
      </div>
    </section>
  );
}
