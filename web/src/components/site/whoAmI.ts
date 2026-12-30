"use client";

import type { HostStatusResponse } from "@/lib/scheduleTypes";
import type { AuthUser, MeProfile } from "@/lib/types";

/**
 * Who is signed in, and whether they host. The top bar and the page both want
 * to know while a page opens: whoever asks second gets the first one's answer.
 */

export interface Me {
  authenticated: boolean;
  /** One of GameMaster's owners. */
  system_admin?: boolean;
  user?: AuthUser;
  profile?: MeProfile | null;
}

/** An answer is passed on for this long after it came. A page opened later asks anew. */
const SHARE_MS = 2_000;

/** `ask`, but everyone who asks at about the same time shares one answer. A failed one isn't shared any further. */
export function askedOnce<T>(ask: () => Promise<T>): () => Promise<T> {
  let current: { answer: Promise<T>; until: number } | null = null;
  return () => {
    if (current && Date.now() < current.until) return current.answer;
    const mine = { answer: ask(), until: Infinity };
    current = mine;
    mine.answer.then(
      () => (mine.until = Date.now() + SHARE_MS),
      () => (mine.until = 0),
    );
    return mine.answer;
  };
}

/** GET /api/auth/me; null: not signed in. */
export const askMe = askedOnce<Me | null>(async () => {
  const response = await fetch("/api/auth/me", { cache: "no-store" });
  return response.ok ? ((await response.json()) as Me) : null;
});

/** GET /api/schedule/me */
export const askHostStatus = askedOnce<HostStatusResponse>(async () => {
  const response = await fetch("/api/schedule/me", { cache: "no-store" });
  return (await response.json()) as HostStatusResponse;
});
