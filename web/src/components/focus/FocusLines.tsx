import { memo, useMemo } from "react";
import { touches, type Box, type Line, type Rivals } from "@/lib/focusTrees/layout";
import { LOOK } from "./look";

/** The colours of the game's own line pictures. */
const MET = { core: "#85c88b", edge: "#4ca854" };
const WAITING = { core: "#a5bacf", edge: "#607995" };

function Stroke({ path, color, dots = false }: { path: string; color: { core: string; edge: string }; dots?: boolean }) {
  if (!path) return null;
  return (
    <>
      <path d={path} stroke={color.edge} strokeOpacity={0.4} style={{ strokeWidth: "calc(var(--line) * 2px)" }} strokeDasharray={dots ? "4 4" : undefined} strokeDashoffset={dots ? 1 : undefined} />
      <path d={path} stroke={color.core} style={{ strokeWidth: "calc(var(--line) * 1px)" }} strokeDasharray={dots ? "2 6" : undefined} />
    </>
  );
}

function FocusLines({ lines, rivals, drawn }: { lines: readonly Line[]; rivals: readonly Rivals[]; drawn: Box }) {
  const paths = useMemo(() => {
    const [met, waiting, metDots, waitingDots]: string[][] = [[], [], [], []];
    for (const line of lines) if (touches(line, drawn)) (line.met ? (line.either ? metDots : met) : line.either ? waitingDots : waiting).push(line.path);
    return { met: met.join(""), waiting: waiting.join(""), metDots: metDots.join(""), waitingDots: waitingDots.join("") };
  }, [lines, drawn]);
  const near = useMemo(() => rivals.filter((pair) => touches(pair, drawn)), [rivals, drawn]);
  return (
    <>
      <svg aria-hidden width="1" height="1" fill="none" className="pointer-events-none absolute left-0 top-0 overflow-visible">
        <Stroke path={near.map(({ path }) => path).join("")} color={WAITING} />
        <Stroke path={paths.waitingDots} color={WAITING} dots />
        <Stroke path={paths.waiting} color={WAITING} />
        <Stroke path={paths.metDots} color={MET} dots />
        <Stroke path={paths.met} color={MET} />
      </svg>
      {near.map(({ id, from, mark, to }) => (
        <span key={id} aria-hidden className="pointer-events-none">
          <RivalMark frame={1} at={from} />
          <RivalMark frame={0} at={mark} />
          <RivalMark frame={2} at={to} />
        </span>
      ))}
    </>
  );
}

/** The game's arrows and exclamation mark: three pictures of 32 × 32 in a row. */
function RivalMark({ frame, at }: { frame: number; at: { x: number; y: number } }) {
  return <span className="absolute size-8" style={{ left: at.x - 16, top: at.y - 16, backgroundImage: `url("${LOOK.rivals}")`, backgroundPosition: `${-32 * frame}px 0` }} />;
}

export default memo(FocusLines);
