"use client";

import { ArrowLeft, Check, Clock, LogIn, ShieldAlert, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { BET_KINDS, BET_MAX, BET_PAYOUT, BET_WARN_OVER, betOutlook, GG_KICKOFF_AT, maxBet, pointsName, TRUSTED_AT, VALOR_AT, type BetKind, type BetStanding, type BetStatus, type BetsTeamView, type BetsView } from "@/lib/greatGame/bets";
import { Flag } from "../ggUi";
import GGBetsOrganizer from "./GGBetsOrganizer";
import GGBetSlip from "./GGBetSlip";

/**
 * The Great Game betting page (/greatgame/bets, docs/great-game-bets.md): pick
 * a team, pick what to bet, pick how much, and see exactly what a win and a
 * loss would do to your own points and roles before placing it. The rules live
 * in lib/greatGame/bets.ts; the bot pays out.
 */

const API = "/api/greatgame/bets";
const LOGIN = `/api/auth/login?next=${encodeURIComponent("/greatgame/bets")}`;

export type SendBets = (method: "PUT" | "DELETE" | "POST", body?: Record<string, unknown>) => Promise<boolean>;

function useBets() {
  const [view, setView] = useState<BetsView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** The server's clock minus this device's (a wrong PC clock must not move the deadline). */
  const [skew, setSkew] = useState(0);

  const show = useCallback((next: BetsView) => {
    setView(next);
    setSkew(next.now - Math.floor(Date.now() / 1000));
    setError(null);
  }, []);

  const fast = view?.phase === "decided";
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (document.hidden) return;
      try {
        const response = await fetch(API, { cache: "no-store" });
        const body = (await response.json()) as BetsView & { error?: string };
        if (cancelled) return;
        if (response.ok) show(body);
        else setError(body.error ?? "Bets are unavailable right now.");
      } catch {
        if (!cancelled) setError("Can't reach GameMaster. Check your connection.");
      }
    };
    void load();
    const id = window.setInterval(load, fast ? 5_000 : 30_000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [show, fast]);

  const send: SendBets = async (method, body) => {
    setBusy(true);
    try {
      const response = await fetch(API, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
      const answer = (await response.json()) as BetsView & { error?: string };
      if (response.ok) show(answer);
      else setError(answer.error ?? "That didn't work. Try again.");
      return response.ok;
    } catch {
      setError("Can't reach GameMaster. Check your connection and try again.");
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { view, error, busy, skew, send };
}

function useNow(skew: number): number {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const id = window.setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => window.clearInterval(id);
  }, []);
  return now + skew;
}

export function duration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const [d, h, m] = [Math.floor(s / 86_400), Math.floor(s / 3600) % 24, Math.floor(s / 60) % 60];
  if (d) return `${d} d ${h} h ${m} min`;
  if (h) return `${h} h ${m} min`;
  return `${m}:${String(s % 60).padStart(2, "0")}`;
}

