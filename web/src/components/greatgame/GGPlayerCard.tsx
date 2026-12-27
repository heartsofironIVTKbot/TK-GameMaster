"use client";

import { useMemo, useSyncExternalStore } from "react";
import { shownAccount } from "@/lib/greatGame/accounts";
import type { GGState } from "@/lib/greatGame/model";
import PlayerProfilePopover from "../PlayerProfilePopover";
import { nationName, person, SLOT_ROLE, teamMembers, type ClickedAt } from "./ggUi";
import type { Profiles } from "./useGreatGame";

/**
 * A player's Discord card in the room: the same card as on the front page and
 * the live maps. It opens right beside what was clicked (a row of the team
 * drawer, a picture on the map, "Played by"), without covering the nation
 * drawer; on a phone it lies over the map, above the nation's sheet.
 */

/** The nation drawer's width (CountryDetailsDrawer), the team drawer's, and the card's with its gap. */
const NATION_W = 380;
const TEAMS_W = 340;
const CARD_W = 332;
/** Under the top bar. */
const TOP = 100;

function subscribe(onChange: () => void) {
  window.addEventListener("resize", onChange);
  return () => window.removeEventListener("resize", onChange);
}

export default function GGPlayerCard({
  state,
  id,
  at,
  phone,
  profiles,
  avatars,
  onClose,
}: {
  state: GGState;
  id: string;
  /** What was clicked; null: beside the team drawer. */
  at: ClickedAt | null;
  phone: boolean;
  profiles: Profiles;
  avatars: Record<string, string>;
  onClose: () => void;
}) {
  const width = useSyncExternalStore(subscribe, () => window.innerWidth, () => 1280);
  const anchor = useMemo(() => {
    if (phone) return { left: 0, right: width, top: TOP, bottom: TOP };
    const clicked = at ?? { left: 0, right: TEAMS_W, top: TOP, bottom: TOP };
    // The card goes to the right of the box, or left of it when that is off the window: a box
    // that reaches the window's edge sends it left, clear of the nation drawer.
    const left = Math.min(clicked.left, width - NATION_W);
    const covers = clicked.right + CARD_W > width - NATION_W;
    return { ...clicked, left, right: covers && left > CARD_W ? width : clicked.right };
  }, [at, phone, width]);
  const who = person(state, id);
  if (!who) return null;
  const profile = profiles[id];
  const team = state.teams.find((entry) => teamMembers(entry).includes(id)) ?? null;
  const nation = team?.assign[id];
  return (
    <PlayerProfilePopover
      userId={shownAccount(id)}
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
