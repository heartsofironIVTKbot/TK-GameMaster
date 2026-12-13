import { canonicalName } from "@/data/nationCategories";

/**
 * Wanted system (docs/wanted-system.md): the rules and shapes shared by the
 * server and the pages. Client-safe.
 *
 * A nation's Wanted rating = nation stars + its main player's stars + 1 per
 * co-op. Its bounty = rating ÷ 2, rounded down, in commends, and that is the
 * most it pays out in one game, however many times it's killed.
 */

/** The Casino's nation groups (hoi4-casino lib/data/units.ts), Niko 2026-12-13. */
const MAJORS_5 = ["Germany", "Soviet Union", "U.S.A", "United Kingdom", "France"];
const MAJORS_4 = ["Italy", "Japan"];
const MINORS_STRONG = [
  "Belgium", "Czechoslovakia", "Poland", "Romania", "Spain", "Sweden", "British Raj", "China", "Turkey",
  "Canada", "Mexico", "Argentina", "Brazil", "South Africa",
];
const MINORS_MEDIUM = [
  "Austria", "Bulgaria", "Denmark", "Finland", "Greece", "Hungary", "Netherlands", "Norway", "Portugal",
  "Switzerland", "Yugoslavia", "Iran", "Manchuria", "Mongolia", "Australia", "Chile", "Egypt",
];

const NATION_STARS = new Map<string, number>([
  ...MAJORS_5.map((name) => [canonicalName(name), 5] as const),
  ...MAJORS_4.map((name) => [canonicalName(name), 4] as const),
  ...MINORS_STRONG.map((name) => [canonicalName(name), 3] as const),
  ...MINORS_MEDIUM.map((name) => [canonicalName(name), 2] as const),
]);

/** Stars a nation is worth on its own: majors 5 (Italy and Japan 4), strong minors 3, medium 2, everything else 1. */
export function nationStars(nation: string): number {
  return NATION_STARS.get(canonicalName(nation)) ?? 1;
}

/** Each co-op adds this much to its nation's rating, whatever their own stars. */
export const COOP_STARS = 1;

/** The bounty of a rating, in commends. */
export function bountyOf(rating: number): number {
  return Math.floor(Math.max(0, rating) / 2);
}

/** A player's stars as a tier name. Hosts only: players never see the tier. */
export function tierOf(stars: number | null): string {
  if (stars === null) return "Unrated";
  if (stars >= 4) return "Legendary";
  return ["Newbie", "Decent", "Good", "Pro"][Math.max(0, stars)];
}

export const WANTED_TIERS: { stars: number; label: string }[] = [
  { stars: 0, label: "Newbie" },
  { stars: 1, label: "Decent" },
  { stars: 2, label: "Good" },
  { stars: 3, label: "Pro" },
  { stars: 4, label: "Legendary" },
];

/** Limits of one change. */
export const WANTED_MAX_STAR_CHANGE = 10;
export const WANTED_MAX_STARS = 30;
export const WANTED_MAX_COMMEND_CHANGE = 20;
export const WANTED_REASON_MIN = 3;
export const WANTED_REASON_MAX = 500;
/** Most helpers and extra losers on one kill. */
export const WANTED_MAX_PEOPLE = 12;

/** The suggestions the kill form starts from (every number stays editable). */
export function suggestedKillerStars(victimPlayerStars: number): number {
  return Math.max(0, victimPlayerStars);
}
export function suggestedHelperStars(victimPlayerStars: number): number {
  return victimPlayerStars > 0 ? 1 : 0;
}
export const SUGGESTED_LOSER_STARS = -1;

/** Default split of a kill's commends: the killer gets half (rounded up), the helpers share the rest in order. */
export function suggestedSplit(total: number, helpers: number): number[] {
  if (helpers <= 0) return [total];
  const killer = Math.ceil(total / 2);
  const rest = total - killer;
  const each = Array.from({ length: helpers }, (_, index) => Math.floor(rest / helpers) + (index < rest % helpers ? 1 : 0));
  return [killer, ...each];
}

export type WantedRole = "killer" | "helper" | "victim" | "coop" | "loser" | "manual" | "set" | "reversal";

export const WANTED_ROLE_LABELS: Record<WantedRole, string> = {
  killer: "Killer",
  helper: "Helper",
  victim: "Killed",
  coop: "Killed (co-op)",
  loser: "Losing side",
  manual: "Adjustment",
  set: "Stars set",
  reversal: "Reversed",
};

/** One player in a Wanted game's roster. */
export interface WantedRosterPlayer {
  user_id: string;
  name: string;
  avatar_url: string | null;
  /** The nation they hold ("Filler" for fillers). */
  nation: string;
  kind: "main" | "coop" | "filler";
}

/** One reserved nation on a Wanted game's board. */
export interface WantedNation {
  nation: string;
  nation_stars: number;
  /** The main player (null: only co-ops hold it, which shouldn't happen). */
  player: { user_id: string; name: string; avatar_url: string | null } | null;
  /** Hosts only: the main player's stars at the game's start (null = Unrated). */
  player_stars?: number | null;
  coops: { user_id: string; name: string }[];
  rating: number;
  bounty: number;
  /** Commends already paid for this nation in this game. */
  paid: number;
  left: number;
}