function when(seconds: number): string {
  return new Date(seconds * 1000).toLocaleString("en-GB", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
}

const BET_TITLE: Record<BetStatus, string> = { open: "Your bet is in", won: "You won!", lost: "Not this time", void: "Bet called off" };

function clockTime(seconds: number): string {
  return new Date(seconds * 1000).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

export default function GGBets() {
  const { view, error, busy, skew, send } = useBets();
  const now = useNow(skew);
  const [editing, setEditing] = useState(false);
  const viewer = view?.viewer ?? null;
  // The deadline can pass while the page is open: close the form at once, the server's word follows.
  const phase = view && view.phase === "open" && now >= view.round.closes_at ? "closed" : view?.phase;
  const open = phase === "open";
  const bet = viewer?.bet ?? null;

  return (
    <div className="ggf ggb">
      <div className="ggf-main ggb-page">
        <nav className="ggb-nav" aria-label="Great Game">
          <Link href="/greatgame" className="ggf-nav-home">
            <ArrowLeft size={14} aria-hidden /> The Great Game
          </Link>
          <Link href="/" className="ggf-nav-home" title="GameMaster: Hearts of Iron IV multiplayer, run on Discord">
            GameMaster
          </Link>
        </nav>

        <header className="ggb-head">
          <h1 className="ggf-brush">{bet && !(editing && open) ? BET_TITLE[bet.status] : !view || open ? "Place your bet" : "The bets are in"}</h1>
          {(!view || open) && <p>Back one team with your commends or your Merit. If they win The Great Game, you win too.</p>}
          {view && (
            <div className={`ggb-clock ${open ? "is-open" : ""}`} role="status">
              <Clock size={18} aria-hidden />
              {open ? (
                <span>
                  Bets close in <b>{duration(view.round.closes_at - now)}</b>
                  <small>
                    {when(view.round.closes_at)}, your time. {now < GG_KICKOFF_AT ? `The game starts at ${clockTime(GG_KICKOFF_AT)}.` : "The game is on!"}
                  </small>
                </span>
              ) : phase === "closed" ? (
                <span>
                  <b>Bets are closed</b>
                  <small>The payout starts once the winner is named.</small>
                </span>
              ) : view.round.winner_team === "none" ? (
                <span>
                  <b>All bets are called off</b>
                  <small>The game has no winner, so nobody gains or loses anything.</small>
                </span>
              ) : (
                <span>
                  <b>{view.round.winner_name} won The Great Game</b>
                  <small>{phase === "paid" ? "Every bet is paid out." : "GameMaster is about to pay out the bets."}</small>
                </span>
              )}
            </div>
          )}
        </header>

        {error && (
          <p className="ggb-error" role="alert">
            <TriangleAlert size={18} aria-hidden /> {error}
          </p>
        )}
        {!view && !error && <p className="ggb-loading">Loading the teams…</p>}

        {view && bet && (!editing || !open) ? (
          <GGBetSlip
            bet={bet}
            team={view.teams.find((team) => team.id === bet.team_id) ?? null}
            standing={viewer?.standing ?? null}
            ownTeam={view.teams.find((team) => team.id === viewer?.own_team) ?? null}
            open={open}
            busy={busy}
            onChange={() => setEditing(true)}
            onWithdraw={() => void send("DELETE")}
          />
        ) : null}

        {view && open && (!bet || editing) ? (
          <BetForm
            key={bet ? "change" : "new"}
            view={view}
            busy={busy}
            onPlace={async (body) => {
              if (await send("PUT", body)) {
                setEditing(false);
                window.scrollTo({ top: 0, behavior: "smooth" });
              }
            }}
            onCancel={bet ? () => setEditing(false) : null}
          />
        ) : null}

        {view && !open && !viewer && (
          <section className="ggb-section">
            <a className="ggf-btn" href={LOGIN}>
              <LogIn size={18} aria-hidden /> Log in to see your bet
            </a>
          </section>
        )}

        {view && (!open || (bet && !editing)) ? (
          <section className="ggb-section">
            <h2>{open ? "Who everyone is backing" : "Who everyone backed"}</h2>
            <div className="ggb-teams">
              {view.teams.map((team) => (
                <div key={team.id} className={`ggb-team ${view.round.winner_team === team.id ? "is-winner" : ""}`} style={{ ["--team" as string]: team.color }}>
                  <TeamCard team={team} total={view.bets} />
                </div>
              ))}
            </div>
          </section>
        ) : null}

        <Rules />
        {view && viewer?.organizer && <GGBetsOrganizer view={view} phase={phase ?? view.phase} now={now} busy={busy} send={send} />}
      </div>
    </div>
  );
}

function TeamCard({ team, total }: { team: BetsTeamView; total: number }) {
  return (
    <>
      <Flag tag={team.major} w={54} h={35} title="" />
      <span className="ggb-team-name">
        <b>{team.name}</b>
        <small>{team.players.join(", ")}</small>
      </span>
      <span className="ggb-team-bets">
        <i style={{ width: `${total ? Math.round((team.bets / total) * 100) : 0}%` }} aria-hidden />
        {team.bets === 1 ? "1 bet" : `${team.bets} bets`}
      </span>
    </>
  );
}

/** Why someone can look but not bet. */
function Blocked({ view }: { view: BetsView }) {
  const { viewer } = view;
  if (!viewer) {
    return (
      <div className="ggb-blocked">
        <p>Log in with Discord so GameMaster can see how many points you have.</p>
        <a className="ggf-btn is-primary" href={LOGIN}>
          <LogIn size={18} aria-hidden /> Log in to bet
        </a>
      </div>
    );
  }
  if (!viewer.standing) return <p className="ggb-blocked">Bets are for members of TommyKay&apos;s Discord server. Join it first, then come back here.</p>;
  if (viewer.standing.banned) return <p className="ggb-blocked">You can&apos;t bet while you&apos;re game-banned.</p>;
  return <p className="ggb-blocked">You have no commends or Merit to bet yet. Hosts give them out for playing well and helping in games.</p>;
}

function BetForm({ view, busy, onPlace, onCancel }: { view: BetsView; busy: boolean; onPlace: (body: { team: string; kind: BetKind; amount: number }) => void; onCancel: (() => void) | null }) {
  const { viewer } = view;
  const standing = viewer?.standing ?? null;
  const ownTeam = viewer?.own_team ?? null;
  const usable = standing ? BET_KINDS.filter((kind) => maxBet(standing, kind) > 0) : [];
  const [pickedTeam, setTeam] = useState<string | null>(viewer?.bet?.team_id ?? null);
  const [pickedKind, setKind] = useState<BetKind | null>(viewer?.bet?.kind ?? null);
  const [pickedAmount, setAmount] = useState<number | null>(viewer?.bet?.amount ?? null);
  // What was agreed to: changing the bet asks again.
  const [agreed, setAgreed] = useState<string | null>(null);

  const team = view.teams.find((entry) => entry.id === (ownTeam ?? pickedTeam)) ?? null;
  const kind = pickedKind && usable.includes(pickedKind) ? pickedKind : usable.length === 1 ? usable[0] : null;
  const most = standing && kind ? maxBet(standing, kind) : 0;
  const amount = pickedAmount && pickedAmount <= most ? pickedAmount : null;
  const outlook = standing && kind && amount ? betOutlook(standing, kind, amount) : null;
  const serious = outlook !== null && (outlook.lose.roles.length > 0 || outlook.lose.warning === "given");
  const key = `${team?.id}:${kind}:${amount}`;
  const ready = Boolean(team && outlook && (!serious || agreed === key));

  return (
    <>
      <section className="ggb-section">
        <h2>
          <i>1</i> Who wins?
        </h2>
        {ownTeam && <p className="ggb-note">You play in The Great Game, so you can only bet on your own team.</p>}
        <div className="ggb-teams" role="radiogroup" aria-label="Team">
          {view.teams.map((entry) => (
            <label key={entry.id} className={`ggb-team is-choice ${ownTeam && entry.id !== ownTeam ? "is-off" : ""}`} style={{ ["--team" as string]: entry.color }}>
              <input type="radio" name="team" checked={team?.id === entry.id} disabled={Boolean(ownTeam && entry.id !== ownTeam)} onChange={() => setTeam(entry.id)} />
              <TeamCard team={entry} total={view.bets} />
            </label>
          ))}
        </div>
      </section>

      <section className="ggb-section">
        <h2>
          <i>2</i> What do you bet?
        </h2>
        {!standing || usable.length === 0 ? (
          <Blocked view={view} />
        ) : (
          <div className="ggb-kinds" role="radiogroup" aria-label="What you bet">
            {BET_KINDS.map((entry) => (
              <label key={entry} className={`ggb-kind ${usable.includes(entry) ? "" : "is-off"}`}>
                <input type="radio" name="kind" checked={kind === entry} disabled={!usable.includes(entry)} onChange={() => setKind(entry)} />
                <b>{pointsName(entry)}</b>
                <span>{standing[entry] > 0 ? `You have ${standing[entry]}` : "You have none"}</span>
                <em>
                  Win {BET_PAYOUT[entry]}× your bet
                </em>
              </label>
            ))}
          </div>
        )}
      </section>

      {standing && usable.length > 0 && (
        <section className="ggb-section">
          <h2>
            <i>3</i> How much?
          </h2>
          {!kind ? (
            <p className="ggb-note">Pick what you bet first.</p>
          ) : (
            <>
              <div className="ggb-amounts" role="radiogroup" aria-label="How many points">
                {Array.from({ length: BET_MAX }, (_, i) => i + 1).map((n) => (
                  <label key={n} className={`ggb-amount ${n > BET_WARN_OVER ? "is-risky" : ""} ${n > most ? "is-off" : ""}`}>
                    <input type="radio" name="amount" checked={amount === n} disabled={n > most} onChange={() => setAmount(n)} />
                    {n}
                  </label>
                ))}
              </div>
              <p className="ggb-note">
                {most > BET_WARN_OVER ? `Orange numbers are riskier: losing a bet over ${BET_WARN_OVER} also costs a warning. ` : ""}
                {most < BET_MAX ? `You can bet up to ${most}, because that's what you have.` : `The biggest bet is ${BET_MAX}.`}
              </p>
            </>
          )}
        </section>
      )}

      {standing && kind && amount && outlook && (
        <section className="ggb-section" aria-live="polite">
          <h2>What happens then</h2>
          <Outcomes standing={standing} kind={kind} amount={amount} team={team?.name ?? null} />
          {serious && (
            <label className="ggb-agree">
              <input type="checkbox" checked={agreed === key} onChange={(event) => setAgreed(event.target.checked ? key : null)} />
              <span>
                I understand that if I lose, I {outlook.lose.roles.length > 0 ? `lose ${outlook.lose.roles.join(" and ")}` : ""}
                {outlook.lose.roles.length > 0 && outlook.lose.warning === "given" ? " and " : ""}
                {outlook.lose.warning === "given" ? "get 1 warning" : ""}.
              </span>
            </label>
          )}
          <div className="ggb-go">
            <button type="button" className="ggf-btn is-primary" disabled={!ready || busy} onClick={() => team && onPlace({ team: team.id, kind, amount })}>
              <Check size={20} aria-hidden />
              {!team ? "Pick a team first" : busy ? "Placing your bet…" : `Bet ${amount} ${pointsName(kind, amount)} on ${team.name}`}
            </button>
            {serious && agreed !== key && team && <span>Tick the box above first.</span>}
          </div>
        </section>
      )}
      {onCancel && (
        <button type="button" className="ggb-quiet" onClick={onCancel}>
          Keep my bet as it is
        </button>
      )}
    </>
  );
}

/** The two endings, in the player's own numbers. */
export function Outcomes({ standing, kind, amount, team }: { standing: BetStanding; kind: BetKind; amount: number; team: string | null }) {
  const { win, lose } = betOutlook(standing, kind, amount);
  const have = standing[kind];
  // The most they could bet and still keep the role.
  const safe = have - (kind === "merit" ? VALOR_AT : TRUSTED_AT);
  const mode = kind === "hist" ? "Historical" : "Roleplay";
  return (
    <div className="ggb-outcomes">
      <article className="is-win">
        <h3>If {team ?? "your team"} wins</h3>
        <p className="ggb-big">
          You get {win.back} {pointsName(kind, win.back)} back
        </p>
        <p>
          You have {have} now. You&apos;d have <b>{win.after}</b>.
        </p>
      </article>
      <article className="is-lose">
        <h3>If any other team wins</h3>
        <p className="ggb-big">
          You lose {amount} {pointsName(kind, amount)}
        </p>
        <p>
          You have {have} now. You&apos;d have <b>{lose.after}</b>.
        </p>
        <ul>
          {lose.roles.map((role, i) => (
            <li key={role}>
              <ShieldAlert size={18} aria-hidden />
              <span>
                <b>You lose {role}.</b>{" "}
                {i > 0
                  ? "It came with Hearts of Valor."
                  : `It needs ${kind === "merit" ? `${VALOR_AT} Merit` : `${TRUSTED_AT} ${mode} commends`}.${safe > 0 ? ` Bet ${safe === 1 ? "only 1" : `${safe} or less`} to keep it either way.` : ""}`}
              </span>
            </li>
          ))}
          {lose.warning === "given" && (
            <li>
              <TriangleAlert size={18} aria-hidden />
              <span>
                <b>You get 1 {mode} warning</b> because the bet is over {BET_WARN_OVER}. You&apos;d have {lose.warns}; a bet never gives you a third.
              </span>
            </li>
          )}
          {lose.warning === "spared" && (
            <li className="is-fine">
              <Check size={18} aria-hidden />
              <span>No warning: you already have {lose.warns}, and a bet never gives a third.</span>
            </li>
          )}
          {!lose.warning && lose.roles.length === 0 && (
            <li className="is-fine">
              <Check size={18} aria-hidden />
              <span>No warning, and you keep all your roles.</span>
            </li>
          )}
        </ul>
      </article>
    </div>
  );
}

function Rules() {
  return (
    <section className="ggb-section ggb-rules">
      <h2>The rules</h2>
      <ul>
        <li>One bet per person, on one team, with one kind of points: up to {BET_MAX}.</li>
        <li>Commends pay {BET_PAYOUT.rp}× your bet and Merit pays {BET_PAYOUT.merit}×. Your bet is part of what you get back: win with 5 commends and you get 10.</li>
        <li>Your points stay with you until the winner is named. You can change your bet or take it back until bets close, one hour after the game starts.</li>
        <li>
          Lose a bet over {BET_WARN_OVER} and you also get 1 warning. On a Merit bet it counts as a Roleplay warning. A bet never gives anyone a third warning, so it can&apos;t get you
          banned.
        </li>
        <li>Trusted needs {TRUSTED_AT} commends. Drop below that by losing and the role goes too.</li>
        <li>Great Game players can only bet on their own team.</li>
        <li>GameMaster pays everyone automatically after the game and sends you a DM.</li>
      </ul>
    </section>
  );
}
