"use client";

import { ArrowRight, BookOpen, ChevronDown, Film, Map as MapIcon, ShieldCheck, Ticket } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { PHASE_LABEL, PHASES } from "@/lib/greatGame/model";
import type { GGPublic, GGPublicTeam } from "@/lib/greatGame/public";
import { draftRules, GG_MODS } from "../GGInfoPanel";
import { displayName, Flag } from "../ggUi";
import { AnthemButton, AnthemLyrics, AnthemMini, useAnthem } from "./GGAnthem";
import GGFrontScene, { type SceneMajor } from "./GGFrontScene";
import GGFrontSteps from "./GGFrontSteps";
import GGRoster from "./GGRoster";
import GGRuleset from "./GGRuleset";
import { GG_RULESET_HOSTS } from "../ggRuleset";
import GGTeams from "./GGTeams";

/**
 * The Great Game 2026 front page (/greatgame): the poster as a live scene,
 * then the dates, the format, the draft's eight steps, the majors, the teams
 * (once locked) and the fairness seal. Public: it shows only what
 * lib/greatGame/public.ts lets out, refreshed every 20 seconds.
 */

/** The dates. A time has its offset (+01:00 is CET); a null one shows as "time to be announced" and counts down in days. */
export const GG_DATES: { key: string; label: string; date: string; time: string | null; confirmed: boolean; note: string }[] = [
  { key: "draft", label: "Draft part 2", date: "2026-12-06", time: null, confirmed: true, note: "Steps 5 to 8, live on stream: bans, the minor draft, assigning players and the lock" },
  { key: "game", label: "Game day", date: "2026-12-27", time: "16:00:00+01:00", confirmed: true, note: "Seven teams, one map, Road to 56. Kickoff around 16:00 CET, live on stream" },
];

// Neon colours for the majors on the globe before teams own them.
const MAJOR_GLOW = ["#ff2bd6", "#22e5ff", "#ffb347", "#b46bff", "#7cf0a0", "#ff5a7a", "#ffe680"];

function useFeatured(): { event: GGPublic | null; loaded: boolean } {
  const [state, setState] = useState<{ event: GGPublic | null; loaded: boolean }>({ event: null, loaded: false });
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const response = await fetch("/api/greatgame", { cache: "no-store" });
        const body = (await response.json()) as { event: GGPublic | null };
        if (!cancelled) setState({ event: body.event, loaded: true });
      } catch {
        if (!cancelled) setState((current) => ({ ...current, loaded: true }));
      }
    };
    void load();
    const id = window.setInterval(load, 20_000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, []);
  return state;
}

function useNow(ms: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(id);
  }, [ms]);
  return now;
}

function statusOf(event: GGPublic | null, loaded: boolean): { live: boolean; text: string } {
  if (!loaded) return { live: false, text: "Tuning in…" };
  if (!event) return { live: false, text: "Coming soon" };
  if (event.phase === "locked") return { live: false, text: "Teams locked · the final lobby is set" };
  if (!event.started) return { live: false, text: "The draft hasn't started yet" };
  const step = PHASES.indexOf(event.phase);
  return { live: true, text: `${event.paused ? "Paused" : "Live now"} · Step ${step} · ${PHASE_LABEL[event.phase]}` };
}

