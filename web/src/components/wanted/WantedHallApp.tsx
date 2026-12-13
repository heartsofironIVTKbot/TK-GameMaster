"use client";

import Link from "next/link";
import { Crosshair, Crown, HeartCrack, Handshake, Skull, Star, Swords, Timer, Trophy, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import "@/app/greatgame/[slug]/greatgame.css";
import { brush, digit } from "@/app/greatgame/fonts";
import { Sun } from "@/components/greatgame/ggUi";
import SiteHeader from "@/components/site/SiteHeader";
import { Spinner } from "@/components/schedule/ui";
import WantedPosterSlot from "./WantedPosterSlot";
import type { WantedHall, WantedHallGame, WantedHallPerson, WantedHallRow } from "@/lib/wantedTypes";

const PINK = "#ff2bd6";
const CYAN = "#22e5ff";
const GOLD = "#ffd23f";
const VIOLET = "#b46bff";
const RED = "#ff5a6e";

/**
 * The Wanted Hall of Fame (docs/wanted-system.md, v3): the server's Wanted
 * games in the Great Game's retro-Miami look. Leaderboards, records and every
 * game's kills in order. Public, like the map. Clicking a player shows their
 * Wanted poster.
 */
export default function WantedHallApp() {
  const [hall, setHall] = useState<WantedHall | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [poster, setPoster] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/wanted/hall", { cache: "no-store" })
      .then(async (response) => {
        const body = (await response.json().catch(() => ({}))) as { hall?: WantedHall; error?: string };
        if (cancelled) return;
        if (!response.ok || !body.hall) setError(body.error ?? "The Hall of Fame couldn't load. Try again in a moment.");
        else setHall(body.hall);
      })
      .catch(() => !cancelled && setError("The Hall of Fame couldn't load. Try again in a moment."));
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="min-h-screen bg-[#0b0618]">
      <SiteHeader page="wanted" title="Wanted" subtitle="Hall of Fame" />
      <main className={`gg-replay-ui ${brush.variable} ${digit.variable} mx-auto max-w-[1200px] px-4 pb-16 pt-6 sm:px-6`}>
        <Hero hall={hall} />
        {error && <p className="mt-6 rounded-lg border border-[#ff5a6e]/50 bg-[#2a0b18] px-4 py-3 text-sm text-[#ffc2cb]">{error}</p>}
        {!hall && !error && (
          <div className="mt-10 flex justify-center">
            <Spinner />
          </div>
        )}
        {hall && (hall.totals.games === 0 ? <Empty /> : <Hall hall={hall} onPick={setPoster} />)}
      </main>
      {poster && <PosterDialog playerId={poster} onClose={() => setPoster(null)} />}
    </div>
  );
}

function Hero({ hall }: { hall: WantedHall | null }) {
  return (
    <section
      className="relative overflow-hidden rounded-2xl border border-[#ff2bd6]/50 px-5 pb-6 pt-5 sm:px-8 sm:pb-8"
      style={{
        background: "linear-gradient(180deg,#1a1030 0%,#2b1145 62%,#120a24 100%)",
        boxShadow: "0 0 32px rgba(255,43,214,.2), inset 0 0 60px rgba(34,229,255,.05)",
      }}
    >
      <div className="pointer-events-none absolute right-10 top-4 hidden opacity-85 sm:block" aria-hidden>
        <Sun size={170} frac={1} />
      </div>
      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 h-28 opacity-40"
        style={{
          background:
            "repeating-linear-gradient(90deg, rgba(255,43,214,.55) 0 1px, transparent 1px 40px), repeating-linear-gradient(0deg, rgba(255,43,214,.55) 0 1px, transparent 1px 16px)",
          maskImage: "linear-gradient(180deg, transparent, #000 70%)",
          WebkitMaskImage: "linear-gradient(180deg, transparent, #000 70%)",
        }}
        aria-hidden
      />
      <div className="relative">
        <p className="gg-disp text-[12px] tracking-[0.32em] text-[#22e5ff]">Wanted · dead or puppeted</p>
        <h1 className="gg-brush mt-1" style={{ fontSize: "clamp(44px, 8vw, 76px)", lineHeight: 1 }}>
          Hall of Fame
        </h1>
        <p className="mt-2 max-w-xl text-sm text-[#cfc6ee]">
          Every Wanted game on this server: who&apos;s most wanted, who collects the bounties, and who keeps getting killed.
        </p>
        <dl className="mt-5 flex flex-wrap gap-2.5">
          <Total label="Wanted games" value={hall?.totals.games} tone={PINK} />
          <Total label="Kills" value={hall?.totals.kills} tone={RED} />
          <Total label="Commends paid" value={hall?.totals.commends} tone={CYAN} />
        </dl>
      </div>
    </section>
  );
}

