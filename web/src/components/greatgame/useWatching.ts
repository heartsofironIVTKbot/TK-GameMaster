"use client";

import { useEffect, useState } from "react";
import { PING_MS } from "@/lib/greatGame/watching";

/** This page's made-up id: a reload is a new page, the old one drops out by itself. */
let page: string | null = null;
const pageId = () => (page ??= crypto.randomUUID?.() ?? `page-${Math.random().toString(36).slice(2)}${Date.now()}`);

/** How many people have this event's map open, counting this one; null until known. A page nobody looks at doesn't count. */
export function useWatching(slug: string, on: boolean): number | null {
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    if (!on) return undefined;
    let gone = false;
    let last = 0;
    const ping = () => {
      if (document.hidden) return;
      last = Date.now();
      fetch(`/api/greatgame/${slug}/viewers`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ page: pageId() }) })
        .then((response) => (response.ok ? (response.json() as Promise<{ count: number }>) : null))
        .then((body) => {
          if (body && !gone) setCount(body.count);
        })
        .catch(() => undefined); // The next one tries again.
    };
    const back = () => {
      if (Date.now() - last >= PING_MS) ping();
    };
    ping();
    const timer = window.setInterval(ping, PING_MS);
    document.addEventListener("visibilitychange", back);
    return () => {
      gone = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", back);
    };
  }, [slug, on]);
  return count;
}
