import type { ReactNode } from "react";
import type { FocusEntry } from "@/lib/focusTrees/types";
import { TipLines } from "./TipText";

export type FocusState = "done" | "open" | "closed";
export const stateOf = (focus: FocusEntry): FocusState => (focus.done ? "done" : focus.open ? "open" : "closed");

/** What the facts say about other focuses. */
export interface Neighbors {
  nameOf: (id: string) => string;
  isDone: (id: string) => boolean;
  /** Given: names of other focuses can be clicked. */
  onGo?: (id: string) => void;
}

interface FactsProps extends Neighbors {
  focus: FocusEntry;
  /** How many lines of one part fit; the rest is counted. */
  most?: number;
}

const RED = "#ff6b5c";

export function Names({ ids, nameOf, onGo, color = "#ffffff" }: { ids: readonly string[]; color?: string } & Pick<Neighbors, "nameOf" | "onGo">) {
  return ids.map((id, index) => (
    <span key={id}>
      {index > 0 && ", "}
      {onGo ? (
        <button
          type="button"
          onClick={() => onGo(id)}
          className="text-left underline decoration-current/40 underline-offset-2 hover:decoration-current focus-visible:outline-2 focus-visible:outline-[#ffbd00]"
          style={{ color }}
        >
          {nameOf(id)}
        </button>
      ) : (
        <span style={{ color }}>{nameOf(id)}</span>
      )}
    </span>
  ));
}

/** The focuses before this one, red while they aren't finished. */
function Needs({ focus, nameOf, isDone, onGo }: FactsProps) {
  if (focus.needs.length === 0) return <p>No national focus comes before it</p>;
  return focus.needs.map((group) => {
    const met = focus.done || group.some(isDone);
    const color = met ? undefined : RED;
    if (group.length === 1) {
      return (
        <p key={group[0]} style={{ color }}>
          Requires <Names ids={group} nameOf={nameOf} onGo={onGo} color={color} />
        </p>
      );
    }
    return (
      <div key={group.join()}>
        <p style={{ color }}>Requires one of the following:</p>
        <ul>
          {group.map((id) => (
            <li key={id} className="pl-[0.9em]">
              - <Names ids={[id]} nameOf={nameOf} onGo={onGo} />
            </li>
          ))}
        </ul>
      </div>
    );
  });
}

/** The game's own four sentences. */
const WHEN_UNMET = {
  dropped: "This focus will cancel if the requirements are not met.",
  pauses: "This focus will pause if the requirements are not met.",
  bypassed: "This focus will bypass if the requirements are not met.",
  continues: "This focus will continue even when the requirements are no longer met.",
};

/** What a focus asks for, in the order of the game's own tooltip. */
export function Requirements(props: FactsProps) {
  const { focus, nameOf, onGo, most } = props;
  return (
    <div className="space-y-0.5">
      <Needs {...props} />
      {focus.available.length > 0 && <TipLines lines={focus.available} most={most} marks />}
      {focus.excludes.length > 0 && (
        <p>
          Mutually exclusive with <Names ids={focus.excludes} nameOf={nameOf} onGo={onGo} color="#ffbd00" />
        </p>
      )}
      {focus.available.length > 0 && (
        <p className="text-[#b0b0b0]">
          {WHEN_UNMET[focus.unmet ?? "dropped"]}
        </p>
      )}
    </div>
  );
}

export function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h4 className="mb-0.5 font-semibold text-[#ffbd00]">{title}</h4>
      {children}
    </section>
  );
}

export const Effects = ({ focus, most }: Pick<FactsProps, "focus" | "most">) =>
  focus.effects.length > 0 ? <TipLines lines={focus.effects} most={most} /> : <p className="text-[#b0b0b0]">This focus has no effect of its own.</p>;

export const Abandoned = ({ focus, most }: Pick<FactsProps, "focus" | "most">) =>
  focus.cancel ? (
    <Part title="Will be abandoned if:">
      <TipLines lines={focus.cancel} most={most} marks />
    </Part>
  ) : null;
