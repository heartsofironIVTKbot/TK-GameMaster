"use client";

import { useState } from "react";
import { BET_UNDO_SECONDS, NO_WINNER, type BetPhase, type BetsView } from "@/lib/greatGame/bets";
import type { SendBets } from "./GGBets";
import { duration } from "./GGBets";

/** The organizers' part: close bets, name the winner, and two minutes to take it back. */
export default function GGBetsOrganizer({ view, phase, now, busy, send }: { view: BetsView; phase: BetPhase; now: number; busy: boolean; send: SendBets }) {
  const [winner, setWinner] = useState("");
  const [asking, setAsking] = useState<"close" | "winner" | null>(null);
  const { round } = view;
  const picked = winner === NO_WINNER ? "no winner" : view.teams.find((team) => team.id === winner)?.name;
  const undoLeft = (round.decided_at ?? 0) + BET_UNDO_SECONDS - now;

  const act = async (body: Record<string, unknown>) => {
    await send("POST", body);
    setAsking(null);
  };

  return (
    <section className="ggb-section ggb-organizer">
      <h2>For organizers</h2>
      <p className="ggb-note">
        Only you see this part. {view.bets} {view.bets === 1 ? "person has" : "people have"} bet.
      </p>

      {phase === "open" && (
        <>
          <p>Bets close by themselves at 17:00 CET, an hour after the game starts. You can close them sooner, or give people more time if the game starts late.</p>
          <div className="ggb-go">
            {asking === "close" ? (
              <>
                <span>Close bets now?</span>
                <button type="button" className="ggf-btn" disabled={busy} onClick={() => void act({ action: "close" })}>
                  Yes, close them
                </button>
                <button type="button" className="ggb-quiet" onClick={() => setAsking(null)}>
                  Not yet
                </button>
              </>
            ) : (
              <>
                <button type="button" className="ggf-btn" disabled={busy} onClick={() => setAsking("close")}>
                  Close bets now
                </button>
                <button type="button" className="ggb-quiet" disabled={busy} onClick={() => void act({ action: "extend" })}>
                  Give 30 more minutes
                </button>
              </>
            )}
          </div>
        </>
      )}

      {phase === "closed" && (
        <>
          <p>When the game is over, pick the team that won. GameMaster then pays everyone and sends them a DM.</p>
          <div className="ggb-go">
            <select value={winner} onChange={(event) => { setWinner(event.target.value); setAsking(null); }} aria-label="The winner">
              <option value="">Who won?</option>
              {view.teams.map((team) => (
                <option key={team.id} value={team.id}>
                  {team.name}
                </option>
              ))}
              <option value={NO_WINNER}>No winner: call off all bets</option>
            </select>
            {asking === "winner" && picked ? (
              <>
                <button type="button" className="ggf-btn is-primary" disabled={busy} onClick={() => void act({ action: "winner", team: winner })}>
                  {winner === NO_WINNER ? "Yes, call off all bets" : `Yes, ${picked} won`}
                </button>
                <button type="button" className="ggb-quiet" onClick={() => setAsking(null)}>
                  Cancel
                </button>
              </>
            ) : (
              <button type="button" className="ggf-btn" disabled={!picked || busy} onClick={() => setAsking("winner")}>
                Pay out the bets
              </button>
            )}
          </div>
          <button type="button" className="ggb-quiet" disabled={busy} onClick={() => void act({ action: "extend" })}>
            Open bets again for 30 minutes
          </button>
        </>
      )}

      {phase === "decided" && !round.payout_at && (
        <>
          <p>
            <b>{round.winner_name}</b> {undoLeft > 0 ? `is set. The payout starts in ${duration(undoLeft)}. Wrong team? Take it back before then.` : "is set. The payout starts within a minute."}
          </p>
          {undoLeft > 0 && (
            <div className="ggb-go">
              <button type="button" className="ggf-btn" disabled={busy} onClick={() => void act({ action: "undo" })}>
                Take it back
              </button>
            </div>
          )}
        </>
      )}
      {phase === "decided" && round.payout_at && (
        <p>
          Paying out: {view.settled} of {view.bets} bets settled. The DMs follow one by one, so this can take a few minutes.
        </p>
      )}
      {phase === "paid" && <p>Everyone is paid. The host log in Discord has the summary.</p>}
    </section>
  );
}
