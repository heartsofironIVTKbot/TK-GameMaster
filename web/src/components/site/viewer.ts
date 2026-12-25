"use client";

import { useEffect, useState } from "react";

/**
 * Who is looking at the site, for the shared menu: logged in or not, their
 * name and avatar, and whether they host or are Host Management. Fetched once
 * per page load and shared by every component that asks.
 */

export interface Viewer {
  loggedIn: boolean;
  name: string | null;
  avatarUrl: string | null;
  isHost: boolean;
  isStaff: boolean;
  /** One of GameMaster's owners: sees every server using it (/system). */
  isSystemAdmin: boolean;
  /** Local preview mode (sample data). */
  demo: boolean;
}

const ANONYMOUS: Viewer = { loggedIn: false, name: null, avatarUrl: null, isHost: false, isStaff: false, isSystemAdmin: false, demo: false };

let pending: Promise<Viewer> | null = null;

async function loadViewer(): Promise<Viewer> {
  const [me, host] = await Promise.all([
    fetch("/api/auth/me", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .catch(() => null) as Promise<{ authenticated?: boolean; system_admin?: boolean; user?: { discord_id: string; username: string; avatar: string | null; ingame_nickname?: string | null } } | null>,
    fetch("/api/schedule/me", { cache: "no-store" })
      .then((response) => response.json())
      .catch(() => null) as Promise<{ status?: string; host?: { discord_id: string; username: string; display_name: string | null; avatar: string | null; is_staff: boolean; demo: boolean } } | null>,
  ]);
  const user = me?.authenticated ? me.user : undefined;
  const hostProfile = host?.status === "ok" ? host.host : undefined;
  const id = user?.discord_id ?? hostProfile?.discord_id ?? null;
  const avatar = user?.avatar ?? hostProfile?.avatar ?? null;
  return {
    loggedIn: Boolean(user || hostProfile),
    name: user?.ingame_nickname || hostProfile?.display_name || user?.username || hostProfile?.username || null,
    avatarUrl: id && avatar ? `https://cdn.discordapp.com/avatars/${id}/${avatar}.png?size=64` : null,
    isHost: Boolean(hostProfile),
    isStaff: Boolean(hostProfile?.is_staff),
    // The preview has no owners list: its sample host sees the page.
    isSystemAdmin: Boolean(me?.system_admin || hostProfile?.demo),
    demo: Boolean(hostProfile?.demo),
  };
}

let mapsAnswer: Promise<boolean> | null = null;

/**
 * Whether the menu lists the Custom maps page. Hosts have it. Anyone else is
 * looked up once, when they open the menu: they may have a Developer role, or
 * host on another server than the one they're on.
 */
export function useMayMakeMaps(viewer: Viewer | null): boolean {
  const [allowed, setAllowed] = useState(false);
  const ask = Boolean(viewer?.loggedIn && !viewer.isHost);
  useEffect(() => {
    if (!ask) return undefined;
    let cancelled = false;
    mapsAnswer ??= fetch("/api/custom-maps/access", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((body: { allowed?: boolean } | null) => body?.allowed === true)
      .catch(() => false);
    void mapsAnswer.then((value) => {
      if (!cancelled) setAllowed(value);
    });
    return () => {
      cancelled = true;
    };
  }, [ask]);
  return Boolean(viewer?.isHost) || allowed;
}

/** The viewer (null while it loads). */
export function useViewer(): Viewer | null {
  const [viewer, setViewer] = useState<Viewer | null>(null);
  useEffect(() => {
    let cancelled = false;
    pending ??= loadViewer().catch(() => ANONYMOUS);
    void pending.then((value) => {
      if (!cancelled) setViewer(value);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return viewer;
}
