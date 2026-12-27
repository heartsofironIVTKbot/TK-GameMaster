"use client";

import { useMemo, useState } from "react";
import CountryDetailsDrawer from "@/components/CountryDetailsDrawer";
import { pickLock } from "@/lib/greatGame/engine";
import type { GGState } from "@/lib/greatGame/model";
import { PUPPETS, puppetTeam } from "@/lib/greatGame/puppets";
import GGNationInfo from "./GGNationInfo";
import { genericTree } from "./nationRules";
import { Flag, nationName, teamById, theNation, type ClickedAt } from "./ggUi";
import type { GGViewerInfo } from "./useGreatGame";

/**
 * A selected nation, the way the live map shows one: the live nation drawer
 * on the right (leader, stats, spirits) with the Great Game status as its
 * header chip, and the action at the bottom centre over the map, like the
 * live map's Reserve button: a status plate and a big glowing "Ban <nation>"
 * during bans or "Lock in <nation>" during the draft, for the captain on the
 * clock and the organizers. Everyone else sees the status plate only.
 */

type Act = (body: Record<string, unknown>) => Promise<string | null>;

export default function GGNationPanel({
  state,
  viewer,
  tag,
  act,
  onPlayer,
  onNation,
  onClose,
}: {
  state: GGState;
  viewer: GGViewerInfo;
  tag: string;
  act: Act;
  /** Open a player's Discord card. */
  onPlayer: (id: string, at: ClickedAt) => void;
  /** Go to another nation. */
  onNation: (tag: string) => void;
  onClose: () => void;
}) {
  const [minimized, setMinimized] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = nationName(state, tag);
  const owner = state.teams.find((team) => team.major === tag || team.picks.includes(tag)) ?? null;
  const bannedBy = state.teams.find((team) => team.ban === tag) ?? null;
  const master = state.phase === "assign" || state.phase === "locked" ? puppetTeam(state, tag) : null;
  const ownTree = useMemo(() => genericTree(tag), [tag]);
  const turn = teamById(state, state.turn.team);
  const canAct = Boolean(turn) && (viewer.organizer || viewer.captainOf === turn?.id) && !state.paused;
  const inPool = state.config.pool.includes(tag);
  const free = inPool && !owner && !bannedBy;
  const mode = state.phase === "bans" ? "ban" : state.phase === "draft" ? "pick" : null;
  // The ruleset's draft locks: only one major's team may pick this nation (anyone may ban it).
  const lockMajor = pickLock(state.config, tag);
  const lockTeam = lockMajor ? (state.teams.find((team) => team.major === lockMajor) ?? null) : null;
  const lockedOut = Boolean(mode === "pick" && lockTeam && turn && turn.id !== lockTeam.id);

  // The status: one line on the plate, and the drawer's header chip.
  let status: { text: string; color: string; chip: string };
  if (owner) status = { text: `${owner.name}${owner.major === tag ? "'s major" : ""}`, color: `oklch(from ${owner.color} max(l, 0.7) c h)`, chip: "bg-sky-950/80 text-sky-200" };
  else if (bannedBy) status = { text: `Banned by ${bannedBy.name}`, color: "#ff3b3b", chip: "bg-rose-950/80 text-rose-300" };
  else if (master && PUPPETS[tag].war) status = { text: `At war with ${theNation(state, master.major)}`, color: "#ffb347", chip: "bg-amber-950/80 text-amber-300" };
  else if (master) status = { text: `Puppet of ${theNation(state, master.major)}`, color: `oklch(from ${master.color} max(l, 0.7) c h)`, chip: "bg-sky-950/80 text-sky-200" };
  else if (state.config.majors.includes(tag)) status = { text: "Major · handed out on the reel", color: "var(--gg-cyan)", chip: "bg-sky-950/80 text-sky-200" };
  else if (!inPool) status = { text: "Locked · not part of the draft", color: "var(--gg-fg-3)", chip: "bg-ink-800 text-ink-300" };
  else
    status = {
      text: lockedOut
        ? `Only ${lockTeam!.name} can pick it`
        : mode === "ban"
          ? lockTeam
            ? `In the pool · bannable · only ${lockTeam.name} can pick it`
            : "In the pool · bannable"
          : mode === "pick"
            ? "In the pool · free to pick"
            : lockTeam
              ? `In the pool · only ${lockTeam.name} can pick it`
              : "In the pool",
      color: lockedOut ? "#ffb347" : "var(--gg-ok)",
      chip: lockedOut ? "bg-amber-950/80 text-amber-300" : "bg-emerald-950/80 text-emerald-300",
    };
  const showAction = mode && canAct && free && turn && !lockedOut;

  return (
    <>
      <div className="gg-nation-wrap absolute inset-x-0 bottom-0 top-[28px] z-[1000]" style={{ pointerEvents: "none" }}>
        <div style={{ pointerEvents: "auto" }}>
          <CountryDetailsDrawer
            selected={{ tag, name, slot_key: null }}
            selectionKind="pending"
            statusTag={{ label: status.text, className: status.chip }}
            ownerLabel={null}
            minimized={minimized}
            scenarioId="road_to_56_tk"
            ownTree={ownTree}
            // Teams locked: nothing sits over the sheet's bottom on a phone any more.
            below={state.phase === "locked" ? "nothing" : "button"}
            intro={<GGNationInfo state={state} tag={tag} onPlayer={onPlayer} onNation={onNation} />}
            onToggleMinimized={() => setMinimized((value) => !value)}
            onClose={onClose}
          />
        </div>
      </div>

      {/* The action, bottom centre over the map (like the live map's Reserve button). */}
      <div className={`gg-dock ${state.phase === "locked" ? "is-raised" : ""}`} role="region" aria-label={`${name}: Great Game`}>
        <p className="gg-dock-plate">
          <Flag tag={tag} w={26} h={17} />
          <span>
            {name}: <b style={{ color: status.color }}>{status.text}</b>
          </span>
        </p>
        {showAction && (
          <div className={`gg-dock-glow ${mode === "ban" ? "is-ban" : ""}`}>
            <button
              type="button"
              className={`gg-dock-btn ${mode === "ban" ? "is-ban" : ""}`}
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                const result = await act({ kind: mode === "ban" ? "ban.set" : "pick.set", tag });
                setBusy(false);
                setError(result);
                if (!result) onClose();
              }}
            >
              {busy ? (mode === "ban" ? "Banning…" : "Locking in…") : mode === "ban" ? `Ban ${name}` : `Lock in ${name}`}
            </button>
          </div>
        )}
        {showAction && viewer.captainOf !== turn.id && (
          <p className="gg-dock-note">
            You&apos;re an organizer: this {mode === "ban" ? "bans" : "picks"} for {turn.name}, on their turn.
          </p>
        )}
        {lockedOut && free && (
          <p className="gg-dock-note">
            Draft lock: only {lockTeam!.name} can pick {name}. {turn!.name} can pick any other free nation.
          </p>
        )}
        {mode && free && !canAct && !lockedOut && turn && (
          <p className="gg-dock-note">
            {turn.name} {mode === "ban" ? "ban" : "pick"} now. Only their captain and the organizers can {mode === "ban" ? "ban" : "pick"}.
          </p>
        )}
        {error && (
          <p role="alert" className="gg-dock-note" style={{ color: "#ff9b9b" }}>
            {error}
          </p>
        )}
      </div>
    </>
  );
}
