/**
 * Great Game bets: the rules (docs/great-game-bets.md). Pure: the page, the
 * website's checks and preview mode use them. The real payout runs in the bot
 * (bot.py.py, "GREAT GAME BETS"), which owns everyone's points; both are
 * tested against the same cases (tests/fixtures/gg-bets.json).
 *
 * One bet per person: up to 10 Roleplay commends, Historical commends or
 * Merit on one team. Points stay with the player until the game is decided.
 * A win pays the stake back with more on top; a loss takes the stake, and a
 * stake over 5 also costs a warning, but never a third one (that would be a
 * game ban).
 */

export type BetKind = "rp" | "hist" | "merit";
export const BET_KINDS: BetKind[] = ["rp", "hist", "merit"];

export const BET_MAX = 10;
/** Bets over this cost a warning when they lose. */
export const BET_WARN_OVER = 5;
/** Someone with this many warnings gets no more from a bet. */
export const BET_WARN_LIMIT = 2;
/** What a winner gets back in all, per point bet (the stake is part of it). */
export const BET_PAYOUT: Record<BetKind, number> = { rp: 2, hist: 2, merit: 4 };
/** Kickoff of the Great Game 2026: 27 December, 16:00 CET (epoch seconds). Bets stay open for its first hour. */
export const GG_KICKOFF_AT = Date.UTC(2026, 11, 27, 15, 0, 0) / 1000;
export const BETS_CLOSE_AT = GG_KICKOFF_AT + 3600;
/** How long an organizer can take the winner back before the bot pays out. */
export const BET_UNDO_SECONDS = 120;
export const BET_EXTEND_SECONDS = 30 * 60;
/** The "winner" when the game has none: every bet is called off. */
export const NO_WINNER = "none";

/** Same numbers as playerTypes.ts TRUSTED_COMMENDS and MERIT_RULES.valor_merit (the bot's rules). */
export const TRUSTED_AT = 5;
export const VALOR_AT = 25;

export type TrustedMode = "Roleplay" | "Historical";

/** A member's points and roles on TommyKay's server, as far as a bet can change them. */
export interface BetStanding {
  rp: number;
  hist: number;
  merit: number;
  rp_warns: number;
  hist_warns: number;
  /** Game-banned in any mode. */
  banned: boolean;
  rp_trusted: boolean;
  hist_trusted: boolean;
  vip: boolean;
  /** Holds Hearts of Valor, and the Trusted role that came with it. */
  valor: boolean;
  valor_pick: TrustedMode | null;
}

export const MODE_OF: Record<BetKind, TrustedMode> = { rp: "Roleplay", hist: "Historical", merit: "Roleplay" };

export function pointsName(kind: BetKind, amount = 2): string {
  if (kind === "merit") return "Merit";
  return `${MODE_OF[kind]} commend${amount === 1 ? "" : "s"}`;
}

/** The most this member can bet of a kind. */
export function maxBet(standing: BetStanding, kind: BetKind): number {
  return standing.banned ? 0 : Math.max(0, Math.min(BET_MAX, standing[kind]));
}

export interface BetOutlook {
  /** Everything the winner gets back, and what they'd have then. */
  win: { back: number; after: number };
  lose: {
    after: number;
    /** "given": one warning; "spared": over 5, but they have 2 already; null: small bet. */
    warning: "given" | "spared" | null;
    /** Warnings of `mode` after losing. */
    warns: number;
    /** Roles they'd lose with the points. */
    roles: string[];
  };
}

/** What a bet would do, before it's placed. */
export function betOutlook(standing: BetStanding, kind: BetKind, amount: number): BetOutlook {
  const have = standing[kind];
  const after = Math.max(0, have - amount);
  const warns = kind === "hist" ? standing.hist_warns : standing.rp_warns;
  const warning = amount <= BET_WARN_OVER ? null : warns >= BET_WARN_LIMIT ? "spared" : "given";
  const roles: string[] = [];
  if (kind === "merit") {
    if (standing.valor && after < VALOR_AT) {
      roles.push("Hearts of Valor");
      // The Trusted role picked with it goes too, unless 5 commends or VIP carry it.
      const pick = standing.valor_pick;
      const commends = pick === "Historical" ? standing.hist : standing.rp;
      const holds = pick === "Historical" ? standing.hist_trusted : standing.rp_trusted;
      if (pick && holds && !standing.vip && commends < TRUSTED_AT) roles.push(`${pick} Trusted`);
    }
  } else {
    const mode = MODE_OF[kind];
    const holds = kind === "hist" ? standing.hist_trusted : standing.rp_trusted;
    const kept = standing.vip || (standing.valor && standing.valor_pick === mode);
    if (holds && !kept && after < TRUSTED_AT) roles.push(`${mode} Trusted`);
  }
  return {
    win: { back: amount * BET_PAYOUT[kind], after: have + amount * (BET_PAYOUT[kind] - 1) },
    lose: { after, warning, warns: warns + (warning === "given" ? 1 : 0), roles },
  };
}

