"use client";

import { Crosshair, Plus, RotateCcw, Skull, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ReasonField, SubmitButton } from "@/components/database/ActionPanel";
import { Spinner } from "@/components/schedule/ui";
import {
  SUGGESTED_LOSER_STARS,
  WANTED_MAX_COMMEND_CHANGE,
  WANTED_MAX_PEOPLE,
  WANTED_MAX_STAR_CHANGE,
  suggestedHelperStars,
  suggestedKillerStars,
  suggestedSplit,
  type WantedBoard,
  type WantedGameOption,
  type WantedNation,
  type WantedRosterPlayer,
} from "@/lib/wantedTypes";
import { DeltaStepper, StarRow, postWanted, signed } from "./parts";

/**
 * Record a kill (docs/wanted-system.md), from the killer's Database record:
 * the game, the nation killed, "Did anyone help?" (a tab per helper, with
 * the bounty that's left always on top), the losing side, then a review and
 * the reason. The website suggests every number; the host can change any.
 */

interface Collector {
  user_id: string;
  commends: number;
  stars: number;
}
interface Loser {
  user_id: string;
  stars: number;
}

export default function KillDialog({
  killerId,
  killerName,
  games,
  onClose,
  onDone,
}: {
  killerId: string;
  killerName: string;
  games: WantedGameOption[];
  onClose: () => void;
  onDone: (summary: string, queued: number) => void;
}) {
  const playable = games.filter((game) => game.phase === "live" || game.phase === "ended");
  const [gameId, setGameId] = useState(playable[0]?.game_id ?? "");
  const [board, setBoard] = useState<{ id: string; board: WantedBoard | null; error: string | null } | null>(null);
  const [victim, setVictim] = useState<string | null>(null);
  const [collectors, setCollectors] = useState<Collector[]>([]);
  const [helpersAsked, setHelpersAsked] = useState<boolean | null>(null);
  const [tab, setTab] = useState(0);
  const [losers, setLosers] = useState<Loser[]>([]);
  const [othersAsked, setOthersAsked] = useState<boolean | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!gameId) return undefined;
    let cancelled = false;
    fetch(`/api/wanted/games/${gameId}`, { cache: "no-store" })
      .then(async (response) => {
        const body = (await response.json().catch(() => null)) as { board?: WantedBoard; error?: string } | null;
        if (!cancelled) setBoard({ id: gameId, board: body?.board ?? null, error: body?.board ? null : (body?.error ?? "Couldn't load the game.") });
      })
      .catch(() => {
        if (!cancelled) setBoard({ id: gameId, board: null, error: "Network error — try again." });
      });
    return () => {
      cancelled = true;
    };
  }, [gameId]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  const current = board && board.id === gameId ? board.board : null;
  const roster = useMemo(() => current?.roster ?? [], [current]);
  const person = (id: string) => roster.find((entry) => entry.user_id === id) ?? null;
  const killerSeat = person(killerId);
  const target: WantedNation | null = current?.nations.find((nation) => nation.nation === victim) ?? null;
  const left = target?.left ?? 0;
  const used = collectors.reduce((sum, entry) => sum + entry.commends, 0);
  const over = used > left;
  const victimStars = target?.player_stars ?? 0;

  const pickGame = (id: string) => {
    setGameId(id);
    setVictim(null);
    setCollectors([]);
    setLosers([]);
    setHelpersAsked(null);
    setOthersAsked(null);
    setError(null);
  };

  const pickVictim = (nation: WantedNation) => {
    setVictim(nation.nation);
    setCollectors([{ user_id: killerId, commends: nation.left, stars: suggestedKillerStars(nation.player_stars ?? 0) }]);
    setLosers(
      roster
        .filter((entry) => entry.nation === nation.nation && entry.kind !== "filler")
        .sort((a, b) => (a.kind === "main" ? -1 : 1) - (b.kind === "main" ? -1 : 1))
        .map((entry) => ({ user_id: entry.user_id, stars: SUGGESTED_LOSER_STARS })),
    );
    setHelpersAsked(null);
    setOthersAsked(null);
    setTab(0);
    setError(null);
  };

  /** Re-split the commends whenever the helpers change (the host can still edit them after). */
  const withSplit = (list: Collector[]) => {
    const split = suggestedSplit(left, list.length - 1);
    return list.map((entry, index) => ({ ...entry, commends: split[index] ?? 0 }));
  };

  const taken = new Set([...collectors.map((entry) => entry.user_id), ...losers.map((entry) => entry.user_id)]);
  const helperChoices = roster.filter((entry) => !taken.has(entry.user_id) && entry.nation !== victim);
  const loserChoices = roster.filter((entry) => !taken.has(entry.user_id));

  const addHelper = (userId: string) => {
    const next = withSplit([...collectors, { user_id: userId, commends: 0, stars: suggestedHelperStars(victimStars) }]);
    setCollectors(next);
    setTab(next.length - 1);
  };
  const removeHelper = (index: number) => {
    const next = withSplit(collectors.filter((_, at) => at !== index));
    setCollectors(next);
    setTab(Math.min(tab, next.length - 1));
    if (next.length === 1) setHelpersAsked(false);
  };
  const patchCollector = (index: number, patch: Partial<Collector>) =>
    setCollectors((list) => list.map((entry, at) => (at === index ? { ...entry, ...patch } : entry)));
  const patchLoser = (index: number, patch: Partial<Loser>) => setLosers((list) => list.map((entry, at) => (at === index ? { ...entry, ...patch } : entry)));

  const label = (id: string) => {
    const entry = person(id);
    if (!entry) return id === killerId ? killerName : `#${id}`;
    return `${entry.name} (${entry.kind === "coop" ? `${entry.nation} co-op` : entry.nation})`;
  };
  const killerNation = killerSeat ? (killerSeat.kind === "coop" ? `${killerSeat.nation} co-op` : killerSeat.nation) : "?";
  const ready = Boolean(target) && helpersAsked !== null && othersAsked !== null && !over && reason.trim().length >= 3;

  const save = async () => {
    if (!target) return;
    setBusy(true);
    setError(null);
    try {
      const result = await postWanted({
        action: "kill",
        payload: { game_id: gameId, victim_nation: target.nation, collectors, losers, reason },
      });
      onDone(result.summary, result.queued);
    } catch (caught) {
      setError((caught as Error).message);
      setBusy(false);
    }
  };

  // On the page body: the record's panels clip (cut corners), which would trap a fixed overlay.
  return createPortal(
    <div className="fixed inset-0 z-[2000] flex items-start justify-center overflow-y-auto bg-ink-950/80 p-3 sm:p-6" onClick={() => !busy && onClose()}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="kill-title"
        className="gm-plate gm-fade-up my-auto w-full max-w-2xl bg-ink-900 [--cut:16px]"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="flex items-center gap-3 border-b border-ink-800 px-4 py-3 sm:px-5">
          <Crosshair aria-hidden className="h-5 w-5 text-amber-300" strokeWidth={1.75} />
          <div className="min-w-0 flex-1">
            <h2 id="kill-title" className="gm-title text-[22px]">
              Record a kill
            </h2>
            <p className="text-xs text-ink-400">Killer: {killerName}</p>
          </div>
          <button type="button" onClick={onClose} disabled={busy} className="gm-btn gm-btn-quiet h-8 w-8 p-0" aria-label="Close">
            <X aria-hidden />
          </button>
        </header>

        <div className="space-y-5 px-4 py-4 sm:px-5">
          <Step n={1} title="Which game?">
            {playable.length === 0 ? (
              <p className="text-sm text-ink-400">{killerName}&apos;s Wanted games haven&apos;t started yet. Kills are recorded once a game is under way.</p>
            ) : (
              <select value={gameId} onChange={(event) => pickGame(event.target.value)} className="gm-input w-full text-sm">
                {playable.map((game) => (
                  <option key={game.game_id} value={game.game_id}>
                    {game.name} · {killerName} as {game.nation}
                    {game.phase === "live" ? " · live now" : ""}
                  </option>
                ))}
              </select>
            )}
            {gameId && !current && !board?.error && (
              <p className="flex items-center gap-2 text-sm text-ink-400">
                <Spinner className="h-4 w-4 text-brand-300" /> Loading the roster…
              </p>
            )}
            {board?.error && <p className="text-sm text-rose-300">{board.error}</p>}
          </Step>

          {current && (
            <Step n={2} title={`Who did ${killerName} (${killerNation}) kill?`} hint="A kill is any peace deal the nation loses: annexed, puppeted, or land taken.">
              <div className="grid gap-1.5 sm:grid-cols-2">
                {current.nations
                  .filter((nation) => nation.nation !== killerSeat?.nation)
                  .map((nation) => {
                    const on = nation.nation === victim;
                    return (
                      <button
                        key={nation.nation}
                        type="button"
                        aria-pressed={on}
                        onClick={() => pickVictim(nation)}
                        className={`gm-cut flex items-center gap-2 bg-ink-950 px-3 py-2 text-left [--cut:8px] ${
                          on ? "shadow-[inset_0_0_0_1px_var(--color-amber-300)]" : "shadow-[inset_0_0_0_1px_var(--color-ink-800)] hover:bg-ink-800/60"
                        }`}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13px] font-semibold text-ink-100">{nation.nation}</span>
                          <span className="block truncate text-xs text-ink-400">
                            {nation.player?.name ?? "?"}
                            {nation.coops.length > 0 ? ` + ${nation.coops.length} co-op` : ""}
                          </span>
                        </span>
                        <span className="text-right">
                          <StarRow value={nation.rating} size={10} />
                          <span className={`block text-[11px] ${nation.left === 0 ? "text-ink-500" : "text-amber-200"}`}>
                            {nation.left === 0 ? "bounty paid out" : `${nation.left} of ${nation.bounty} left`}
                          </span>
                        </span>
                      </button>
                    );
                  })}
              </div>
            </Step>
          )}

          {current && target && (
            <>
              <div
                className={`gm-cut sticky top-0 z-10 px-3 py-2 text-sm [--cut:8px] ${
                  over ? "bg-rose-950 text-rose-100" : "bg-amber-950 text-amber-100"
                }`}
                role="status"
              >
                <strong>{target.nation}</strong>: {target.rating}★, {target.bounty} commend{target.bounty === 1 ? "" : "s"} this game
                {target.paid > 0 ? `, ${target.paid} paid already` : ""} — <strong>{left} left for this kill.</strong> Used: {used} of {left}
                {over ? " (too many: lower someone's commends)" : ""}.
                {target.player_stars !== undefined && (
                  <span className="block text-xs opacity-80">
                    Rating: {target.nation_stars}★ nation + {target.player_stars ?? 0}★ {target.player?.name ?? "player"}
                    {target.player_stars === null ? " (Unrated)" : ""}
                    {target.coops.length ? ` + ${target.coops.length}★ co-op${target.coops.length === 1 ? "" : "s"}` : ""}
                  </span>
                )}
              </div>

              <Step n={3} title={`Did anyone help ${killerSeat?.nation ?? killerName}?`} hint="Allies who fought in this war. Only enemies of the killed nation can collect.">
                {helpersAsked === null ? (
                  <YesNo
                    onYes={() => {
                      setHelpersAsked(true);
                    }}
                    onNo={() => setHelpersAsked(false)}
                  />
                ) : null}
                {(helpersAsked !== null || collectors.length > 1) && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap gap-1 border-b border-ink-800">
                      {collectors.map((entry, index) => (
                        <button
                          key={entry.user_id}
                          type="button"
                          onClick={() => setTab(index)}
                          aria-current={tab === index ? "page" : undefined}
                          className={`flex h-9 items-center gap-1.5 px-2.5 text-[13px] font-semibold ${
                            tab === index ? "text-ink-100 shadow-[inset_0_-2px_0_var(--color-amber-300)]" : "text-ink-400 hover:text-ink-100"
                          }`}
                        >
                          {index === 0 ? <Crosshair aria-hidden className="h-3.5 w-3.5" /> : null}
                          {person(entry.user_id)?.nation ?? "?"}
                          <span className="font-mono text-[11px] text-amber-200">{entry.commends}</span>
                        </button>
                      ))}
                      {helpersAsked && helperChoices.length > 0 && collectors.length < WANTED_MAX_PEOPLE && (
                        <AddPicker label="Add a helper" choices={helperChoices} onPick={addHelper} />
                      )}
                    </div>
                    {collectors[tab] && (
                      <PersonEditor
                        title={label(collectors[tab].user_id)}
                        role={tab === 0 ? "Killer" : "Helper"}
                        hint={
                          tab === 0
                            ? `Suggested: +${suggestedKillerStars(victimStars)}★ (the killed player's own stars)`
                            : `Suggested: +${suggestedHelperStars(victimStars)}★`
                        }
                        stars={collectors[tab].stars}
                        commends={collectors[tab].commends}
                        maxCommends={Math.min(WANTED_MAX_COMMEND_CHANGE, left)}
                        onStars={(stars) => patchCollector(tab, { stars })}
                        onCommends={(commends) => patchCollector(tab, { commends })}
                        onRemove={tab > 0 ? () => removeHelper(tab) : undefined}
                      />
                    )}
                    {collectors.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setCollectors(withSplit(collectors))}
                        className="flex items-center gap-1 text-xs text-ink-400 hover:text-ink-100"
                      >
                        <RotateCcw aria-hidden className="h-3 w-3" /> Split the commends again (killer half, helpers the rest)
                      </button>
                    )}
                  </div>
                )}
              </Step>

              {helpersAsked !== null && (
                <Step n={4} title="The losing side" hint={`${target.nation}'s players lose a star each by default. Add anyone else who lost this war.`}>
                  <ul className="space-y-1.5">
                    {losers.map((entry, index) => (
                      <li key={entry.user_id} className="gm-cut flex flex-wrap items-center gap-2 bg-ink-950 px-3 py-2 [--cut:8px]">
                        <Skull aria-hidden className="h-4 w-4 text-rose-300" />
                        <span className="min-w-0 flex-1 truncate text-[13px] text-ink-100">{label(entry.user_id)}</span>
                        <DeltaStepper
                          value={entry.stars}
                          min={-WANTED_MAX_STAR_CHANGE}
                          max={WANTED_MAX_STAR_CHANGE}
                          onChange={(stars) => patchLoser(index, { stars })}
                          label={`Stars for ${label(entry.user_id)}`}
                        />
                        <button
                          type="button"
                          onClick={() => setLosers((list) => list.filter((_, at) => at !== index))}
                          className="gm-btn gm-btn-quiet h-8 w-8 p-0"
                          aria-label={`Take ${label(entry.user_id)} off the losing side`}
                        >
                          <Trash2 aria-hidden className="h-4 w-4" />
                        </button>
                      </li>
                    ))}
                  </ul>
                  {othersAsked === null ? (
                    <>
                      <p className="text-[13px] text-ink-300">Anyone else on the losing side?</p>
                      <YesNo onYes={() => setOthersAsked(true)} onNo={() => setOthersAsked(false)} />
                    </>
                  ) : (
                    othersAsked &&
                    loserChoices.length > 0 &&
                    losers.length < WANTED_MAX_PEOPLE && (
                      <AddPicker
                        label="Add a loser"
                        choices={loserChoices}
                        onPick={(userId) => setLosers((list) => [...list, { user_id: userId, stars: SUGGESTED_LOSER_STARS }])}
                      />
                    )
                  )}
                </Step>
              )}

              {helpersAsked !== null && othersAsked !== null && (
                <Step n={5} title="Check and confirm">
                  <ul className="gm-cut divide-y divide-ink-800 bg-ink-950 text-[13px] [--cut:8px]">
                    {collectors.map((entry, index) => (
                      <SummaryLine key={entry.user_id} who={label(entry.user_id)} role={index === 0 ? "Killer" : "Helper"} stars={entry.stars} commends={entry.commends} />
                    ))}
                    {losers.map((entry) => (
                      <SummaryLine key={entry.user_id} who={label(entry.user_id)} role="Lost" stars={entry.stars} commends={0} />
                    ))}
                  </ul>
                  <ReasonField
                    value={reason}
                    onChange={setReason}
                    quick={["Capitulated", "Puppeted", "Peace deal: land taken"]}
                    label="Reason (required, kept with every change)"
                  />
                  {error && <p className="gm-cut bg-rose-950 px-3 py-2 text-sm text-rose-200 [--cut:8px]">{error}</p>}
                  <SubmitButton
                    label={`Record the kill: ${used} commend${used === 1 ? "" : "s"} paid`}
                    disabled={!ready}
                    danger={false}
                    busy={busy}
                    onConfirm={() => void save()}
                  />
                </Step>
              )}
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