export default function GGFront() {
  const { event, loaded } = useFeatured();
  const status = statusOf(event, loaded);
  const sceneMajors = useMemo<SceneMajor[]>(() => {
    const tags = event?.majors.map((major) => major.tag) ?? ["SOV", "USA", "GER", "FRA", "ENG", "JAP", "ITA"];
    return tags.map((tag, i) => ({ tag, color: event?.teams?.find((team) => team.major === tag)?.color ?? MAJOR_GLOW[i % MAJOR_GLOW.length] }));
  }, [event]);
  const room = event ? `/greatgame/${event.slug}` : null;
  const anthem = useAnthem();
  // Whether the hero is on screen (the lyrics live there; the mini player shows the line once you scroll away).
  const hero = useRef<HTMLElement | null>(null);
  const [heroVisible, setHeroVisible] = useState(true);
  useEffect(() => {
    const element = hero.current;
    if (!element) return undefined;
    const seen = new IntersectionObserver(([entry]) => setHeroVisible(entry.intersectionRatio > 0.35), { threshold: [0, 0.35, 1] });
    seen.observe(element);
    return () => seen.disconnect();
  }, []);

  return (
    <div className="ggf">
      {anthem.element}
      <section ref={hero} className={`ggf-hero ${anthem.started ? "is-anthem" : ""}`}>
        <GGFrontScene majors={sceneMajors} />
        <nav className="ggf-nav" aria-label="Great Game">
          <Link href="/" className="ggf-nav-home" title="GameMaster: Hearts of Iron IV multiplayer, run on Discord">
            <small>Powered by</small> GameMaster
          </Link>
          <div className="ggf-nav-links">
            {event?.teams && <a href="#teams">Teams</a>}
            <a href="#format">Format</a>
            <a href="#players">Players</a>
            <a href="#draft">The draft</a>
            <a href="#majors">Majors</a>
            <a href="#fairness">Fairness</a>
            <a href="#rules">Draft rules</a>
            <a href="#ruleset" className="is-rules">
              <BookOpen size={15} aria-hidden /> Ruleset
            </a>
            {event?.phase === "locked" && (
              <>
                <Link href="/greatgame/bets" className="is-rules">
                  <Ticket size={15} aria-hidden /> Bets
                </Link>
                <a href={`/greatgame/${event.slug}`} className="is-rules">
                  <MapIcon size={15} aria-hidden /> Live map
                </a>
              </>
            )}
          </div>
        </nav>

        <div className="ggf-title">
          <div className={`ggf-status ${status.live ? "is-live" : ""}`} role="status">
            <i aria-hidden />
            {status.text}
          </div>
          <h1 className="ggf-h1" aria-label="The Great Game 2026 · Hearts of Iron IV">
            <span className="ggf-bars" aria-hidden>
              <b />
              <span className="ggf-chrome" data-text="Hearts of Iron IV">
                Hearts of Iron IV
              </span>
              <b />
            </span>
            <span className="ggf-brush-wrap" aria-hidden>
              {/* Paint strokes under the title, like the poster's. */}
              <svg className="ggf-swoosh" viewBox="0 0 1000 120" preserveAspectRatio="none">
                <defs>
                  <linearGradient id="ggf-swoosh-a" x1="0" x2="1">
                    <stop offset="0" stopColor="#ff2bd6" stopOpacity="0" />
                    <stop offset="0.25" stopColor="#ff2bd6" />
                    <stop offset="0.7" stopColor="#b46bff" />
                    <stop offset="1" stopColor="#22e5ff" stopOpacity="0.2" />
                  </linearGradient>
                  <linearGradient id="ggf-swoosh-b" x1="0" x2="1">
                    <stop offset="0" stopColor="#22e5ff" stopOpacity="0.1" />
                    <stop offset="0.5" stopColor="#22e5ff" />
                    <stop offset="1" stopColor="#ff2bd6" stopOpacity="0" />
                  </linearGradient>
                </defs>
                <path d="M30 78 C 220 52, 560 40, 975 44 L 968 60 C 640 58, 330 70, 44 96 Z" fill="url(#ggf-swoosh-a)" />
                <path d="M120 98 C 360 82, 640 76, 900 80 L 892 88 C 660 88, 400 96, 132 108 Z" fill="url(#ggf-swoosh-b)" />
              </svg>
              <span className="ggf-brush">The Great Game</span>
            </span>
            <span className="ggf-year">
              <i aria-hidden />
              2026
              <i aria-hidden />
            </span>
          </h1>
          <div className="ggf-cta">
            {/* The way in on top (once the teams are locked: the live map, open to everyone); below it, side by side, the bets
                and the anthem, or before the lock the anthem and the replay (or how it works). The replay is for the event's
                own people: after the lock they find it on the map's final lobby. */}
            {room && event?.phase === "locked" ? (
              <span className="ggf-glow">
                <i aria-hidden />
                <i aria-hidden />
                <i aria-hidden />
                <a className="ggf-btn is-primary" href={room}>
                  <MapIcon size={24} aria-hidden /> Open the live map
                </a>
              </span>
            ) : room ? (
              <a className="ggf-btn is-primary" href={room}>
                Enter the draft room <ArrowRight size={18} aria-hidden />
              </a>
            ) : null}
            <div className="ggf-cta-row">
              {event?.phase === "locked" && (
                <Link className="ggf-btn" href="/greatgame/bets">
                  <Ticket size={18} aria-hidden /> Bet on a team
                </Link>
              )}
              <AnthemButton anthem={anthem} />
              {event?.phase === "locked" ? null : room && event?.started ? (
                <a className="ggf-btn" href={`${room}/replay`}>
                  <Film size={17} aria-hidden /> Watch the replay
                </a>
              ) : (
                <a className="ggf-btn" href="#draft">
                  How it works
                </a>
              )}
            </div>
          </div>
          {room && event?.phase === "locked" ? (
            <p className="ggf-cta-note">Open to everyone: who plays which nation, focus trees, factory boosts and special rules.</p>
          ) : room ? (
            <p className="ggf-cta-note">The draft room is for players, casters and organizers. Everyone else: catch it live on stream.</p>
          ) : null}
        </div>
        <AnthemLyrics anthem={anthem} />
        <a className="ggf-scroll" href="#dates" aria-label="Scroll down">
          <ChevronDown size={26} />
        </a>
      </section>

      <main className="ggf-main">
        <Dates />
        {event?.teams && <Teams event={event} teams={event.teams} />}
        <Format event={event} />
        {event && event.roster.length > 0 && <Players event={event} />}
        <Steps event={event} />
        <Rules event={event} />
        <Ruleset />
        <Majors event={event} />
        <Fairness event={event} />
        <AnthemMini anthem={anthem} showLine={!heroVisible} />
        <footer className="ggf-footer">
          <span className="ggf-footer-brush">The Great Game</span>
          <span>2026 · Road to 56 · run on GameMaster</span>
        </footer>
      </main>
    </div>
  );
}