function Total({ label, value, tone }: { label: string; value: number | undefined; tone: string }) {
  return (
    <div className="rounded-lg border border-[#34265a] bg-[#0b0618]/80 px-4 py-2.5">
      <dt className="gg-disp text-[10.5px] tracking-[0.16em] text-[#8a7fb0]">{label}</dt>
      <dd className="gg-digit mt-0.5 text-[26px] font-extrabold leading-none" style={{ color: tone, textShadow: `0 0 12px ${tone}66` }}>
        {value ?? "–"}
      </dd>
    </div>
  );
}

function Empty() {
  return (
    <div className="mt-8 rounded-xl border border-[#34265a] bg-[#120a24] px-6 py-10 text-center">
      <Crosshair aria-hidden className="mx-auto h-8 w-8 text-[#ff7ae6]" />
      <p className="gg-disp mt-3 text-lg text-white">No Wanted games yet</p>
      <p className="mt-1 text-sm text-[#b9aee0]">Once a host runs a Wanted game, its bounties and kills show up here.</p>
    </div>
  );
}

function Hall({ hall, onPick }: { hall: WantedHall; onPick: (id: string) => void }) {
  const { records, boards } = hall;
  return (
    <>
      <SectionTitle>Records</SectionTitle>
      <div className="grid gap-3 md:grid-cols-3">
        <Record
          icon={<Trophy className="h-5 w-5" />}
          tone={GOLD}
          title="Biggest bounty"
          person={records.biggest_bounty}
          onPick={onPick}
          big={records.biggest_bounty ? `${records.biggest_bounty.commends}` : null}
          unit={records.biggest_bounty?.commends === 1 ? "commend" : "commends"}
          detail={
            records.biggest_bounty
              ? `for ${records.biggest_bounty.victim_nation}${records.biggest_bounty.game_name ? ` in ${records.biggest_bounty.game_name}` : ""}`
              : null
          }
        />
        <Record
          icon={<Swords className="h-5 w-5" />}
          tone={PINK}
          title="Most kills in one game"
          person={records.most_kills_in_game}
          onPick={onPick}
          big={records.most_kills_in_game ? `${records.most_kills_in_game.kills}` : null}
          unit={records.most_kills_in_game?.kills === 1 ? "kill" : "kills"}
          detail={records.most_kills_in_game?.game_name ? `in ${records.most_kills_in_game.game_name}` : null}
        />
        <Record
          icon={<Timer className="h-5 w-5" />}
          tone={CYAN}
          title="Longest at #1 Most Wanted"
          person={records.longest_on_top}
          onPick={onPick}
          big={records.longest_on_top ? duration(records.longest_on_top.seconds) : null}
          unit=""
          detail={records.longest_on_top ? (records.longest_on_top.current ? "and still on top" : "most stars on the server") : null}
        />
      </div>

      <SectionTitle>Leaderboards</SectionTitle>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Board title="Most Wanted" hint="Their own stars now" icon={<Star className="h-4 w-4" />} tone={GOLD} rows={boards.stars} unit="★" onPick={onPick} />
        <Board title="Bounty hunters" hint="Commends collected" icon={<Crown className="h-4 w-4" />} tone={CYAN} rows={boards.collected} unit="" onPick={onPick} />
        <Board title="Most kills" hint="Peace deals won as the killer" icon={<Skull className="h-4 w-4" />} tone={PINK} rows={boards.kills} unit="" onPick={onPick} />
        <Board title="Best helpers" hint="Kills helped with" icon={<Handshake className="h-4 w-4" />} tone={VIOLET} rows={boards.assists} unit="" onPick={onPick} />
        <Board title="Most killed" hint="Times their nation was killed" icon={<HeartCrack className="h-4 w-4" />} tone={RED} rows={boards.deaths} unit="" onPick={onPick} />
      </div>

      <SectionTitle>Wanted games</SectionTitle>
      <div className="space-y-3">
        {hall.games.map((game) => (
          <GameCard key={game.game_id} game={game} onPick={onPick} />
        ))}
      </div>
    </>
  );
}

function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <h2 className="gg-disp mb-3 mt-8 flex items-center gap-3 text-[15px] tracking-[0.22em] text-[#ff7ae6]">
      {children}
      <span className="h-px flex-1 bg-gradient-to-r from-[#ff2bd6]/60 to-transparent" aria-hidden />
    </h2>
  );
}

