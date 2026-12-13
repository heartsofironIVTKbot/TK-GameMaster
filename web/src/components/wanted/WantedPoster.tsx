"use client";

import Link from "next/link";
import { Star } from "lucide-react";
import "@/app/greatgame/[slug]/greatgame.css";
import { brush, digit } from "@/app/greatgame/fonts";
import { Sun } from "@/components/greatgame/ggUi";
import type { WantedPoster as Poster } from "@/lib/wantedTypes";

/**
 * A player's Wanted poster, in the Great Game's retro-Miami look: a striped
 * sun setting behind a neon grid, the brush "Wanted" lettering, the player
 * with their own stars (never a tier name) and their record. Loaded only when
 * the player has a Wanted record (WantedPosterSlot), so other profiles never
 * fetch the Great Game styles.
 */
export default function WantedPoster({ poster }: { poster: Poster }) {
  const stars = poster.stars;
  return (
    <section
      className={`gg-replay-ui ${brush.variable} ${digit.variable} relative overflow-hidden rounded-xl border border-[#ff2bd6]/60 p-4 sm:p-5`}
      style={{
        background: "linear-gradient(180deg,#1a1030 0%,#2b1145 58%,#120a24 100%)",
        boxShadow: "0 0 24px rgba(255,43,214,.22), inset 0 0 40px rgba(34,229,255,.06)",
      }}
      aria-label={`Wanted poster: ${poster.name}`}
    >
      {/* The sun going down behind a neon floor grid. */}
      <div className="pointer-events-none absolute -right-6 top-3 opacity-80" aria-hidden>
        <Sun size={130} frac={1} />
      </div>
      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 h-24 opacity-40"
        style={{
          background:
            "repeating-linear-gradient(90deg, rgba(255,43,214,.55) 0 1px, transparent 1px 34px), repeating-linear-gradient(0deg, rgba(255,43,214,.55) 0 1px, transparent 1px 14px)",
          maskImage: "linear-gradient(180deg, transparent, #000 70%)",
          WebkitMaskImage: "linear-gradient(180deg, transparent, #000 70%)",
        }}
        aria-hidden
      />

      <div className="@container relative">
        <div className="gg-brush" style={{ fontSize: 40, lineHeight: 1 }}>
          Wanted
        </div>
        <p className="gg-disp mt-1 text-[11px] tracking-[0.28em] text-[#22e5ff]">Dead or puppeted</p>

        <div className="mt-4 flex items-center gap-3.5">
          {poster.avatar_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={poster.avatar_url} alt="" className="h-16 w-16 shrink-0 rounded-lg object-cover outline outline-2 outline-offset-2 outline-[#ff2bd6]" />
          ) : (
            <span className="grid h-16 w-16 shrink-0 place-items-center rounded-lg bg-[#34265a] text-2xl font-bold text-white outline outline-2 outline-offset-2 outline-[#ff2bd6]">
              {poster.name.slice(0, 1).toUpperCase()}
            </span>
          )}
          <div className="min-w-0">
            <p className="gg-disp truncate text-[24px] font-extrabold leading-none text-white">{poster.name}</p>
            <div className="mt-1.5 flex items-center gap-1.5">
              {stars !== null && stars > 0 ? (
                <span className="inline-flex items-center gap-[2px]" aria-label={`${stars} stars`} title={`${stars} ★`}>
                  {Array.from({ length: Math.min(stars, 10) }, (_, index) => (
                    <Star key={index} aria-hidden className="h-4 w-4 fill-[#ffd23f] text-[#ffd23f] drop-shadow-[0_0_4px_rgba(255,210,63,.6)]" strokeWidth={1.5} />
                  ))}
                  {stars > 10 && <span className="gg-digit ml-1 text-sm font-bold text-[#ffd23f]">{stars}</span>}
                </span>
              ) : (
                <span className="text-xs text-[#b9aee0]">{stars === null ? "Not rated yet" : "No stars yet: an easy target"}</span>
              )}
            </div>
          </div>
        </div>

        <dl className="mt-4 grid grid-cols-2 gap-2 @lg:grid-cols-4">
          <Stat label="Bounties" value={poster.collected} unit={poster.collected === 1 ? "commend" : "commends"} tone="#22e5ff" />
          <Stat label="Kills" value={poster.kills} tone="#ff2bd6" />
          <Stat label="Assists" value={poster.assists} tone="#b46bff" />
          <Stat label="Times killed" value={poster.deaths} tone="#ff5a6e" />
        </dl>

        {poster.kills_by_nation.length > 0 && (
          <div className="mt-3">
            <p className="gg-disp text-[10.5px] tracking-[0.18em] text-[#8a7fb0]">Kills by nation</p>
            <ul className="mt-1.5 flex flex-wrap gap-1.5">
              {poster.kills_by_nation.map((entry) => (
                <li key={entry.nation} className="rounded-full border border-[#4a3a7a] bg-[#120a24]/80 px-2.5 py-0.5 text-[12px] text-[#efe9ff]">
                  {entry.nation}
                  {entry.count > 1 && <span className="gg-digit ml-1 text-[11px] text-[#ff7ae6]">×{entry.count}</span>}
                </li>
              ))}
            </ul>
          </div>
        )}

        {poster.last_kill && (
          <p className="mt-3 text-[11.5px] text-[#b9aee0]">
            Last kill: <b className="text-white">{poster.last_kill.victim_nation}</b>
            {poster.last_kill.game_name ? ` in ${poster.last_kill.game_name}` : ""},{" "}
            {new Date(poster.last_kill.at * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}
          </p>
        )}

        <Link href="/wanted" className="mt-3 inline-block text-[12px] font-semibold text-[#22e5ff] hover:underline">
          Wanted Hall of Fame →
        </Link>
      </div>
    </section>
  );
}

function Stat({ label, value, unit, tone }: { label: string; value: number; unit?: string; tone: string }) {
  return (
    <div className="rounded-lg border border-[#34265a] bg-[#0b0618]/75 px-3 py-2">
      <dt className="gg-disp text-[10px] tracking-[0.16em] text-[#8a7fb0]">{label}</dt>
      <dd className="gg-digit mt-0.5 text-[22px] font-extrabold leading-none" style={{ color: tone, textShadow: `0 0 10px ${tone}66` }}>
        {value}
        {unit && <span className="ml-1 font-sans text-[11px] font-semibold text-[#b9aee0]">{unit}</span>}
      </dd>
    </div>
  );
}