function SectionHead({ kicker, title, children }: { kicker: string; title: string; children?: ReactNode }) {
  return (
    <header className="ggf-head">
      <span className="ggf-kicker">{kicker}</span>
      <h2>{title}</h2>
      {children && <p>{children}</p>}
    </header>
  );
}

function Dates() {
  const now = useNow(1000);
  return (
    <section id="dates" className="ggf-section ggf-dates">
      {GG_DATES.map((entry) => {
        const at = entry.time ? new Date(`${entry.date}T${entry.time}`).getTime() : new Date(`${entry.date}T00:00:00`).getTime();
        const left = at - now;
        const day = new Date(`${entry.date}T12:00:00`);
        const days = Math.max(0, Math.ceil(left / 86_400_000));
        const parts = entry.time
          ? [Math.floor(left / 86_400_000), Math.floor(left / 3_600_000) % 24, Math.floor(left / 60_000) % 60, Math.floor(left / 1000) % 60].map((n) => Math.max(0, n))
          : null;
        return (
          <article key={entry.key} className="ggf-date">
            <span className="ggf-kicker">{entry.label}</span>
            <div className="ggf-date-day">
              {day.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}
              {!entry.confirmed && <em>to be confirmed</em>}
            </div>
            <div className="ggf-count">
              {left <= 0 ? (
                <b className="ggf-count-big">{left < -86_400_000 ? "Done" : entry.key === "draft" ? "Under way" : "Today"}</b>
              ) : parts ? (
                ["days", "hrs", "min", "sec"].map((unit, i) => (
                  <span key={unit} className="ggf-count-cell">
                    <b suppressHydrationWarning>{String(parts[i]).padStart(2, "0")}</b>
                    <small>{unit}</small>
                  </span>
                ))
              ) : (
                <span className="ggf-count-cell is-days">
                  <b>{days}</b>
                  <small>{days === 1 ? "day to go" : "days to go"}</small>
                </span>
              )}
            </div>
            <p>
              {entry.note}
              {!entry.time && left > 0 && " · time to be announced"}
            </p>
          </article>
        );
      })}
    </section>
  );
}

