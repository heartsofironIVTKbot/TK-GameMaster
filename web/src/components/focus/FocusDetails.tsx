/* eslint-disable @next/next/no-img-element -- small game pictures, already WebP */
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, type CSSProperties, type Ref } from "react";
import { besideFocus, DETAILS_WIDTH } from "@/lib/focusTrees/beside";
import type { Camera, Size } from "@/lib/focusTrees/camera";
import type { FocusEntry } from "@/lib/focusTrees/types";
import { Abandoned, Effects, Names, Part, Requirements, stateOf, type Neighbors } from "./FocusFacts";
import { BAR, LOOK, PANEL, TYPEWRITER } from "./look";
import { TipLines, TipText } from "./TipText";

export interface FocusDetailsHandle {
  /** The tree was moved or zoomed. */
  follow: (camera: Camera, size: Size) => void;
}

interface FocusDetailsProps extends Neighbors {
  ref: Ref<FocusDetailsHandle>;
  /** Where the tree is right now; null before it is drawn. */
  view: () => { camera: Camera; size: Size } | null;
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

/** The tree starts this far from the edges of what holds it. */
const FRAME = 12;

/** The clicked focus: right next to it, or over the lower half on phones. */
export default function FocusDetails({ ref, view, focus, icon, kinds, leadsTo, onClose, ...neighbors }: FocusDetailsProps) {
  const box = useRef<HTMLElement | null>(null);
  const body = useRef<HTMLDivElement | null>(null);
  const follow = (camera: Camera, size: Size) => {
    if (!box.current) return;
    const { offsetWidth: width, offsetHeight: height } = box.current;
    const { x, y } = besideFocus(focus, camera, { width, height }, size);
    // Phones leave this out (max-sm:transform-none).
    box.current.style.transform = `translate(${x + FRAME}px, ${y + FRAME}px)`;
  };
  useImperativeHandle(ref, () => ({ follow }));
  useLayoutEffect(() => {
    const now = view();
    if (now) follow(now.camera, now.size);
  });
  useEffect(() => {
    body.current?.scrollTo({ top: 0 });
    // A link that led here is gone now, and the keyboard with it.
    if (document.activeElement === document.body) body.current?.focus({ preventScroll: true });
  }, [focus.id]);
  const { text, color } = standing(focus);
  return (
    <section
      ref={box}
      aria-label={focus.name}
      className="absolute inset-x-0 bottom-0 z-20 flex max-h-[56%] flex-col p-1.5 text-[13.5px] leading-[1.4] text-[#efe9dc] max-sm:transform-none! sm:inset-x-auto sm:bottom-auto sm:left-0 sm:top-0 sm:max-h-[min(calc(100%-2.5rem),680px)] sm:w-(--wide)"
      style={{ ...PANEL, "--wide": `${DETAILS_WIDTH}px` } as CSSProperties}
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
