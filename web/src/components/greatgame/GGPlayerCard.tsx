"use client";

import { useMemo, useSyncExternalStore } from "react";
import type { GGState } from "@/lib/greatGame/model";
import PlayerProfilePopover from "../PlayerProfilePopover";
import { nationName, person, SLOT_ROLE, teamMembers } from "./ggUi";
import type { Profiles } from "./useGreatGame";

/**
 * A player's Discord card in the room: the same card as on the front page and
 * the live maps, always in one place, right beside the nation drawer (on a
 * phone over the map, above the nation's sheet).
 */

/** The nation drawer's width (CountryDetailsDrawer) and where it starts, under the top bar. */
const DRAWER_W = 380;
const TOP = 100;

function subscribe(onChange: () => void) {
  window.addEventListener("resize", onChange);
  return () => window.removeEventListener("resize", onChange);
}

export default function GGPlayerCard({ state, id, profiles, avatars, onClose }: { state: GGState; id: string; profiles: Profiles; avatars: Record<string, string>; onClose: () => void }) {
  const width = useSyncExternalStore(subscribe, () => window.innerWidth, () => 1280);
  const anchor = useMemo(() => ({ left: width - DRAWER_W, right: width, top: TOP, bottom: TOP }), [width]);
  const who = person(state, id);
  if (!who) return null;
  const profile = profiles[id];
  const team = state.teams.find((entry) => teamMembers(entry).includes(id)) ?? null;
  const nation = team?.assign[id];
  return (
    <PlayerProfilePopover
      userId={id}
      username={profile?.username ?? null}
      ingameNickname={who.name}
      avatarUrl={profile?.avatar ?? avatars[id] ?? null}
      bannerUrl={profile?.banner ?? null}
      accentColor={profile?.accent ? parseInt(profile.accent.slice(1), 16) : null}
      badges={[
        ...(team ? [{ label: team.name, className: "border-pink-400/50 bg-pink-400/15 text-pink-300" }, { label: SLOT_ROLE[teamMembers(team).indexOf(id)], className: "border-cyan-400/50 bg-cyan-400/15 text-cyan-300" }] : []),
        ...(nation ? [{ label: `Plays ${nationName(state, nation)}`, className: "border-amber-400/50 bg-amber-400/15 text-amber-200" }] : []),
      ]}
      onClose={onClose}
      anchorRect={anchor}
    />
  );
}