function Format({ event }: { event: GGPublic | null }) {
  const counts = event?.counts ?? { teams: 7, captains: 7, vices: 7, recruits: 14, casters: 3, minors: 50 };
  const cards = [
    { n: counts.captains, title: "Pro captains", text: "Seasoned players lead the teams. The drum decides who goes first." },
    { n: counts.vices, title: "Vice-captains", text: "Content creators, one per team, revealed on scratch tickets." },
    { n: counts.recruits, title: "Recruits", text: "The pool of fourteen, dealt out on face-down cards." },
  ];
  return (
    <section id="format" className="ggf-section">
      <SectionHead kicker="The format" title={`${counts.teams} teams of four`}>
        Every team is a captain, a vice-captain and two recruits, playing one major and three minors on the{" "}
        <a className="ggf-link" href={GG_MODS[0].link} target="_blank" rel="noreferrer">
          Road to 56
        </a>{" "}
        mod together with{" "}
        <a className="ggf-link" href={GG_MODS[1].link} target="_blank" rel="noreferrer">
          Road to 56 RP
        </a>{" "}
        and our own{" "}
        <a className="ggf-link" href={GG_MODS[2].link} target="_blank" rel="noreferrer">
          TK RP sub-mod
        </a>
        : {event?.majors.length ?? 7} majors and {counts.minors} minors to fight over.
      </SectionHead>
      <div className="ggf-format">
        {cards.map((card) => (
          <article key={card.title} className="ggf-card">
            <b className="ggf-big">{card.n}</b>
            <h3>{card.title}</h3>
            <p>{card.text}</p>
          </article>
        ))}
      </div>
    </section>
  );
}

function Players({ event }: { event: GGPublic }) {
  return (
    <section id="players" className="ggf-section">
      <SectionHead kicker="The players" title="Who's playing">
        {event.roster.length} players. {event.teams ? "Part 1 of the draft put each of them on a team." : "Who ends up on which team is decided live in the draft."} Click anyone for their Discord profile.
      </SectionHead>
      <GGRoster event={event} />
    </section>
  );
}

function Steps({ event }: { event: GGPublic | null }) {
  return (
    <section id="draft" className="ggf-section">
      <SectionHead kicker="The draft" title="How it works, step by step">
        Eight steps, all live on stream. Every random result comes from a secret seed that is locked in before the draft starts, so nobody, not even the organizers, can
        rig a draw or arrange a result in advance. When the teams lock, the seed is revealed and anyone can check it.
      </SectionHead>
      <GGFrontSteps event={event} />
    </section>
  );
}

function Rules({ event }: { event: GGPublic | null }) {
  const steps = draftRules(
    event?.timers ?? { ban: 90, pick: 90, assign: 600 },
    event?.onTimeout ?? { ban: "wait", pick: "wait", assign: "random" },
    event?.counts.teams ?? 7,
  );
  return (
    <section id="rules" className="ggf-section">
      <SectionHead kicker="Rules" title="The rules of the draft">
        Everything that decides the teams, in order. The clocks and what happens when one runs out are the ones set for this event.
      </SectionHead>
      <div className="ggf-rules">
        <ol className="ggf-rules-list">
          {steps.map((step, i) => (
            <li key={step.title}>
              <b className="ggf-rules-n">{String(i + 1).padStart(2, "0")}</b>
              <div>
                <h3>{step.title}</h3>
                <p>{step.text}</p>
              </div>
            </li>
          ))}
        </ol>
        <aside className="ggf-rules-side">
          <div className="ggf-rules-box">
            <h3>Fair draws</h3>
            <p>
              Every random result comes from a secret seed locked in before the draft. Nobody, not even the organizers, can rig a draw or arrange a result in advance. The seed is
              revealed when the teams lock, and every draw can be checked.
            </p>
          </div>
          <div className="ggf-rules-box">
            <h3>Organizers</h3>
            <p>Organizers can pause, add time, undo and fix mistakes. Every change is public in the draft room&apos;s log, with its reason.</p>
          </div>
          <div className="ggf-rules-box">
            <h3>Mods</h3>
            <p>
              Played on{" "}
              <a className="ggf-link" href={GG_MODS[0].link} target="_blank" rel="noreferrer">
                Road to 56
              </a>{" "}
              with{" "}
              <a className="ggf-link" href={GG_MODS[1].link} target="_blank" rel="noreferrer">
                Road to 56 RP
              </a>{" "}
              and our{" "}
              <a className="ggf-link" href={GG_MODS[2].link} target="_blank" rel="noreferrer">
                TK RP sub-mod
              </a>
              . Subscribe to all three before game day.
            </p>
          </div>
        </aside>
      </div>
    </section>
  );
}

