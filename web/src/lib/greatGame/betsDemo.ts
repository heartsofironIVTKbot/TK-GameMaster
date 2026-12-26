import { BET_EXTEND_SECONDS, BET_UNDO_SECONDS, BETS_CLOSE_AT, settleBet, type BetRound, type BetStanding, type MyBet } from "./bets";
import type { RoundChange } from "./betStore";
import { DEMO_ORGANIZER } from "./demo";

/**
 * Preview mode's bets, in memory: some made-up bets, and points that depend on
 * who you are ("gg_as" cookie, see access.ts; "guest-…" isn't on the roster):
 *   the organizer   6 Roleplay commends with Trusted, 3 Historical, 12 Merit
 *   guest-valor     Hearts of Valor with 27 Merit, 2 warnings
 *   guest-new       no points
 *   guest-banned    game-banned
 *   guest-stranger  not in the server
 * What the bot does for real (settling) happens here once the undo time is over.
 */

export type DemoBet = MyBet;

const BASE: BetStanding = {
  rp: 6, hist: 3, merit: 12, rp_warns: 0, hist_warns: 0, banned: false, rp_trusted: true, hist_trusted: false, vip: false, valor: false, valor_pick: null,
};

class DemoBets {
  round: BetRound = { closes_at: Math.max(BETS_CLOSE_AT, Math.floor(Date.now() / 1000) + 3600), winner_team: null, winner_name: null, decided_at: null, payout_at: null, paid_at: null };
  bets = new Map<string, DemoBet>();
  points = new Map<string, BetStanding>();

  constructor() {
    [14, 6, 21, 5, 9, 11, 3].forEach((n, i) => {
      for (let k = 0; k < n; k++) {
        this.bets.set(`demo-${i}-${k}`, { team_id: `t${i + 1}`, team_name: "", kind: k % 3 ? "rp" : "merit", amount: (k % 9) + 1, status: "open", change: null, warned: false });
      }
    });
  }

  standingOf(id: string): BetStanding | null {
    if (id === "guest-stranger") return null;
    let standing = this.points.get(id);
    if (!standing) {
      standing = { ...BASE };
      if (id === "guest-valor") Object.assign(standing, { rp: 2, merit: 27, rp_warns: 2, valor: true, valor_pick: "Roleplay" });
      if (id === "guest-new") Object.assign(standing, { rp: 0, hist: 0, merit: 0, rp_trusted: false });
      if (id === "guest-banned") Object.assign(standing, { rp: 0, merit: 0, rp_warns: 3, banned: true, rp_trusted: false });
      if (id !== DEMO_ORGANIZER && !id.startsWith("guest-")) Object.assign(standing, { rp: 9, merit: 30 });
      this.points.set(id, standing);
    }
    return { ...standing };
  }

  change(change: RoundChange, now: number): boolean {
    const { round } = this;
    if (change.kind === "undo") {
      if (!round.winner_team || round.payout_at) return false;
      Object.assign(round, { winner_team: null, winner_name: null, decided_at: null });
      return true;
    }
    if (round.winner_team) return false;
    if (change.kind === "close") {
      if (round.closes_at <= now) return false;
      round.closes_at = now;
    } else if (change.kind === "extend") {
      round.closes_at = Math.max(round.closes_at, now) + BET_EXTEND_SECONDS;
    } else {
      if (round.closes_at > now) return false;
      Object.assign(round, { winner_team: change.team, winner_name: change.name, decided_at: now });
    }
    return true;
  }

  settleDue(): void {
    const { round } = this;
    const now = Math.floor(Date.now() / 1000);
    if (!round.winner_team || round.paid_at || now < (round.decided_at ?? 0) + BET_UNDO_SECONDS) return;
    round.payout_at = now;
    round.paid_at = now;
    for (const [id, bet] of this.bets) {
      if (bet.status !== "open") continue;
      const standing = this.standingOf(id) ?? { ...BASE };
      const result = settleBet(standing, bet, round.winner_team);
      Object.assign(bet, result);
      standing[bet.kind] += result.change;
      if (result.warned) standing[bet.kind === "hist" ? "hist_warns" : "rp_warns"] += 1;
      this.points.set(id, standing);
    }
  }
}

export function demoBets(): DemoBets {
  const g = globalThis as { __ggBetsDemo?: DemoBets };
  return (g.__ggBetsDemo ??= new DemoBets());
}