function Step({ n, title, hint, children }: { n: number; title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="flex items-center gap-2 text-[14px] font-semibold text-ink-100">
        <span className="gm-cut grid h-6 w-6 place-items-center bg-ink-800 text-xs text-amber-200 [--cut:5px]">{n}</span>
        {title}
      </h3>
      {hint && <p className="text-xs text-ink-500">{hint}</p>}
      {children}
    </section>
  );
}

function YesNo({ onYes, onNo }: { onYes: () => void; onNo: () => void }) {
  return (
    <div className="flex gap-2">
      <button type="button" onClick={onYes} className="gm-btn gm-btn-primary h-9 flex-1">
        Yes
      </button>
      <button type="button" onClick={onNo} className="gm-btn h-9 flex-1 bg-ink-800 text-ink-100 hover:bg-ink-700">
        No
      </button>
    </div>
  );
}

function AddPicker({ label, choices, onPick }: { label: string; choices: WantedRosterPlayer[]; onPick: (userId: string) => void }) {
  return (
    <label className="flex h-9 items-center gap-1.5 px-1 text-[13px] text-brand-300">
      <Plus aria-hidden className="h-4 w-4" />
      <select
        value=""
        onChange={(event) => event.target.value && onPick(event.target.value)}
        className="bg-transparent font-semibold text-brand-300 outline-none [color-scheme:dark]"
        aria-label={label}
      >
        <option value="">{label}</option>
        {choices.map((entry) => (
          <option key={entry.user_id} value={entry.user_id}>
            {entry.nation}
            {entry.kind === "coop" ? " (co-op)" : ""} — {entry.name}
          </option>
        ))}
      </select>
    </label>
  );
}

