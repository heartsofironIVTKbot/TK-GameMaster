"use client";

import { ArrowRight, ChevronDown, Film, Map as MapIcon, ShieldCheck, Ticket } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { PHASE_LABEL, PHASES } from "@/lib/greatGame/model";
import type { GGPublic, GGPublicTeam } from "@/lib/greatGame/public";
import { GG_MODS } from "../GGInfoPanel";
import { AnthemButton, AnthemLyrics, AnthemMini, useAnthem } from "./GGAnthem";
import GGDraftFilm from "./GGDraftFilm";
import GGFrontScene, { type SceneMajor } from "./GGFrontScene";
import GGRoster from "./GGRoster";
import GGRuleset from "./GGRuleset";
import { GG_RULESET_HOSTS } from "../ggRuleset";
import GGTeams from "./GGTeams";
import GGWatch from "./GGWatch";

/**
 * The Great Game 2026 front page (/greatgame): the poster as a live scene with
 * the kickoff countdown, then four sections and no more: the two videos, the
 * teams, how the draft went, and the rules. Public: it shows only what
 * lib/greatGame/public.ts lets out, refreshed every 20 seconds.
 */

/** Kickoff (+01:00 is CET), and how long after it the page says the game is on. */
const KICKOFF = Date.parse("2026-12-27T16:00:00+01:00");
const GAME_MS = 10 * 3_600_000;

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
  if (!event.started) return { live: false, text: "The draft hasn't started yet" };
  const step = PHASES.indexOf(event.phase);
  return { live: true, text: `${event.paused ? "Paused" : "Live now"} · Step ${step} · ${PHASE_LABEL[event.phase]}` };
}

/** Once the teams are locked: the countdown to kickoff, with its time where the viewer is. */
function Kickoff() {
  const left = KICKOFF - useNow(1000);
  if (left <= -GAME_MS) return <>Played on 27 December 2026</>;
  if (left <= 0) return <>The game is on</>;
  const two = (n: number) => String(n).padStart(2, "0");
  const days = Math.floor(left / 86_400_000);
  return (
    <>
      Kickoff in{" "}
      <b>
        {days > 0 && `${days}d `}
        {two(Math.floor(left / 3_600_000) % 24)}:{two(Math.floor(left / 60_000) % 60)}:{two(Math.floor(left / 1000) % 60)}
      </b>
      <span>{new Date(KICKOFF).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} your time</span>
    </>
  );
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
            <a href="#watch">Videos</a>
            <a href="#teams">Teams</a>
            <a href="#draft">The draft</a>
            <a href="#ruleset">Rules</a>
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
            {event?.phase === "locked" ? <Kickoff /> : status.text}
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
        <a className="ggf-scroll" href="#watch" aria-label="Scroll down">
          <ChevronDown size={26} />
        </a>
      </section>

      <main className="ggf-main">
        <section id="watch" className="ggf-section">
          <SectionHead title="Watch the trailer and the draft" />
          <GGWatch />
        </section>
        {event?.teams ? <Teams event={event} teams={event.teams} /> : event && event.roster.length > 0 && <Players event={event} />}
        <Draft event={event} />
        <Rules />
        <AnthemMini anthem={anthem} showLine={!heroVisible} />
        <footer className="ggf-footer">
          <span className="ggf-footer-brush">The Great Game</span>
          <span>2026 · Road to 56 · run on GameMaster</span>
        </footer>
      </main>
    </div>
  );
}

function SectionHead({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="ggf-head">
      <h2>{title}</h2>
      {children && <p>{children}</p>}
    </header>
  );
}

function Players({ event }: { event: GGPublic }) {
  return (
    <section id="teams" className="ggf-section">
      <SectionHead title="Who's playing">
        {event.roster.length} players. Who ends up on which team is decided live in the draft. Click anyone for their Discord profile.
      </SectionHead>
      <GGRoster event={event} />
    </section>
  );
}

function Teams({ event, teams }: { event: GGPublic; teams: GGPublicTeam[] }) {
  return (
    <section id="teams" className="ggf-section">
      <SectionHead title="Seven teams of four">
        Each team plays one major and three minors on{" "}
        <a className="ggf-link" href={GG_MODS[0].link} target="_blank" rel="noreferrer">
          Road to 56
        </a>{" "}
        with{" "}
        <a className="ggf-link" href={GG_MODS[1].link} target="_blank" rel="noreferrer">
          Road to 56 RP
        </a>{" "}
        and our own{" "}
        <a className="ggf-link" href={GG_MODS[2].link} target="_blank" rel="noreferrer">
          TK RP sub-mod
        </a>
        . Click a player for their Discord profile.
      </SectionHead>
      <GGTeams event={event} teams={teams} />
    </section>
  );
}

function Draft({ event }: { event: GGPublic | null }) {
  return (
    <section id="draft" className="ggf-section">
      <SectionHead title="How the draft went">Eight steps, as they looked in the draft room: the real draws, bans and picks, with the waits cut.</SectionHead>
      <GGDraftFilm event={event} />
      {event && <Fairness fairness={event.fairness} />}
    </section>
  );
}

function Rules() {
  return (
    <section id="ruleset" className="ggf-section">
      <SectionHead title="The rules">The rules of the match, in six parts. Open the one you need. Host and referees: {GG_RULESET_HOSTS}.</SectionHead>
      <GGRuleset />
    </section>
  );
}

/** The sealed seed, folded away under the draft: the fingerprint, the seed once revealed, and a check anyone can run. */
function Fairness({ fairness: { commit, seed } }: { fairness: GGPublic["fairness"] }) {
  const [check, setCheck] = useState<"match" | "mismatch" | null>(null);
  return (
    <details className="ggf-rs-part ggf-fair">
      <summary>
        <span className="ggf-rs-icon" aria-hidden>
          <ShieldCheck size={22} strokeWidth={1.9} />
        </span>
        <span className="ggf-rs-name">
          <b>Every draw was sealed beforehand</b>
          <small>{seed ? "The secret seed is out: check it yourself" : "The secret seed stays sealed until the teams lock"}</small>
        </span>
        <ChevronDown className="ggf-rs-arrow" size={22} aria-hidden />
      </summary>
      <div className="ggf-rs-body ggf-fair-body">
        <p>
          Every ball, reel, ticket and card came from one secret seed. Its fingerprint was published before the draft, so nobody, not even the organizers, could arrange a result
          or change one afterwards. Organizers could pause, add time and fix mistakes, and every change is in the draft room&apos;s log.
        </p>
        <div className="ggf-code">
          <small>Fingerprint (SHA-256 of the seed)</small>
          <span>{commit}</span>
        </div>
        {seed && (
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
        )}
      </div>
    </details>
  );
}
