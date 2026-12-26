"use client";

import { useState } from "react";
import { BET_PAYOUT, pointsName, type BetStanding, type BetsTeamView, type MyBet } from "@/lib/greatGame/bets";
import { Flag } from "../ggUi";
import { Outcomes } from "./GGBets";

/** Your bet as a printed slip: what's on it, what it pays, and how it ended. */
export default function GGBetSlip({
  bet,
  team,
  standing,
  ownTeam,
  open,
  busy,
  onChange,
  onWithdraw,
}: {
  bet: MyBet;
  team: BetsTeamView | null;
  standing: BetStanding | null;
  /** The team they play on, if any. */
  ownTeam: BetsTeamView | null;
  open: boolean;
  busy: boolean;
  onChange: () => void;
  onWithdraw: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const name = team?.name ?? bet.team_name;
  const change = Math.abs(bet.change ?? 0);
  const settled = bet.status !== "open";
  return (
    <section className="ggb-section">
      <h2>Your bet</h2>
      <div className={`ggb-slip is-${bet.status}`} style={{ ["--team" as string]: team?.color ?? "#ff2bd6" }}>
        <div className="ggb-slip-main">
          <Flag tag={team?.major} w={92} h={60} title="" />
          <div>
            <b>{name}</b>
            <span>
              {bet.amount} {pointsName(bet.kind, bet.amount)}
            </span>
          </div>
        </div>
        <div className="ggb-slip-stub">
          {bet.status === "open" && (
            <>
              <span>Pays if they win</span>
              <b>{bet.amount * BET_PAYOUT[bet.kind]}</b>
              <span>{pointsName(bet.kind)}</span>
            </>
          )}
          {bet.status === "won" && (
            <>
              <span>You won</span>
              <b>+{change}</b>
              <span>{pointsName(bet.kind, change)}</span>
            </>
          )}
          {bet.status === "lost" && (
            <>
              <span>You lost</span>
              <b>−{change}</b>
              <span>
                {pointsName(bet.kind, change)}
                {bet.warned ? " and 1 warning" : ""}
              </span>
            </>
          )}
          {bet.status === "void" && (
            <>
              <span>Called off</span>
              <b>0</b>
              <span>Nothing won or lost</span>
            </>
          )}
        </div>
      </div>
      {!settled && ownTeam && ownTeam.id !== bet.team_id && (
        <p className="ggb-note">
          You play for {ownTeam.name} now, so this bet on another team will be called off: you keep your points.{open ? ` You can change it to a bet on ${ownTeam.name}.` : ""}
        </p>
      )}
      {!settled && standing && standing[bet.kind] < bet.amount && (
        <p className="ggb-note">You have {standing[bet.kind]} left now, less than you bet. Only the points you still have count when the bet is paid.</p>
      )}
      {!settled && standing && !standing.banned && standing[bet.kind] >= bet.amount && <Outcomes standing={standing} kind={bet.kind} amount={bet.amount} team={name} />}
      {open && (
        <div className="ggb-go">
          {asking ? (
            <>
              <span>Take your bet back?</span>
              <button type="button" className="ggf-btn" disabled={busy} onClick={onWithdraw}>
                Yes, take it back
              </button>
              <button type="button" className="ggb-quiet" onClick={() => setAsking(false)}>
                No, keep it
              </button>
            </>
          ) : (
            <>
              <button type="button" className="ggf-btn" disabled={busy} onClick={onChange}>
                Change my bet
              </button>
              <button type="button" className="ggb-quiet" onClick={() => setAsking(true)}>
                Take it back
              </button>
            </>
          )}
        </div>
      )}
    </section>
  );
}
