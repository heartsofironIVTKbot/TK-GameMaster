"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import type { WantedPoster } from "@/lib/wantedTypes";

// The poster (and the Great Game styles with it) loads only for players with a Wanted record.
const Poster = dynamic(() => import("./WantedPoster"), { ssr: false });

/**
 * Where a player's Wanted poster goes (profile, player pop-up, Database
 * record): nothing at all until they've been in a Wanted game.
 */
export default function WantedPosterSlot({ playerId, gameId = null }: { playerId: string; gameId?: string | null }) {
  const [state, setState] = useState<{ key: string; poster: WantedPoster | null } | null>(null);
  const key = `${playerId}:${gameId ?? ""}`;
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/wanted/posters/${playerId}${gameId ? `?game=${gameId}` : ""}`, { cache: "no-store" })
      .then((response) => (response.ok ? (response.json() as Promise<{ poster?: WantedPoster | null }>) : null))
      .then((body) => {
        if (!cancelled) setState({ key, poster: body?.poster ?? null });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [playerId, gameId, key]);
  const poster = state?.key === key ? state.poster : null;
  return poster ? <Poster poster={poster} /> : null;
}