function Ruleset() {
  return (
    <section id="ruleset" className="ggf-section">
      <SectionHead kicker="Ruleset" title="The Great Game 2026 ruleset">
        The rules of the match, in six parts. Open the one you need. Host and referees: {GG_RULESET_HOSTS}.
      </SectionHead>
      <GGRuleset />
    </section>
  );
}

function Majors({ event }: { event: GGPublic | null }) {
  const majors = event?.majors ?? [
    { tag: "SOV", name: "Soviet Union" },
    { tag: "USA", name: "United States" },
    { tag: "GER", name: "Germany" },
    { tag: "FRA", name: "France" },
    { tag: "ENG", name: "United Kingdom" },
    { tag: "JAP", name: "Japan" },
    { tag: "ITA", name: "Italy" },
  ];
  return (
    <section id="majors" className="ggf-section">
      <SectionHead kicker="The majors" title="Ranked strongest to weakest">
        The ranking sets the order: bans go strongest first, and the minor draft starts with the weakest.
      </SectionHead>
      <ol className="ggf-majors">
        {majors.map((major, i) => {
          const owner = event?.teams?.find((team) => team.major === major.tag);
          return (
            <li key={major.tag} className="ggf-major" style={owner ? { ["--team" as string]: owner.color } : undefined}>
              <span className="ggf-major-rank">#{i + 1}</span>
              <Flag tag={major.tag} w={72} h={47} title={major.name} />
              <h3>{displayName(major.name)}</h3>
              <span className="ggf-major-owner">{owner && event?.phase === "locked" ? owner.name : i === 0 ? "Bans first" : i === majors.length - 1 ? "Picks first" : " "}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function Teams({ event, teams }: { event: GGPublic; teams: GGPublicTeam[] }) {
  const locked = event.phase === "locked";
  return (
    <section id="teams" className="ggf-section">
      <SectionHead kicker={locked ? "The final lobby" : "Drafted in part 1"} title="The teams">
        {locked
          ? "Every team, its players and the nation each of them plays."
          : "Captains, majors, vice-captains and recruits are drawn. Bans, minors and who plays which nation come in part 2. Click anyone for their Discord profile."}
      </SectionHead>
      <GGTeams event={event} teams={teams} />
    </section>
  );
}

function Fairness({ event }: { event: GGPublic | null }) {
  const [check, setCheck] = useState<"match" | "mismatch" | null>(null);
  const commit = event?.fairness.commit ?? null;
  const seed = event?.fairness.seed ?? null;
  return (
    <section id="fairness" className="ggf-section">
      <div className="ggf-seal">
        <div className="ggf-seal-badge" aria-hidden>
          <ShieldCheck size={46} />
        </div>
        <div>
          <span className="ggf-kicker">Fairness</span>
          <h2>Sealed before the draft</h2>
          <p>
            Every draw of the night (balls, reel, tickets, cards) comes from one secret seed. Its fingerprint is published here before the draft starts. When the teams lock, the
            seed is revealed: anyone can check it matches, and players can re-run every single draw in the replay.
          </p>
          {commit ? (
            <>
              <div className="ggf-code">
                <small>Fingerprint (SHA-256 of the seed)</small>
                <span>{commit}</span>
              </div>
              {seed ? (
                <>
                  <div className="ggf-code">
                    <small>Seed, revealed</small>
                    <span>{seed}</span>
                  </div>
                  <button
                    type="button"
                    className="ggf-btn"
                    onClick={async () => {
                      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(seed));
                      const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
                      setCheck(hex === commit ? "match" : "mismatch");
                    }}
                  >
                    <ShieldCheck size={17} aria-hidden /> Check it in your browser
                  </button>
                  {check && <p className={`ggf-check ${check === "match" ? "is-ok" : "is-bad"}`}>{check === "match" ? "✓ The seed matches the fingerprint." : "✗ The seed doesn't match."}</p>}
                </>
              ) : (
                <p className="ggf-sealed">The seed stays sealed until the teams lock.</p>
              )}
            </>
          ) : (
            <p className="ggf-sealed">The fingerprint is posted here once the event is set up.</p>
          )}
        </div>
      </div>
    </section>
  );
}