export interface WantedBoard {
  game_id: string;
  name: string;
  mode: string;
  phase: "announced" | "live" | "ended" | "cancelled";
  /** Sorted by rating, highest first. */
  nations: WantedNation[];
  /** Hosts only: everyone in the game, for the kill form. */
  roster?: WantedRosterPlayer[];
}

/** One line of a player's Wanted history. */
export interface WantedEntry {
  id: number;
  created_at: number;
  game_id: string | null;
  game_name: string | null;
  kill_id: string | null;
  role: WantedRole;
  nation: string | null;
  victim_nation: string | null;
  delta_stars: number;
  stars_after: number | null;
  delta_commends: number;
  /** The bot's answer to the commend payout (null: no commends in this entry). */
  commend_status: "pending" | "done" | "error" | null;
  commend_error: string | null;
  reason: string;
  host_id: string;
  host_name: string | null;
  reverses_id: number | null;
  reversed: boolean;
}

/** A Wanted game the player was in (the kill form's game picker). */
export interface WantedGameOption {
  game_id: string;
  name: string;
  mode: string;
  phase: WantedBoard["phase"];
  at: number | null;
  /** What the player held. */
  nation: string;
}

export interface WantedPlayer {
  user_id: string;
  /** null = Unrated. */
  stars: number | null;
  tier: string;
  history: WantedEntry[];
  games: WantedGameOption[];
}

/**
 * A player's public Wanted poster (profile, player pop-up, Database record):
 * their own stars (no tier name) and their record. null when they have no
 * Wanted record at all.
 */
export interface WantedPoster {
  user_id: string;
  name: string;
  avatar_url: string | null;
  /** Their own stars now (0 when rated but never moved); null = never rated. */
  stars: number | null;
  /** Commends collected from bounties (paid, not reversed). */
  collected: number;
  kills: number;
  assists: number;
  /** Times their nation was killed (as its player or a co-op). */
  deaths: number;
  /** Who they killed: each nation and how often, most first. */
  kills_by_nation: { nation: string; count: number }[];
  last_kill: { victim_nation: string; game_name: string | null; at: number } | null;
}

/** One person on the Hall of Fame. */
export interface WantedHallPerson {
  user_id: string;
  name: string;
  avatar_url: string | null;
}

export interface WantedHallRow extends WantedHallPerson {
  value: number;
}

/** One Wanted game on the Hall of Fame, with its kills in order. */
export interface WantedHallGame {
  game_id: string;
  name: string;
  mode: string;
  phase: "announced" | "live" | "ended" | "cancelled";
  /** When it started (or is due to). */
  at: number | null;
  /** The #1 Most Wanted at the start (ratings are fixed then). */
  top_wanted: { nation: string; rating: number; bounty: number; player: WantedHallPerson | null } | null;
  /** Who collected the most commends in it. */
  top_earner: (WantedHallPerson & { commends: number }) | null;
  kills: {
    at: number;
    victim_nation: string;
    killer: WantedHallPerson | null;
    killer_nation: string | null;
    helpers: number;
    commends: number;
  }[];
}

/** GET /api/wanted/hall: the server's Wanted Hall of Fame (public). */
export interface WantedHall {
  totals: { games: number; kills: number; commends: number };
  boards: {
    stars: WantedHallRow[];
    collected: WantedHallRow[];
    kills: WantedHallRow[];
    assists: WantedHallRow[];
    deaths: WantedHallRow[];
  };
  records: {
    biggest_bounty: (WantedHallPerson & { commends: number; victim_nation: string; game_name: string | null; at: number }) | null;
    most_kills_in_game: (WantedHallPerson & { kills: number; game_name: string | null }) | null;
    longest_on_top: (WantedHallPerson & { seconds: number; current: boolean }) | null;
  };
  games: WantedHallGame[];
}

// --- Requests ------------------------------------------------------------------

export interface WantedKillPayload {
  game_id: string;
  victim_nation: string;
  /** The killer first, then the helpers. */
  collectors: { user_id: string; commends: number; stars: number }[];
  /** The victim and its co-ops come first, then anyone else on the losing side. */
  losers: { user_id: string; stars: number }[];
  reason: string;
}

export interface WantedAdjustPayload {
  user_id: string;
  stars: number;
  commends: number;
  /** Which commend track, when commends change and no game is picked. */
  mode: "Roleplay" | "Historical" | null;
  game_id: string | null;
  reason: string;
}

export interface WantedSetPayload {
  user_id: string;
  stars: number;
  reason: string;
}

export interface WantedReversePayload {
  entry_id: number;
  reason: string;
}

export type WantedAction =
  | { action: "kill"; payload: WantedKillPayload }
  | { action: "adjust"; payload: WantedAdjustPayload }
  | { action: "set"; payload: WantedSetPayload }
  | { action: "reverse"; payload: WantedReversePayload };
