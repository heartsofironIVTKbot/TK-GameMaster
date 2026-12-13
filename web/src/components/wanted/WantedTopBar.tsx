"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import "@/app/greatgame/[slug]/greatgame.css";
import { brush, digit } from "@/app/greatgame/fonts";
import GGMusic from "@/components/greatgame/GGMusic";
import { preferMusicOff } from "@/components/greatgame/ggPlaylist";
import type { WantedBoard } from "@/lib/wantedTypes";

/**
 * A Wanted game's map header in the Great Game look: the brushed steel band
 * with its running LEDs and the neon edge, and a notch hanging under the
 * middle that shows the Most Wanted nation and the commends still on the
 * board. The map's own buttons sit on top of it unchanged (TopBar's `skin`).
 * Loaded only for Wanted games (next/dynamic), so other maps never fetch the
 * Great Game styles.
 */

const BAND_H = 56;
const NOTCH_W = 340;
const NOTCH_H = 112;
const NOTCH_SLOPE = 30;

/** The neon edge: along the band's bottom, down and around the notch, on to the right edge. */
function neonPath(width: number): string {
  const left = width / 2 - NOTCH_W / 2;
  const right = width / 2 + NOTCH_W / 2;
  return `M0 ${BAND_H} H${left} L${left + NOTCH_SLOPE} ${NOTCH_H} H${right - NOTCH_SLOPE} L${right} ${BAND_H} H${width}`;
}

const SCOPE = `gg-replay-ui ${brush.variable} ${digit.variable}`;

export default function WantedTopBar({ board, onFocus }: { board: WantedBoard | null; onFocus?: (nation: string) => void }) {
  const box = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const element = box.current;
    if (!element) return undefined;
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // The top bounty still open (a claimed one drops out), and what's left on the whole board.
  const open = board?.nations.filter((nation) => nation.left > 0) ?? [];
  const top = open[0] ?? null;
  const left = board?.nations.reduce((sum, nation) => sum + nation.left, 0) ?? 0;
  const ended = board?.phase === "ended";

  return (
    <div ref={box} className={`${SCOPE} pointer-events-none absolute inset-0`} aria-hidden={false}>
      {/* The band behind the map's buttons. */}
      <div className="gg-steel absolute inset-0" />
      <div className="gg-leds absolute inset-x-0 top-[3px]" aria-hidden>
        <div className="gg-leds-win">
          <div className="gg-leds-lit" />
        </div>
      </div>

      {/* Phones: no notch, just the neon line under the band. */}
      <div className="absolute inset-x-0 bottom-0 h-[2px] bg-[#ff2bd6] shadow-[0_0_10px_#ff2bd6] sm:hidden" aria-hidden />

      {width > 0 && (
        <div className="hidden sm:block">
          {/* The notch, its slopes starting at the band's edge. */}
          <div
            className="absolute left-1/2 top-0 -translate-x-1/2"
            style={{
              width: NOTCH_W,
              height: NOTCH_H,
              background: "linear-gradient(180deg,#2b2542,#1a1630)",
              clipPath: `polygon(0 0,100% 0,100% ${BAND_H}px,${NOTCH_W - NOTCH_SLOPE}px 100%,${NOTCH_SLOPE}px 100%,0 ${BAND_H}px)`,
            }}
          />
          <svg className="gg-neon-glow absolute left-0 top-0 overflow-visible" width={width} height={NOTCH_H + 8} aria-hidden>
            <path d={neonPath(width)} fill="none" stroke="#ff2bd6" strokeOpacity=".7" strokeWidth="7" strokeLinejoin="round" />
          </svg>
          <svg className="absolute left-0 top-0 overflow-visible" width={width} height={NOTCH_H + 8} aria-hidden>
            <path d={neonPath(width)} fill="none" stroke="#ff2bd6" strokeWidth="2.5" strokeLinejoin="round" />
          </svg>

          {/* In the notch, under the game's name: the Most Wanted nation. */}
          <button
            type="button"
            onClick={() => top && onFocus?.(top.nation)}
            disabled={!top}
            className="pointer-events-auto absolute left-1/2 flex -translate-x-1/2 items-center gap-2.5 px-2 text-left disabled:cursor-default"
            style={{ top: BAND_H + 2, width: NOTCH_W - 2 * NOTCH_SLOPE, height: NOTCH_H - BAND_H - 6 }}
            title={top ? `${top.nation}: ${top.rating}★, ${top.left} commend${top.left === 1 ? "" : "s"} on its head. Click to show it on the map.` : undefined}
          >
            {top ? (
              <>
                {top.player?.avatar_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={top.player.avatar_url} alt="" className="h-8 w-8 shrink-0 rounded-full object-cover outline outline-2 outline-[#ff2bd6]" />
                ) : (
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#2b2542] text-sm font-bold outline outline-2 outline-[#ff2bd6]">
                    {(top.player?.name ?? "?").slice(0, 1).toUpperCase()}
                  </span>
                )}
                <span className="min-w-0 flex-1 leading-tight">
                  <span className="gg-disp block text-[10px] tracking-[0.18em] text-[#ff7ae6]">Most Wanted</span>
                  <span className="block truncate text-[13px] font-bold text-white">{top.nation}</span>
                  <span className="block truncate text-[10.5px] text-[#b9aee0]">
                    {top.player?.name ?? "?"}
                    {top.coops.length > 0 ? ` + ${top.coops.length}` : ""}
                  </span>
                </span>
                <span className="shrink-0 text-right leading-tight">
                  <span className="gg-digit block text-[15px] font-extrabold text-[#ffd23f]" aria-label={`${top.rating} stars`}>
                    {top.rating}★
                  </span>
                  <span className="gg-digit block text-[11px] font-bold text-[#22e5ff]">
                    {top.left} commend{top.left === 1 ? "" : "s"}
                  </span>
                </span>
              </>
            ) : (
              <span className="w-full text-center leading-tight">
                <span className="gg-disp block text-[10px] tracking-[0.18em] text-[#ff7ae6]">Wanted</span>
                <span className="block text-[12px] text-[#b9aee0]">
                  {!board || board.nations.length === 0 ? "No bounties yet" : ended ? "Game over: every bounty is closed" : "Every bounty has been claimed"}
                </span>
              </span>
            )}
          </button>
          {top && (
            <span
              className="gg-digit pointer-events-none absolute left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full border border-[#4a3a7a] bg-[#120a24]/90 px-2.5 py-0.5 text-[10px] text-[#b9aee0]"
              style={{ top: NOTCH_H + 5 }}
            >
              {left} commend{left === 1 ? "" : "s"} on the board
            </span>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * The Great Game music button and player, for the map header's right side.
 * Off until the viewer turns it on (their choice is remembered after that).
 */
export function WantedMusic() {
  const clock = useCallback(() => Date.now(), []);
  // Before the player first reads the switch (this module only ever runs in the browser).
  useState(() => {
    preferMusicOff();
    return true;
  });
  return (
    <div className={`${SCOPE} hidden sm:block`}>
      <GGMusic clock={clock} duck={false} />
    </div>
  );
}
