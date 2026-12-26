"use client";

import { BellRing, CircleOff, ClipboardCheck, Construction, Crosshair, Dices, Info, Skull, Sparkles, Waves, type LucideIcon } from "lucide-react";
import { useEffect, useState } from "react";
import ResourceListEditor from "@/components/presets/ResourceListEditor";
import { kindsOn, KNOWN_MODS } from "@/lib/modKinds";
import { readModMode } from "@/lib/modModes/modMode";
import { PRESET_LIMITS, type ModeDefaults } from "@/lib/presetTypes";
import { ADD_ONS, HOME_ONLY_ADD_ONS, LOGGING_MODES, addOnLocked, addOnOption } from "@/lib/scheduleOptions";
import type { HostOption } from "@/lib/scheduleTypes";
import { DRAFT_BLOCKED_ADDONS } from "@/lib/scheduleValidation";
import { SectionCard, Toggle } from "../ui";
import CasinoSection, { CoHostsCard } from "./CasinoSection";
import DraftSection from "./DraftSection";
import type { SetupForm } from "./model";

/** Each add-on's line icon (the calendar shows add-on games purple). */
const ADD_ON_ICON: Record<string, LucideIcon> = {
  none: CircleOff,
  randomizer: Dices,
  zombies: Skull,
  leviathan: Waves,
};