function Face({ person, size = 32 }: { person: WantedHallPerson; size?: number }) {
  return person.avatar_url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={person.avatar_url} alt="" className="shrink-0 rounded-md object-cover" style={{ width: size, height: size }} />
  ) : (
    <span className="grid shrink-0 place-items-center rounded-md bg-[#34265a] text-sm font-bold text-white" style={{ width: size, height: size }}>
      {person.name.slice(0, 1).toUpperCase()}
    </span>
  );
}

function PersonButton({ person, onPick, className = "" }: { person: WantedHallPerson; onPick: (id: string) => void; className?: string }) {
  return (
    <button
      type="button"
      onClick={() => onPick(person.user_id)}
      className={`min-w-0 truncate text-left font-semibold text-white underline-offset-2 hover:text-[#ff7ae6] hover:underline ${className}`}
      title={`${person.name}'s Wanted poster`}
    >
      {person.name}
    </button>
  );
}

function Record({
  icon,
  tone,
  title,
  person,
  big,
  unit,
  detail,
  onPick,
}: {
  icon: ReactNode;
  tone: string;
  title: string;
  person: WantedHallPerson | null;
  big: string | null;
  unit: string;
  detail: string | null;
  onPick: (id: string) => void;
}) {
  return (
    <div className="rounded-xl border bg-[#120a24] p-4" style={{ borderColor: `${tone}55`, boxShadow: `inset 0 0 24px ${tone}12` }}>
      <p className="gg-disp flex items-center gap-2 text-[11px] tracking-[0.18em]" style={{ color: tone }}>
        {icon}
        {title}
      </p>
      {person && big ? (
        <>
          <p className="gg-digit mt-2 text-[30px] font-extrabold leading-none" style={{ color: tone, textShadow: `0 0 12px ${tone}66` }}>
            {big}
            {unit && <span className="ml-1.5 font-sans text-sm font-semibold text-[#b9aee0]">{unit}</span>}
          </p>
          <div className="mt-3 flex items-center gap-2.5">
            <Face person={person} />
            <div className="min-w-0 leading-tight">
              <PersonButton person={person} onPick={onPick} className="block text-sm" />
              {detail && <p className="truncate text-[11.5px] text-[#b9aee0]">{detail}</p>}
            </div>
          </div>
        </>
      ) : (
        <p className="mt-3 text-sm text-[#8a7fb0]">Nobody yet.</p>
      )}
    </div>
  );
}

