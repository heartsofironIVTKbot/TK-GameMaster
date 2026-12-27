"use client";

import { Pause, Play } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { GGPublic } from "@/lib/greatGame/public";
import { draftRules } from "../GGInfoPanel";

/**
 * "How the draft went" on the front page: the draft room itself, filmed from the
 * replay of the real night (every ball, card, ban and pick as it fell, with the
 * waits cut), one short silent film per step, and that step's rule under it.
 *
 * The films play one after another while they're on screen; only the one that's
 * showing is loaded. They live under /maps/ because that's what the CDN keeps
 * for a year: a changed film gets a new number.
 */

const FILMS = ["drum", "reel", "vice", "recruits", "bans", "draft", "assign", "locked"];
const film = (name: string, kind: "mp4" | "webp") => `/maps/greatgame/draft/${name}-1.${kind}`;

export default function GGDraftFilm({ event }: { event: GGPublic | null }) {
  const steps = useMemo(
    () => draftRules(event?.timers ?? { ban: 90, pick: 90, assign: 600 }, event?.onTimeout ?? { ban: "wait", pick: "wait", assign: "random" }, event?.counts.teams ?? 7),
    [event?.timers, event?.onTimeout, event?.counts.teams],
  );
  const [step, setStep] = useState(0);
  const [progress, setProgress] = useState(0);
  /** The section is close: worth loading the film. */
  const [near, setNear] = useState(false);
  const [visible, setVisible] = useState(false);
  /** Paused by the viewer (or never started, for viewers who asked for less motion). */
  const [held, setHeld] = useState(false);
  const box = useRef<HTMLDivElement | null>(null);
  const video = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const element = box.current;
    if (!element) return undefined;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const close = new IntersectionObserver(([entry]) => entry.isIntersecting && setNear(true), { rootMargin: "500px 0px" });
    const seen = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { threshold: 0.35 });
    close.observe(element);
    seen.observe(element);
    const id = reduce ? window.setTimeout(() => setHeld(true), 0) : 0;
    return () => {
      close.disconnect();
      seen.disconnect();
      window.clearTimeout(id);
    };
  }, []);

  const running = near && visible && !held;
  useEffect(() => {
    if (running) void video.current?.play().catch(() => {});
    else video.current?.pause();
  }, [running, step]);

  const show = (next: number) => {
    setProgress(0);
    setStep(next);
  };
  const current = steps[step];

  return (
    <div className="ggfs" ref={box}>
      <ol className="ggfs-list">
        {steps.map((entry, i) => (
          <li key={entry.title}>
            <button
              type="button"
              className={`ggfs-item ${i === step ? "is-on" : ""}`}
              onClick={() => {
                show(i);
                setHeld(false);
              }}
              aria-current={i === step ? "step" : undefined}
              aria-label={`Step ${i + 1}: ${entry.title}`}
            >
              <span className="ggfs-item-n">{i + 1}</span>
              <b>{entry.title}</b>
              {i === step && <i className="ggfs-progress" style={{ transform: `scaleX(${progress})` }} />}
            </button>
          </li>
        ))}
      </ol>
      <div className="ggfs-screen">
        <video
          key={FILMS[step]}
          ref={video}
          src={near ? film(FILMS[step], "mp4") : undefined}
          poster={near ? film(FILMS[step], "webp") : undefined}
          muted
          playsInline
          preload="none"
          aria-label={`Step ${step + 1} of the draft, ${current.title}, as it looked in the draft room`}
          onClick={() => setHeld(!held)}
          onTimeUpdate={(e) => setProgress(e.currentTarget.duration ? e.currentTarget.currentTime / e.currentTarget.duration : 0)}
          onEnded={() => show((step + 1) % steps.length)}
        />
        <button type="button" className={`ggfs-pause ${held ? "is-held" : ""}`} onClick={() => setHeld(!held)} aria-label={held ? "Play the film" : "Pause the film"}>
          {held ? <Play size={22} fill="currentColor" /> : <Pause size={16} fill="currentColor" />}
        </button>
      </div>
      <p className="ggfs-caption">
        <b>{current.title}</b> {current.text}
      </p>
    </div>
  );
}
