import { PANEL } from "./look";

interface PickBarProps {
  count: number;
  /** "2 years and 3 months, done on 4 April 1938" */
  time: string | null;
  /** What the last click would throw out, when it needs a second thought. */
  clash: { wanted: string; instead: string; onSwap: () => void } | null;
  onClear: () => void;
  onDone: () => void;
}

/** While someone clicks focuses together: what they have so far. */
export default function PickBar({ count, time, clash, onClear, onDone }: PickBarProps) {
  return (
    <div className="absolute inset-x-3 bottom-3 z-30 mx-auto flex max-w-[640px] flex-wrap items-center gap-x-4 gap-y-2 p-3 text-[13.5px] leading-snug text-[#efe9dc]" style={PANEL}>
      <p role="status" className="min-w-[200px] flex-1">
        {clash ? (
          <>
            <span className="font-bold text-white">{clash.wanted}</span> and <span className="font-bold text-white">{clash.instead}</span> rule each other out.
          </>
        ) : count === 0 ? (
          "Click the focuses you want. What they need comes along by itself."
        ) : (
          <>
            <span className="font-bold text-white">
              {count} {count === 1 ? "focus" : "focuses"}
            </span>
            {time && <span className="block text-[12.5px] text-[#d8cfbd]">{time}</span>}
          </>
        )}
      </p>
      <div className="flex gap-2">
        {clash ? (
          <button type="button" className="gm-btn gm-btn-secondary h-10 px-4" onClick={clash.onSwap}>
            Swap them
          </button>
        ) : (
          count > 0 && (
            <button type="button" className="gm-btn gm-btn-secondary h-10 px-4" onClick={onClear}>
              Clear
            </button>
          )
        )}
        <button type="button" className="gm-btn gm-btn-primary h-10 px-4" onClick={onDone}>
          {count === 0 ? "Back" : "Compare"}
        </button>
      </div>
    </div>
  );
}