function Board({
  title,
  hint,
  icon,
  tone,
  rows,
  unit,
  onPick,
}: {
  title: string;
  hint: string;
  icon: ReactNode;
  tone: string;
  rows: WantedHallRow[];
  unit: string;
  onPick: (id: string) => void;
}) {
  return (
    <section className="rounded-xl border border-[#34265a] bg-[#120a24]">
      <header className="flex items-center gap-2 border-b border-[#34265a] px-4 py-2.5">
        <span style={{ color: tone }}>{icon}</span>
        <span className="leading-tight">
          <span className="gg-disp block text-[13px] tracking-[0.14em] text-white">{title}</span>
          <span className="block text-[11px] text-[#8a7fb0]">{hint}</span>
        </span>
      </header>
      {rows.length === 0 ? (
        <p className="px-4 py-4 text-sm text-[#8a7fb0]">Nobody yet.</p>
      ) : (
        <ol className="divide-y divide-[#24183f]">
          {rows.map((row, index) => (
            <li key={row.user_id} className="flex items-center gap-2.5 px-4 py-2">
              <span
                className="gg-digit w-5 shrink-0 text-center text-[13px] font-bold"
                style={{ color: index === 0 ? GOLD : index < 3 ? "#e7dcff" : "#8a7fb0" }}
              >
                {index + 1}
              </span>
              <Face person={row} size={26} />
              <PersonButton person={row} onPick={onPick} className="flex-1 text-[13.5px]" />
              <span className="gg-digit shrink-0 text-[15px] font-extrabold" style={{ color: tone }}>
                {row.value}
                {unit}
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

const PHASE_LABELS: Record<WantedHallGame["phase"], { label: string; tone: string }> = {
  announced: { label: "Upcoming", tone: GOLD },
  live: { label: "Live", tone: "#3fe08a" },
  ended: { label: "Ended", tone: "#8a7fb0" },
  cancelled: { label: "Cancelled", tone: RED },
};

function GameCard({ game, onPick }: { game: WantedHallGame; onPick: (id: string) => void }) {
  const phase = PHASE_LABELS[game.phase];
  return (
    <article className="rounded-xl border border-[#34265a] bg-[#120a24] p-4">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3 className="gg-disp text-[17px] text-white">{game.name}</h3>
        <span className="rounded-full border px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-wider" style={{ color: phase.tone, borderColor: `${phase.tone}66` }}>
          {phase.label}
        </span>
        <span className="text-xs text-[#8a7fb0]">
          {game.mode}
          {game.at ? ` · ${new Date(game.at * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}` : ""}
        </span>
        {game.phase !== "ended" && (
          <Link href={`/map?game=${game.game_id}`} className="ml-auto text-xs font-semibold text-[#22e5ff] hover:underline">
            Open the map →
          </Link>
        )}
      </div>

      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <div className="flex items-center gap-2.5 rounded-lg border border-[#24183f] bg-[#0b0618]/70 px-3 py-2">
          <Star aria-hidden className="h-4 w-4 shrink-0 fill-[#ffd23f] text-[#ffd23f]" />
          {game.top_wanted ? (
            <span className="min-w-0 text-[13px] leading-tight text-[#cfc6ee]">
              <span className="block text-[10.5px] uppercase tracking-wider text-[#8a7fb0]">#1 Most Wanted at the start</span>
              <b className="text-white">{game.top_wanted.nation}</b> ({game.top_wanted.rating}★, {game.top_wanted.bounty} {game.top_wanted.bounty === 1 ? "commend" : "commends"})
              {game.top_wanted.player && (
                <>
                  {" · "}
                  <PersonButton person={game.top_wanted.player} onPick={onPick} className="inline" />
                </>
              )}
            </span>
          ) : (
            <span className="text-[13px] text-[#8a7fb0]">Nobody reserved yet.</span>
          )}
        </div>
        <div className="flex items-center gap-2.5 rounded-lg border border-[#24183f] bg-[#0b0618]/70 px-3 py-2">
          <Crown aria-hidden className="h-4 w-4 shrink-0 text-[#22e5ff]" />
          {game.top_earner ? (
            <span className="min-w-0 text-[13px] leading-tight text-[#cfc6ee]">
              <span className="block text-[10.5px] uppercase tracking-wider text-[#8a7fb0]">Top bounty hunter</span>
              <PersonButton person={game.top_earner} onPick={onPick} className="inline" /> · {game.top_earner.commends}{" "}
              {game.top_earner.commends === 1 ? "commend" : "commends"}
            </span>
          ) : (
            <span className="text-[13px] text-[#8a7fb0]">No bounties collected.</span>
          )}
        </div>
      </div>

      {game.kills.length > 0 ? (
        <ol className="mt-3 space-y-1.5 border-l-2 border-[#ff2bd6]/40 pl-4">
          {game.kills.map((kill, index) => (
            <li key={`${kill.at}-${index}`} className="relative text-[13px] text-[#cfc6ee]">
              <span className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-[#ff2bd6] shadow-[0_0_6px_#ff2bd6]" aria-hidden />
              {kill.killer ? <PersonButton person={kill.killer} onPick={onPick} className="inline" /> : "Someone"}
              {kill.killer_nation ? ` (${kill.killer_nation})` : ""} killed <b className="text-white">{kill.victim_nation}</b>
              {kill.helpers > 0 ? `, with ${kill.helpers} helper${kill.helpers === 1 ? "" : "s"}` : ""}
              {kill.commends > 0 && <span className="gg-digit ml-1.5 text-[12px] font-bold text-[#22e5ff]">+{kill.commends}</span>}
            </li>
          ))}
        </ol>
      ) : (
        <p className="mt-3 text-[13px] text-[#8a7fb0]">{game.phase === "announced" ? "Not started yet." : "No kills recorded."}</p>
      )}
    </article>
  );
}

function PosterDialog({ playerId, onClose }: { playerId: string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return createPortal(
    <div className="fixed inset-0 z-[6000] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Wanted poster">
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 bg-[#05020c]/80" />
      <div className="relative w-full max-w-[560px]">
        <button
          type="button"
          onClick={onClose}
          className="absolute -top-10 right-0 grid h-8 w-8 place-items-center rounded-full border border-[#4a3a7a] bg-[#120a24] text-white"
          aria-label="Close"
        >
          <X aria-hidden className="h-4 w-4" />
        </button>
        <WantedPosterSlot playerId={playerId} />
      </div>
    </div>,
    document.body,
  );
}

function duration(seconds: number): string {
  const days = Math.floor(seconds / 86400);
  if (days >= 1) return `${days}d ${Math.floor((seconds % 86400) / 3600)}h`;
  const hours = Math.floor(seconds / 3600);
  if (hours >= 1) return `${hours}h ${Math.floor((seconds % 3600) / 60)}m`;
  return `${Math.max(1, Math.floor(seconds / 60))}m`;
}