export default function ExtrasTab({
  form,
  update,
  modeDefaults,
  homeServer,
  isStaff = false,
  hosts,
  hostId,
  gameSec,
}: {
  form: SetupForm;
  update: (patch: Partial<SetupForm>) => void;
  /** The mode's standard rules and mods (from the bot). */
  modeDefaults?: ModeDefaults;
  /** TommyKay's server: the only one with the Casino. */
  homeServer: boolean;
  /** Host Management: can pick the Casino add-ons before they're switched on (a test game). */
  isStaff?: boolean;
  /** The server's hosts (co-hosts are picked from them). */
  hosts: HostOption[];
  /** The game's host. */
  hostId: string;
  gameSec: number;
}) {
  // The reminder needs the in-game lobby's checksum: no game is scheduled without it.
  const checksumReady = /^[A-Z0-9]{4}$/.test(form.checksum);
  // Draft teams draft from the game's nation groups (the preset's turned-on ones, else the mode's).
  const draftGroups = form.layout
    ? form.layout.filter((group) => group.enabled).map((group) => group.name)
    : (modeDefaults?.groups ?? []).map((group) => group.name);
  const draftBlocked =
    form.addOn && DRAFT_BLOCKED_ADDONS.has(form.addOn)
      ? `${addOnOption(form.addOn).label} games hand out nations by luck — they can't be drafts.`
      : null;
  // Mods of the special game mode that aren't on the list yet.
  const listedMods = kindsOn(form.mods ?? modeDefaults?.mods ?? []).map((mod) => mod?.id);
  const lacking = (addOnOption(form.addOn).mods ?? []).filter((name) => !listedMods.some((id) => id && KNOWN_MODS[id]?.name === name));
  const specialMods = lacking.length > 0 ? lacking : null;
  // The Casino: shown but not pickable yet — a click explains why.
  const [unavailable, setUnavailable] = useState<string | null>(null);
  useEffect(() => {
    if (!unavailable) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setUnavailable(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [unavailable]);

  return (
    <div className="space-y-3">
      {(form.customMap || readModMode(form.mode)) && (
        <p className="gm-cut flex gap-2.5 bg-sky-950/60 px-3 py-2.5 text-[12.5px] text-ink-300 shadow-[inset_3px_0_0_var(--color-sky-300)] [--cut:10px]">
          <Info aria-hidden className="mt-px h-4 w-4 shrink-0 text-sky-300" strokeWidth={1.75} />
          {homeServer ? "The Casino, drafts and Wanted games" : "Drafts and Wanted games"} don&apos;t work on this map yet.
        </p>
      )}
      <SectionCard icon={Sparkles} title="Special game mode" subtitle="Shown in purple on the calendar.">
        <div className="grid gap-1">
          {ADD_ONS.filter((addOn) => homeServer || !addOn.value || !HOME_ONLY_ADD_ONS.has(addOn.value)).map((addOn) => {
            const active = form.addOn === addOn.value;
            const locked = addOnLocked(addOn.value, isStaff);
            // Host Management before the switch-on: a test game.
            const testOnly = Boolean(addOn.unavailable) && !locked;
            const Icon = ADD_ON_ICON[addOn.value ?? "none"] ?? Sparkles;
            return (
              <button
                key={addOn.value ?? "none"}
                type="button"
                onClick={() => (locked ? setUnavailable(addOn.label) : update({ addOn: addOn.value }))}
                aria-disabled={locked || undefined}
                aria-pressed={active}
                className={`gm-cut grid grid-cols-[30px_minmax(0,1fr)] items-center gap-2.5 bg-ink-950 px-2.5 py-2 text-left [--cut:8px] ${
                  active
                    ? addOn.value
                      ? "shadow-[inset_0_0_0_1px_oklch(66%_0.2_312)]"
                      : "shadow-[inset_0_0_0_1px_var(--color-brand-400)]"
                    : locked
                      ? "opacity-45 hover:opacity-65"
                      : "hover:bg-ink-800/60"
                }`}
              >
                <span
                  className={`gm-cut grid h-[30px] w-[30px] place-items-center [--cut:6px] ${
                    active ? (addOn.value ? "bg-[oklch(66%_0.2_312)] text-white" : "bg-brand-400 text-brand-950") : "bg-ink-800 text-ink-300"
                  }`}
                >
                  <Icon aria-hidden className="h-4 w-4" strokeWidth={1.75} />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-[13px] font-semibold text-ink-100">{addOn.label}</span>
                  <span className="block text-xs text-ink-400">
                    {testOnly ? "Not switched on yet: Host Management can schedule a test game." : addOn.description}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
        {unavailable && (
          <div
            className="fixed inset-0 z-[2000] flex items-center justify-center bg-ink-950/75 p-4"
            onClick={() => setUnavailable(null)}
          >
            <div
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="addon-unavailable-title"
              className="gm-plate gm-fade-up flex w-full max-w-sm flex-col items-center bg-ink-950 p-5 text-center [--cut:16px]"
              onClick={(event) => event.stopPropagation()}
            >
              <Construction aria-hidden className="h-7 w-7 text-yellow-300" strokeWidth={1.75} />
              <h3 id="addon-unavailable-title" className="gm-title mt-3 text-[24px]">
                Not available right now
              </h3>
              <p className="mt-1.5 text-sm text-ink-300">
                {unavailable} can&apos;t be scheduled right now. It&apos;s coming back with the new Casino website.
              </p>
              <button
                type="button"
                autoFocus
                onClick={() => setUnavailable(null)}
                className="gm-btn gm-btn-primary mt-4"
              >
                OK
              </button>
            </div>
          </div>
        )}
      </SectionCard>

      <SectionCard icon={ClipboardCheck} title="Attendance" subtitle="How no-shows are warned after the game">
        <div className="space-y-1">
          {LOGGING_MODES.map((mode) => {
            const active = form.loggingMode === mode.value;
            return (
              <button
                key={mode.value}
                type="button"
                onClick={() => update({ loggingMode: mode.value })}
                aria-pressed={active}
                className={`gm-cut flex w-full items-start gap-3 bg-ink-950 px-3 py-2.5 text-left [--cut:8px] ${
                  active ? "shadow-[inset_0_0_0_1px_var(--color-brand-400)]" : "hover:bg-ink-800/60"
                }`}
              >
                <span
                  className={`mt-0.5 h-4 w-4 shrink-0 rounded-full border-2 ${
                    active ? "border-brand-400 bg-brand-400 shadow-[inset_0_0_0_3px_var(--color-ink-950)]" : "border-ink-500"
                  }`}
                />
                <span>
                  <span className="block text-[13px] font-semibold text-ink-100">{mode.label}</span>
                  <span className="block text-xs text-ink-400">{mode.description}</span>
                </span>
              </button>
            );
          })}
        </div>
      </SectionCard>

      <SectionCard icon={BellRing} title="Reminder" subtitle="DM every reserved player an hour before the game">
        <Toggle
          checked={form.autoReminder}
          onChange={(autoReminder) => update({ autoReminder })}
          label={form.autoReminder ? "Send a reminder" : "No reminder"}
          description="Players confirm they're coming with the game's checksum below."
        />
        {form.autoReminder && (
          <div className="gm-fade-up mt-3 flex items-center gap-2">
            <input
              value={form.checksum}
              maxLength={4}
              placeholder="····"
              onChange={(event) =>
                update({ checksum: event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4) })
              }
              className="gm-input w-28 text-center font-mono text-lg font-semibold tracking-[0.3em] text-brand-300"
              // Red until it's a real checksum: the game can't be scheduled without it.
              style={checksumReady ? undefined : { boxShadow: "inset 0 0 0 2px var(--color-rose-500)" }}
              aria-invalid={!checksumReady}
              aria-label="Game checksum (4 letters or digits)"
            />
            <span className={`text-[11px] ${checksumReady ? "text-ink-500" : "font-semibold text-rose-300"}`}>
              {checksumReady ? "4 letters or digits" : "Required: the checksum of your in-game lobby"}
            </span>
          </div>
        )}
      </SectionCard>

      {form.mode && (
        <DraftSection draft={form.draft} groups={draftGroups} blocked={draftBlocked} onChange={(draft) => update({ draft })} />
      )}

      {form.mode && (
        <SectionCard icon={Crosshair} title="Wanted" subtitle="A bounty on every reserved nation">
          <Toggle
            checked={form.wanted}
            onChange={(wanted) => update({ wanted })}
            disabled={!form.wanted && form.addOn === "randomizer" && form.casino.secrets}
            label={form.wanted ? "Wanted game" : "Normal game"}
            description={
              !form.wanted && form.addOn === "randomizer" && form.casino.secrets
                ? "Not with House of Secrets: bounties need every nation visible."
                : "Each nation shows its stars (nation + player + co-ops) on the map. Hosts record kills on player records in the Database, during or after the game, and bounties pay commends."
            }
          />
        </SectionCard>
      )}

      {form.mode && (
        <>
          <ResourceListEditor
            kind="rules"
            entries={form.rules}
            standard={modeDefaults?.rules ?? []}
            limit={PRESET_LIMITS.rules}
            onChange={(rules) => update({ rules })}
            note={
              addOnOption(form.addOn).casino
                ? "This is a casino game: the casino rules are added by themselves."
                : "Hosts can still change the list on the Games page after the announcement."
            }
          />
          <ResourceListEditor
            kind="mods"
            entries={form.mods}
            standard={modeDefaults?.mods ?? []}
            limit={PRESET_LIMITS.mods}
            onChange={(mods) => update({ mods })}
            note={specialMods ? `A ${addOnOption(form.addOn).label} game also needs ${specialMods.join(" and ")}. Pick "Our own list" and add ${specialMods.length === 1 ? "it" : "them"}.` : undefined}
          />
        </>
      )}

      {/* Casino settings come last, under everything (Niko, 2026-11-08). */}
      {form.addOn === "randomizer" && <CasinoSection form={form} update={update} gameSec={gameSec} />}
      {form.addOn === "randomizer" && <CoHostsCard form={form} update={update} hosts={hosts} hostId={hostId} />}
    </div>
  );
}
