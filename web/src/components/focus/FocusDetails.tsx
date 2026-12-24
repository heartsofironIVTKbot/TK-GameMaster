/* eslint-disable @next/next/no-img-element -- small game pictures, already WebP */
import { useEffect, useRef } from "react";
import type { FocusEntry } from "@/lib/focusTrees/types";
import { Abandoned, Effects, Names, Part, Requirements, stateOf, type Neighbors } from "./FocusFacts";
import { BAR, LOOK, PANEL, TYPEWRITER } from "./look";
import { TipLines, TipText } from "./TipText";

interface FocusDetailsProps extends Neighbors {
  focus: FocusEntry;
  icon: string | null;
  kinds: readonly string[];
  leadsTo: readonly string[];
  onClose: () => void;
}

/** Where the focus stands on the day the tree shows. */
function standing(focus: FocusEntry): { text: string; color: string } {
  const state = stateOf(focus);
  if (state === "done") return { text: "Completed", color: "#ffbd00" };
  if (state === "open") return { text: "Can be started right away", color: "#6fdc78" };
  // Nothing it asks for is missing for sure.
  if (focus.needs.length === 0 && focus.available.every(({ met }) => met !== false)) return { text: "Depends on how the game goes", color: "#d8cfbd" };
  return { text: "Not available yet", color: "#ff7a7a" };
}

/** The clicked focus: beside the tree, or over its lower half on phones. */
export default function FocusDetails({ focus, icon, kinds, leadsTo, onClose, ...neighbors }: FocusDetailsProps) {
  const body = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    body.current?.scrollTo({ top: 0 });
    // A link that led here is gone now, and the keyboard with it.
    if (document.activeElement === document.body) body.current?.focus({ preventScroll: true });
  }, [focus.id]);
  const { text, color } = standing(focus);
  return (
    <section
      aria-label={focus.name}
      className="absolute inset-x-0 bottom-0 z-20 flex max-h-[56%] flex-col p-1.5 text-[13.5px] leading-[1.4] text-[#efe9dc] sm:inset-x-auto sm:bottom-auto sm:right-5 sm:top-5 sm:max-h-[calc(100%-2.5rem)] sm:w-[400px]"
      style={PANEL}
    >
      <header className="flex shrink-0 items-center gap-2 border-b border-black/50 bg-black/25 py-1 pl-3 pr-1 sm:pl-12">
        <h3 className="min-w-0 flex-1 text-balance text-[19px] leading-tight sm:text-center sm:text-[21px]" style={TYPEWRITER} aria-live="polite">
          {focus.name}
        </h3>
        <button type="button" aria-label="Close this focus" title="Close" onClick={onClose} className="size-10 shrink-0 self-start bg-center bg-no-repeat hover:brightness-125 focus-visible:outline-2 focus-visible:outline-[#ffbd00]" style={{ backgroundImage: `url("${LOOK.close}")` }} />
      </header>
      {/* `relative`: the marks' hidden words scroll along instead of sticking out. */}
      <div ref={body} tabIndex={-1} className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain outline-none [scrollbar-color:#6b6458_transparent] [scrollbar-width:thin]">
        <div className="flex gap-3 bg-black/20 p-3">
          <div className="flex w-[104px] shrink-0 items-center justify-center">{icon && <img src={icon} alt="" className="max-h-[92px] w-auto max-w-full" />}</div>
          <div className="min-w-0 flex-1 space-y-2">
            <p className="border border-white/25 bg-black/45 px-2 py-0.5 text-center font-bold text-white">
              {focus.days} {focus.days === 1 ? "day" : "days"}
            </p>
            <p className="text-center text-[13px]" style={{ color }}>
              {text}
            </p>
          </div>
        </div>
        <div className="space-y-3 p-3">
          <Requirements focus={focus} {...neighbors} />
          {focus.description && (
            <p className="whitespace-pre-line text-pretty py-1 text-center text-white">
              <TipText text={focus.description} />
            </p>
          )}
          <h4 className="mx-3 py-1 text-center font-bold text-white" style={BAR}>
            Effect
          </h4>
          <Effects focus={focus} />
          <Abandoned focus={focus} />
          {focus.bypass.length > 0 && (
            <Part title="Skipped when:">
              <TipLines lines={focus.bypass} marks />
            </Part>
          )}
          {leadsTo.length > 0 && (
            <Part title="Leads to:">
              <Names ids={leadsTo} nameOf={neighbors.nameOf} onGo={neighbors.onGo} />
            </Part>
          )}
          {kinds.length > 0 && <p className="text-[#b0b0b0]">Filters: {kinds.join(", ")}</p>}
        </div>
      </div>
    </section>
  );
}
