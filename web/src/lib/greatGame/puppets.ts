import type { GGState, GGTeam } from "./model";

/**
 * The nations that start the Great Game 2026 as somebody's puppet (Niko, 27
 * December 2026). Only the United Kingdom keeps any; every other puppet of
 * Road to 56 is on its own.
 */
export const PUPPETS: Record<string, { of: string; name: string }> = {
  SAF: { of: "ENG", name: "South Africa" },
  MAL: { of: "ENG", name: "British Malaya" },
  NZL: { of: "ENG", name: "New Zealand" },
  EGY: { of: "ENG", name: "Egypt" },
};

export const puppetsOf = (tag: string | null | undefined): string[] => Object.keys(PUPPETS).filter((puppet) => PUPPETS[puppet].of === tag);

/** The team whose major this nation is a puppet of; null for any other nation, and for one a team drafted or banned. */
export function puppetTeam(state: Pick<GGState, "teams">, tag: string): GGTeam | null {
  const master = PUPPETS[tag]?.of;
  if (!master || state.teams.some((team) => team.major === tag || team.ban === tag || team.picks.includes(tag))) return null;
  return state.teams.find((team) => team.major === master) ?? null;
}