export interface BetRound {
  closes_at: number;
  winner_team: string | null;
  winner_name: string | null;
  decided_at: number | null;
  /** The bot started paying out (no way back from here), and finished. */
  payout_at: number | null;
  paid_at: number | null;
}

/** "decided": the winner is named, the payout is about to start or running. */
export type BetPhase = "open" | "closed" | "decided" | "paid";

export function betPhase(round: BetRound, now: number): BetPhase {
  if (round.paid_at) return "paid";
  if (round.winner_team) return "decided";
  return now < round.closes_at ? "open" : "closed";
}

export type BetStatus = "open" | "won" | "lost" | "void";

/** One settled bet: what changes. Points taken away since the bet count: nobody goes below 0 or wins on points they no longer have. */
export function settleBet(
  standing: Pick<BetStanding, "rp" | "hist" | "merit" | "rp_warns" | "hist_warns" | "banned">,
  bet: { team_id: string; kind: BetKind; amount: number },
  winner: string,
): { status: Exclude<BetStatus, "open">; change: number; warned: boolean } {
  if (winner === NO_WINNER || standing.banned) return { status: "void", change: 0, warned: false };
  const stake = Math.max(0, Math.min(bet.amount, standing[bet.kind]));
  if (bet.team_id === winner) return { status: "won", change: stake * (BET_PAYOUT[bet.kind] - 1), warned: false };
  const warns = bet.kind === "hist" ? standing.hist_warns : standing.rp_warns;
  return { status: "lost", change: 0 - stake, warned: bet.amount > BET_WARN_OVER && warns < BET_WARN_LIMIT };
}

export interface BetTeam {
  id: string;
  name: string;
}

/** Why a bet can't be placed, in the player's words (null = it can). */
export function betProblem(
  bet: { team: unknown; kind: unknown; amount: unknown },
  context: { teams: BetTeam[]; standing: BetStanding | null; ownTeam: string | null; phase: BetPhase },
): string | null {
  if (context.phase !== "open") return "Bets are closed.";
  const { standing } = context;
  if (!standing) return "Only members of TommyKay's Discord server can bet.";
  if (standing.banned) return "You can't bet while you're game-banned.";
  if (!context.teams.some((team) => team.id === bet.team)) return "Pick a team first.";
  if (context.ownTeam && bet.team !== context.ownTeam) return "You play in the Great Game, so you can only bet on your own team.";
  const kind = BET_KINDS.find((entry) => entry === bet.kind);
  if (!kind) return "Pick what to bet: Roleplay commends, Historical commends or Merit.";
  const amount = bet.amount;
  if (typeof amount !== "number" || !Number.isInteger(amount) || amount < 1) return "Pick how many points to bet.";
  if (amount > BET_MAX) return `The biggest bet is ${BET_MAX} points.`;
  if (amount > standing[kind]) return `You only have ${standing[kind]} ${pointsName(kind, standing[kind])}.`;
  return null;
}

/* ---------- What the page gets ---------- */

export interface BetsTeamView extends BetTeam {
  color: string;
  major: string | null;
  players: string[];
  /** How many people bet on them. */
  bets: number;
}

export interface MyBet {
  team_id: string;
  team_name: string;
  kind: BetKind;
  amount: number;
  status: BetStatus;
  /** Points gained or lost, once settled. */
  change: number | null;
  warned: boolean;
}

export interface BetsView {
  title: string;
  teams: BetsTeamView[];
  /** All bets, and how many are settled (during the payout). */
  bets: number;
  settled: number;
  phase: BetPhase;
  round: BetRound;
  /** The server's clock (epoch seconds). */
  now: number;
  /** Null: not logged in. */
  viewer: {
    name: string;
    organizer: boolean;
    /** They play in the Great Game: the only team they can bet on. */
    own_team: string | null;
    /** Null: not a member of TommyKay's server. */
    standing: BetStanding | null;
    bet: MyBet | null;
  } | null;
}
