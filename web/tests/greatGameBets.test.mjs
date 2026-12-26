// Run from web\:  node --test tests/greatGameBets.test.mjs
// Great Game bets (lib/greatGame/bets.ts): what a bet wins and costs, the
// warnings the page shows first, who may bet, and when.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { betOutlook, betPhase, betProblem, BETS_CLOSE_AT, GG_KICKOFF_AT, maxBet, settleBet } from "../src/lib/greatGame/bets.ts";

const NOTHING = { rp: 0, hist: 0, merit: 0, rp_warns: 0, hist_warns: 0, banned: false, rp_trusted: false, hist_trusted: false, vip: false, valor: false, valor_pick: null };
const who = (changes) => ({ ...NOTHING, ...changes });
const { cases } = JSON.parse(readFileSync(new URL("./fixtures/gg-bets.json", import.meta.url), "utf8"));

for (const entry of cases) {
  test(`settled: ${entry.name}`, () => {
    const standing = who(entry.have);
    const result = settleBet(standing, { team_id: "t1", kind: entry.kind, amount: entry.amount }, entry.winner);
    assert.deepEqual(result, { status: entry.status, change: entry.change, warned: Boolean(entry.warned) });
  });
}

test("the page promises exactly what the payout does", () => {
  for (const kind of ["rp", "hist", "merit"]) {
    for (let have = 1; have <= 12; have++) {
      for (const warns of [0, 1, 2]) {
        const standing = who({ [kind]: have, rp_warns: warns, hist_warns: warns });
        for (let amount = 1; amount <= maxBet(standing, kind); amount++) {
          const outlook = betOutlook(standing, kind, amount);
          const bet = { team_id: "t1", kind, amount };
          assert.equal(outlook.win.after, have + settleBet(standing, bet, "t1").change);
          const lost = settleBet(standing, bet, "t2");
          assert.equal(outlook.lose.after, have + lost.change);
          assert.equal(outlook.lose.warning === "given", lost.warned);
          assert.ok(outlook.lose.warns <= 2, "a bet never leads to a third warning");
        }
      }
    }
  }
});

test("Niko's example: 6 commends and Trusted, a bet of 2 puts Trusted at risk", () => {
  const standing = who({ rp: 6, rp_trusted: true });
  assert.deepEqual(betOutlook(standing, "rp", 2).lose.roles, ["Roleplay Trusted"]);
  assert.deepEqual(betOutlook(standing, "rp", 1).lose.roles, [], "5 left is enough");
  assert.deepEqual(betOutlook(who({ rp: 6 }), "rp", 2).lose.roles, [], "nothing to lose without the role");
});

test("each mode has its own Trusted; VIPs and Hearts of Valor picks keep theirs", () => {
  const both = { rp: 6, hist: 6, rp_trusted: true, hist_trusted: true };
  assert.deepEqual(betOutlook(who(both), "hist", 3).lose.roles, ["Historical Trusted"]);
  assert.deepEqual(betOutlook(who({ ...both, vip: true }), "rp", 6).lose.roles, []);
  assert.deepEqual(betOutlook(who({ ...both, valor: true, valor_pick: "Roleplay" }), "rp", 6).lose.roles, []);
  assert.deepEqual(betOutlook(who({ ...both, valor: true, valor_pick: "Roleplay" }), "hist", 6).lose.roles, ["Historical Trusted"]);
});

test("Merit under 25 costs Hearts of Valor, and the Trusted that came with it", () => {
  const valor = { merit: 27, valor: true, rp: 2, rp_trusted: true, valor_pick: "Roleplay" };
  assert.deepEqual(betOutlook(who(valor), "merit", 2).lose.roles, []);
  assert.deepEqual(betOutlook(who(valor), "merit", 3).lose.roles, ["Hearts of Valor", "Roleplay Trusted"]);
  assert.deepEqual(betOutlook(who({ ...valor, rp: 5 }), "merit", 3).lose.roles, ["Hearts of Valor"], "5 commends carry Trusted");
  assert.deepEqual(betOutlook(who({ ...valor, vip: true }), "merit", 3).lose.roles, ["Hearts of Valor"]);
});

test("who can bet what", () => {
  const teams = [{ id: "t1", name: "Team Germany" }, { id: "t2", name: "Team Italy" }];
  const context = { teams, standing: who({ rp: 12, merit: 3 }), ownTeam: null, phase: "open" };
  const bet = { team: "t1", kind: "rp", amount: 10 };
  assert.equal(betProblem(bet, context), null);
  assert.match(betProblem({ ...bet, amount: 11 }, context), /biggest bet is 10/);
  assert.match(betProblem({ ...bet, kind: "merit", amount: 4 }, context), /only have 3 Merit/);
  assert.match(betProblem({ ...bet, kind: "hist", amount: 1 }, context), /only have 0 Historical commends/);
  for (const amount of [0, -3, 1.5, "5", null, NaN]) assert.ok(betProblem({ ...bet, amount }, context), String(amount));
  for (const kind of ["warns", "__proto__", null]) assert.ok(betProblem({ ...bet, kind }, context), String(kind));
  assert.ok(betProblem({ ...bet, team: "t9" }, context));
  assert.match(betProblem(bet, { ...context, ownTeam: "t2" }), /your own team/);
  assert.equal(betProblem({ ...bet, team: "t2" }, { ...context, ownTeam: "t2" }), null);
  assert.match(betProblem(bet, { ...context, standing: null }), /members of TommyKay/);
  assert.match(betProblem(bet, { ...context, standing: who({ rp: 12, banned: true }) }), /game-banned/);
  for (const phase of ["closed", "decided", "paid"]) assert.match(betProblem(bet, { ...context, phase }), /closed/);
});

test("kickoff is 27 December 2026, 16:00 in Berlin, and bets close an hour later", () => {
  const berlin = (seconds) => new Date(seconds * 1000).toLocaleString("en-GB", { timeZone: "Europe/Berlin" });
  assert.equal(berlin(GG_KICKOFF_AT), "27/12/2026, 16:00:00");
  assert.equal(berlin(BETS_CLOSE_AT), "27/12/2026, 17:00:00");
  const round = { closes_at: BETS_CLOSE_AT, winner_team: null, winner_name: null, decided_at: null, payout_at: null, paid_at: null };
  assert.equal(betPhase(round, BETS_CLOSE_AT - 1), "open");
  assert.equal(betPhase(round, BETS_CLOSE_AT), "closed");
  assert.equal(betPhase({ ...round, winner_team: "t1" }, 0), "decided");
  assert.equal(betPhase({ ...round, winner_team: "t1", paid_at: 5 }, 0), "paid");
});
