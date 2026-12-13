"use client";

import Link from "next/link";
import { ChevronDown, Crosshair } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { canonicalName } from "@/data/nationCategories";
import type { WantedBoard } from "@/lib/wantedTypes";
import { StarRow } from "./parts";

/**
 * The map's Most Wanted panel (docs/wanted-system.md): every reserved
 * nation of a Wanted game, highest rating first, with its bounty and what's
 * left of it. Refreshes every 30 seconds.
 */

const REFRESH_MS = 30_000;
/** After a failed load. Spread out, so a full lobby doesn't retry all at once. */
const RETRY_MS = 10_000;
/** The roster changed while a load was running: load once more. */
const CATCH_UP_MS = 1_000;
/** A load that hangs is given up, or the board would never refresh again. */
const TIMEOUT_MS = 20_000;

/**
 * The Wanted board of one game (null while loading, or when it isn't one).
 * `rosterKey` is any string that changes when the map's reservations change:
 * the board then reloads at once instead of waiting for the next refresh.
 *
 * One load runs at a time and is never dropped for a newer one: in a rush of
 * reservations every load would be dropped, and late nations got no stars. A
 * failed load keeps the last board.
 */
export function useWantedBoard(gameId: string | null, rosterKey = ""): WantedBoard | null {
  const [state, setState] = useState<{ id: string; board: WantedBoard | null } | null>(null);
  const reload = useRef<(() => void) | null>(null);

  // Before the loader's effect: on mount there is nothing to reload yet.
  useEffect(() => {
    reload.current?.();
  }, [rosterKey]);

  useEffect(() => {
    if (!gameId) return undefined;
    let cancelled = false;
    let loading = false;
    let changed = false;
    let timer: number | null = null;
    const load = async () => {
      if (loading) {
        changed = true;
        return;
      }
      if (timer !== null) window.clearTimeout(timer);
      loading = true;
      changed = false;
      let ok = false;
      const controller = new AbortController();
      const limit = window.setTimeout(() => controller.abort(), TIMEOUT_MS);
      try {
        const response = await fetch(`/api/wanted/games/${gameId}`, { cache: "no-store", signal: controller.signal });
        if (response.ok) {
          const body = (await response.json()) as { board?: WantedBoard };
          ok = true;
          if (!cancelled) setState({ id: gameId, board: body.board ?? null });
        } else if (response.status === 404) {
          ok = true;
          if (!cancelled) setState({ id: gameId, board: null });
        }
      } catch {
        // Offline, slow or a bad answer: keep the last board and try again.
      }
      window.clearTimeout(limit);
      loading = false;
      if (cancelled) return;
      timer = window.setTimeout(load, !ok ? RETRY_MS * (1 + Math.random()) : changed ? CATCH_UP_MS : REFRESH_MS);
    };
    reload.current = load;
    void load();
    return () => {
      cancelled = true;
      reload.current = null;
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [gameId]);
  return gameId && state?.id === gameId ? state.board : null;
}

/** Each nation's rating, keyed like the drawer's rows (canonical nation names). */
export function useWantedRatings(board: WantedBoard | null) {
  return useMemo(
    () =>
      board
        ? new Map(board.nations.map((nation) => [canonicalName(nation.nation), { rating: nation.rating, left: nation.left, bounty: nation.bounty }]))
        : null,
    [board],
  );
}

export default function MostWantedPanel({ board, onFocus }: { board: WantedBoard; onFocus?: (nation: string) => void }) {
  const [open, setOpen] = useState(true);
  const shown = open ? board.nations : board.nations.slice(0, 3);
  return (
    <section className="gm-plate mx-1.5 bg-[linear-gradient(135deg,color-mix(in_oklab,var(--color-amber-400)_14%,var(--color-ink-950)),var(--color-ink-950))] [--cut:10px] [--line:color-mix(in_oklab,var(--color-amber-300)_40%,transparent)]">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex h-10 w-full items-center gap-2 px-3 text-left"
      >
        <Crosshair aria-hidden className="h-4 w-4 text-amber-300" strokeWidth={1.75} />
        <span className="font-display text-[15px] font-extrabold uppercase tracking-wide text-amber-100">Most Wanted</span>
        <span className="text-xs text-ink-400">{board.nations.length} bounties</span>
        <ChevronDown aria-hidden className={`ml-auto h-4 w-4 text-ink-400 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {board.nations.length === 0 ? (
        <p className="px-3 pb-3 text-xs text-ink-400">No nations reserved yet: bounties appear as players reserve.</p>
      ) : (
        // About seven rows, then it scrolls: a big game's list mustn't push the nations off screen.
        <ol className="max-h-[17rem] space-y-1 overflow-y-auto overscroll-contain px-2 pb-2">
          {shown.map((nation, index) => {
            const paidOut = nation.left === 0 && nation.bounty > 0;
            return (
              <li key={nation.nation}>
                <button
                  type="button"
                  onClick={() => onFocus?.(nation.nation)}
                  className={`gm-cut flex w-full items-center gap-2 bg-ink-950/80 px-2.5 py-1.5 text-left [--cut:6px] hover:bg-ink-900 ${paidOut ? "opacity-60" : ""}`}
                  title={`${nation.nation}: ${nation.rating}★ (${nation.nation_stars}★ nation + the player's stars${nation.coops.length ? ` + ${nation.coops.length}★ co-op` : ""}). Bounty: ${nation.bounty} commend${nation.bounty === 1 ? "" : "s"}, ${nation.left} left.`}
                >
                  <span className="w-5 shrink-0 text-center font-mono text-xs font-bold text-ink-500">{index + 1}</span>
                  {nation.player?.avatar_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={nation.player.avatar_url} alt="" className="h-7 w-7 shrink-0 rounded-full object-cover outline outline-1 outline-white/10" />
                  ) : (
                    <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-ink-800 text-xs font-bold text-ink-300">
                      {(nation.player?.name ?? "?").slice(0, 1).toUpperCase()}
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-semibold text-ink-100">{nation.nation}</span>
                    <span className="block truncate text-[11px] text-ink-400">
                      {nation.player?.name ?? "?"}
                      {nation.coops.length > 0 ? ` + ${nation.coops.map((coop) => coop.name).join(", ")}` : ""}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <StarRow value={nation.rating} size={10} />
                    <span className={`block text-[11px] font-semibold ${paidOut ? "text-ink-500" : "text-amber-200"}`}>
                      {paidOut ? "Bounty claimed" : `${nation.left} commend${nation.left === 1 ? "" : "s"}`}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      )}
      {open && (
        <Link href="/wanted" className="block px-3 pb-2.5 text-right text-[11.5px] font-semibold text-amber-300 hover:underline">
          Hall of Fame →
        </Link>
      )}
    </section>
  );
}