function PersonEditor({
  title,
  role,
  hint,
  stars,
  commends,
  maxCommends,
  onStars,
  onCommends,
  onRemove,
}: {
  title: string;
  role: string;
  hint: string;
  stars: number;
  commends: number;
  maxCommends: number;
  onStars: (value: number) => void;
  onCommends: (value: number) => void;
  onRemove?: () => void;
}) {
  return (
    <div className="gm-cut space-y-3 bg-ink-950 px-3 py-3 [--cut:8px]">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-ink-100">{title}</span>
        <span className="gm-tag bg-ink-800 text-ink-300">{role}</span>
        {onRemove && (
          <button type="button" onClick={onRemove} className="gm-btn gm-btn-quiet h-7 px-2 text-xs">
            <Trash2 aria-hidden className="h-3.5 w-3.5" /> Remove
          </button>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <p className="text-xs font-semibold text-ink-500">Commends</p>
          <DeltaStepper value={commends} min={0} max={Math.max(commends, maxCommends)} onChange={onCommends} label={`Commends for ${title}`} />
        </div>
        <div className="space-y-1">
          <p className="text-xs font-semibold text-ink-500">Stars</p>
          <DeltaStepper value={stars} min={-WANTED_MAX_STAR_CHANGE} max={WANTED_MAX_STAR_CHANGE} onChange={onStars} label={`Stars for ${title}`} />
          <p className="text-[11px] text-ink-500">{hint}</p>
        </div>
      </div>
    </div>
  );
}

function SummaryLine({ who, role, stars, commends }: { who: string; role: string; stars: number; commends: number }) {
  return (
    <li className="flex flex-wrap items-center gap-2 px-3 py-1.5">
      <span className="min-w-0 flex-1 truncate text-ink-100">{who}</span>
      <span className="text-xs text-ink-500">{role}</span>
      <span className={`w-12 text-right font-mono text-xs ${stars > 0 ? "text-emerald-300" : stars < 0 ? "text-rose-300" : "text-ink-500"}`}>
        {signed(stars)}★
      </span>
      <span className={`w-24 text-right font-mono text-xs ${commends > 0 ? "text-emerald-300" : "text-ink-500"}`}>
        {commends > 0 ? `+${commends} commend${commends === 1 ? "" : "s"}` : "—"}
      </span>
    </li>
  );
}
