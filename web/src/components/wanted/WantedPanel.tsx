"use client";

import { Check, Crosshair, Undo2, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { CardTitle } from "@/components/games/labels";
import { Field, ReasonField, SubmitButton } from "@/components/database/ActionPanel";
import { Segmented, Spinner } from "@/components/schedule/ui";
import {
  WANTED_MAX_COMMEND_CHANGE,
  WANTED_MAX_STAR_CHANGE,
  WANTED_MAX_STARS,
  WANTED_ROLE_LABELS,
  WANTED_TIERS,
  tierOf,
  type WantedEntry,
  type WantedPlayer,
} from "@/lib/wantedTypes";
import KillDialog from "./KillDialog";
import { DeltaStepper, StarRow, postWanted, signed } from "./parts";

/**
 * The Database record's Wanted tab (docs/wanted-system.md): the player's
 * stars and tier, Record a kill (they were the killer), Adjust, Set stars,
 * and their Wanted history with Reverse. Every change needs a reason.
 */

type Tool = "kill" | "adjust" | "set";

export default function WantedPanel({
  playerId,
  playerName,
  isSelf,
  onApplied,
}: {
  playerId: string;
  playerName: string;
  isSelf: boolean;
  onApplied: () => void;
}) {
  const [data, setData] = useState<{ player: WantedPlayer | null; error: string | null } | null>(null);
  const [nonce, setNonce] = useState(0);
  const [tool, setTool] = useState<Tool>("kill");
  const [done, setDone] = useState<string | null>(null);
  const [killOpen, setKillOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/wanted/players/${playerId}`, { cache: "no-store" })
      .then(async (response) => {
        const body = (await response.json().catch(() => null)) as { player?: WantedPlayer; error?: string } | null;
        if (cancelled) return;
        setData(body?.player ? { player: body.player, error: null } : { player: null, error: body?.error ?? "Couldn't load the Wanted record." });
      })
      .catch(() => {
        if (!cancelled) setData({ player: null, error: "Network error — try again." });
      });
    return () => {
      cancelled = true;
    };
  }, [playerId, nonce]);

  // Commend payouts wait for the bot: look again while any is pending.
  const pending = data?.player?.history.some((entry) => entry.commend_status === "pending") ?? false;
  useEffect(() => {
    if (!pending) return undefined;
    const timer = window.setTimeout(() => setNonce((value) => value + 1), 4000);
    return () => window.clearTimeout(timer);
  }, [pending, data]);
  // Once the bot has paid, the record's commend totals are out of date: reload them.
  const wasPending = useRef(false);
  useEffect(() => {
    if (wasPending.current && !pending) onApplied();
    wasPending.current = pending;
  }, [pending, onApplied]);

  const applied = useCallback(
    (summary: string, queued: number) => {
      setDone(queued > 0 ? `${summary}. ${queued} commend payout${queued === 1 ? "" : "s"} sent to the bot.` : `${summary}.`);
      setNonce((value) => value + 1);
      onApplied();
    },
    [onApplied],
  );

  const player = data?.player ?? null;

  return (
    <section className="min-w-0 space-y-4">
      <CardTitle icon={Crosshair} title="Wanted" />

      {!data && (
        <p className="flex items-center gap-2 text-sm text-ink-400">
          <Spinner className="h-4 w-4 text-brand-300" /> Loading…
        </p>
      )}
      {data?.error && <p className="gm-cut bg-rose-950 px-3 py-2 text-sm text-rose-200 [--cut:8px]">{data.error}</p>}

      {player && (
        <>
          <div className="gm-cut flex items-center gap-3 bg-ink-950 px-3 py-3 shadow-[inset_0_0_0_1px_var(--color-ink-800)] [--cut:10px]">
            <div className="min-w-0 flex-1">
              <p className="text-xs text-ink-500">Player stars</p>
              {player.stars === null ? (
                <p className="text-sm text-ink-300">Unrated — set their stars below.</p>
              ) : (
                <StarRow value={player.stars} size={18} className="mt-1" />
              )}
            </div>
            <span
              className={`gm-tag ${player.stars === null ? "bg-ink-800 text-ink-400" : "bg-amber-950 text-amber-200"}`}
              title="Only hosts see the tier"
            >
              {player.tier}
            </span>
          </div>

          {isSelf ? (
            <p className="text-sm text-ink-400">This is your own record: another host has to change it.</p>
          ) : (
            <>
              <Segmented<Tool>
                ariaLabel="Wanted action"
                size="sm"
                value={tool}
                onChange={(value) => {
                  setTool(value);
                  setDone(null);
                }}
                options={[
                  { value: "kill", label: "Record a kill" },
                  { value: "adjust", label: "Adjust" },
                  { value: "set", label: "Set stars" },
                ]}
              />
              {tool === "kill" && (
                <div className="space-y-2">
                  <p className="text-sm text-ink-300">
                    {playerName} killed someone? Record it here: the bounty, everyone who helped and the losing side, in one go.
                  </p>
                  {player.games.length === 0 ? (
                    <p className="text-sm text-ink-500">{playerName} hasn&apos;t played a Wanted game yet.</p>
                  ) : (
                    <button type="button" className="gm-btn gm-btn-primary h-10 w-full" onClick={() => setKillOpen(true)}>
                      <Crosshair aria-hidden className="h-4 w-4" />
                      Record a kill by {playerName}
                    </button>
                  )}
                </div>
              )}
              {tool === "adjust" && <AdjustForm key={`adjust-${nonce}`} player={player} playerName={playerName} onDone={applied} />}
              {tool === "set" && <SetForm key={`set-${nonce}-${player.stars ?? "unrated"}`} player={player} playerName={playerName} onDone={applied} />}
            </>
          )}

          {done && (
            <p className="gm-cut flex items-start gap-2 bg-emerald-950 px-3 py-2 text-sm text-emerald-200 [--cut:8px]">
              <Check aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
              {done}
            </p>
          )}

          <History entries={player.history} canReverse={!isSelf} onReversed={applied} />
        </>
      )}

      {killOpen && player && (
        <KillDialog
          killerId={playerId}
          killerName={playerName}
          games={player.games}
          onClose={() => setKillOpen(false)}
          onDone={(summary, queued) => {
            setKillOpen(false);
            applied(summary, queued);
          }}
        />
      )}
    </section>
  );
}

function ErrorLine({ text }: { text: string | null }) {
  if (!text) return null;
  return <p className="gm-cut bg-rose-950 px-3 py-2 text-sm text-rose-200 [--cut:8px]">{text}</p>;
}

function SetForm({
  player,
  playerName,
  onDone,
}: {
  player: WantedPlayer;
  playerName: string;
  onDone: (summary: string, queued: number) => void;
}) {
  const [stars, setStars] = useState(player.stars ?? 0);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await postWanted({ action: "set", payload: { user_id: player.user_id, stars, reason } });
      onDone(result.summary, result.queued);
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-3">
      <Field label="Stars" hint="Their starting rating. Kills and deaths move it from here.">
        <div className="grid grid-cols-5 gap-1">
          {WANTED_TIERS.map((tier) => {
            const on = tier.stars === 4 ? stars >= 4 : stars === tier.stars;
            return (
              <button
                key={tier.label}
                type="button"
                aria-pressed={on}
                onClick={() => setStars(tier.stars === 4 ? Math.max(4, stars) : tier.stars)}
                className={`gm-cut border px-1 py-2 text-center text-[11px] font-bold transition [--cut:7px] ${
                  on ? "border-amber-300 bg-amber-400/15 text-amber-100" : "border-ink-800 bg-ink-950 text-ink-300 hover:border-ink-600"
                }`}
              >
                <span className="block text-[13px]">{tier.stars === 4 ? "4+" : tier.stars}★</span>
                {tier.label}
              </button>
            );
          })}
        </div>
        {stars >= 4 && (
          <div className="flex items-center gap-2 pt-1">
            <span className="text-xs text-ink-400">Legendary stars</span>
            <DeltaStepper value={stars} min={4} max={WANTED_MAX_STARS} onChange={setStars} label="Stars" />
          </div>
        )}
      </Field>
      <ReasonField value={reason} onChange={setReason} quick={["First rating", "Pro league player", "New to the server"]} label="Reason (kept with the change)" />
      <ErrorLine text={error} />
      <SubmitButton
        label={`Set ${playerName} to ${stars}★ (${tierOf(stars)})`}
        disabled={reason.trim().length < 3 || stars === player.stars}
        danger={false}
        busy={busy}
        onConfirm={() => void save()}
      />
    </div>
  );
}

function AdjustForm({
  player,
  playerName,
  onDone,
}: {
  player: WantedPlayer;
  playerName: string;
  onDone: (summary: string, queued: number) => void;
}) {
  const [stars, setStars] = useState(0);
  const [commends, setCommends] = useState(0);
  const [gameId, setGameId] = useState<string>("");
  const [mode, setMode] = useState<"Roleplay" | "Historical">("Roleplay");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await postWanted({
        action: "adjust",
        payload: { user_id: player.user_id, stars, commends, game_id: gameId || null, mode: gameId ? null : mode, reason },
      });
      onDone(result.summary, result.queued);
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const parts = [stars !== 0 ? `${signed(stars)}★` : "", commends !== 0 ? `${signed(commends)} commends` : ""].filter(Boolean);
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Stars">
          <DeltaStepper value={stars} min={-WANTED_MAX_STAR_CHANGE} max={WANTED_MAX_STAR_CHANGE} onChange={setStars} label="Star change" />
        </Field>
        <Field label="Commends">
          <DeltaStepper
            value={commends}
            min={-WANTED_MAX_COMMEND_CHANGE}
            max={WANTED_MAX_COMMEND_CHANGE}
            onChange={setCommends}
            label="Commend change"
          />
        </Field>
      </div>
      <Field label="Game" hint="Optional: a commend change follows the game's mode.">
        <select value={gameId} onChange={(event) => setGameId(event.target.value)} className="gm-input w-full text-sm">
          <option value="">No game</option>
          {player.games.map((game) => (
            <option key={game.game_id} value={game.game_id}>
              {game.name} · {game.nation}
            </option>
          ))}
        </select>
      </Field>
      {!gameId && commends !== 0 && (
        <Field label="Which commends">
          <Segmented<"Roleplay" | "Historical">
            ariaLabel="Commend mode"
            size="sm"
            value={mode}
            onChange={setMode}
            options={[
              { value: "Roleplay", label: "Roleplay" },
              { value: "Historical", label: "Historical" },
            ]}
          />
        </Field>
      )}
      <ReasonField value={reason} onChange={setReason} quick={["Fairness after a messy war", "Host decision"]} label="Reason (kept with the change)" />
      <ErrorLine text={error} />
      <SubmitButton
        label={parts.length ? `${playerName}: ${parts.join(", ")}` : "Pick a change"}
        disabled={parts.length === 0 || reason.trim().length < 3}
        danger={stars < 0 || commends < 0}
        busy={busy}
        onConfirm={() => void save()}
      />
    </div>
  );
}

function History({
  entries,
  canReverse,
  onReversed,
}: {
  entries: WantedEntry[];
  canReverse: boolean;
  onReversed: (summary: string, queued: number) => void;
}) {
  const [reversing, setReversing] = useState<number | null>(null);
  return (
    <div className="space-y-2 border-t border-ink-800 pt-3">
      <p className="text-xs font-semibold text-ink-500">Wanted history</p>
      {entries.length === 0 && <p className="text-sm text-ink-500">Nothing yet.</p>}
      <ul className="space-y-1.5">
        {entries.map((entry) => (
          <li key={entry.id} className={`gm-cut bg-ink-950 px-3 py-2 text-[13px] [--cut:8px] ${entry.reversed ? "opacity-55" : ""}`}>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className={`font-semibold ${entry.role === "reversal" ? "text-ink-300" : "text-ink-100"}`}>{WANTED_ROLE_LABELS[entry.role]}</span>
              {entry.victim_nation && (
                <span className="text-ink-300">
                  {entry.role === "victim" || entry.role === "coop" ? "" : "· "}
                  {entry.role === "killer" || entry.role === "helper" ? `killed ${entry.victim_nation}` : entry.victim_nation}
                  {entry.nation && entry.role !== "victim" && entry.role !== "coop" ? ` (as ${entry.nation})` : ""}
                </span>
              )}
              <span className="ml-auto flex items-center gap-2 font-mono text-xs">
                {entry.delta_stars !== 0 && (
                  <span className={entry.delta_stars > 0 ? "text-emerald-300" : "text-rose-300"}>{signed(entry.delta_stars)}★</span>
                )}
                {entry.delta_commends !== 0 && (
                  <span className={entry.delta_commends > 0 ? "text-emerald-300" : "text-rose-300"}>
                    {signed(entry.delta_commends)} commend{Math.abs(entry.delta_commends) === 1 ? "" : "s"}
                  </span>
                )}
                {entry.stars_after !== null && <span className="text-ink-500">→ {entry.stars_after}★</span>}
              </span>
            </div>
            {entry.game_name && <p className="text-xs text-ink-500">{entry.game_name}</p>}
            <p className="mt-0.5 text-ink-300">“{entry.reason}”</p>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-500">
              <span>
                {entry.host_name ?? "A host"} · {new Date(entry.created_at * 1000).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
              </span>
              {entry.commend_status === "pending" && (
                <span className="flex items-center gap-1 text-amber-300">
                  <Spinner className="h-3 w-3" /> Commends waiting for the bot
                </span>
              )}
              {entry.commend_status === "done" && <span className="text-emerald-300">Commends {entry.delta_commends > 0 ? "paid" : "taken"}</span>}
              {entry.commend_status === "error" && (
                <span className="text-rose-300" title={entry.commend_error ?? undefined}>
                  The bot refused the commends{entry.commend_error ? `: ${entry.commend_error.replace(/^❌\s*/, "")}` : ""}
                </span>
              )}
              {entry.reversed && <span className="text-ink-400">Reversed</span>}
              {canReverse && !entry.reversed && entry.role !== "reversal" && reversing !== entry.id && (
                <button type="button" onClick={() => setReversing(entry.id)} className="ml-auto flex items-center gap-1 text-ink-300 hover:text-ink-100">
                  <Undo2 aria-hidden className="h-3.5 w-3.5" />
                  Reverse{entry.kill_id ? " kill" : ""}
                </button>
              )}
            </div>
            {reversing === entry.id && (
              <ReverseForm
                entry={entry}
                onCancel={() => setReversing(null)}
                onDone={(summary, queued) => {
                  setReversing(null);
                  onReversed(summary, queued);
                }}
              />
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function ReverseForm({
  entry,
  onCancel,
  onDone,
}: {
  entry: WantedEntry;
  onCancel: () => void;
  onDone: (summary: string, queued: number) => void;
}) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await postWanted({ action: "reverse", payload: { entry_id: entry.id, reason } });
      onDone(result.summary, result.queued);
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-2 space-y-2 border-t border-ink-800 pt-2">
      <p className="text-xs text-ink-400">
        {entry.kill_id
          ? "Reverses the whole kill: everyone's stars go back and paid commends are taken back."
          : "Reverses this change: stars go back and commends are taken (or given) back."}
      </p>
      <ReasonField value={reason} onChange={setReason} quick={["Recorded by mistake", "Wrong player"]} label="Why reverse it?" />
      <ErrorLine text={error} />
      <div className="flex gap-2">
        <button type="button" onClick={onCancel} className="gm-btn gm-btn-quiet h-9 flex-1">
          <X aria-hidden className="h-4 w-4" />
          Keep it
        </button>
        <div className="flex-1">
          <SubmitButton label="Reverse" disabled={reason.trim().length < 3} danger busy={busy} onConfirm={() => void save()} />
        </div>
      </div>
    </div>
  );
}
