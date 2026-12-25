"use client";

import { Check, CircleAlert, ClipboardList, Gamepad2, Send, TriangleAlert } from "lucide-react";
import { CASINO_ROOMS, fromCasinoLevel, stepDownHours } from "@/lib/casinoSettings";
import { addOnOption, lockLevelLabel, modeOption } from "@/lib/scheduleOptions";
import type { HostOption } from "@/lib/scheduleTypes";
import { formatInZone, formatRelative, zoneCity } from "@/lib/timeEngine";
import { SectionCard } from "../ui";
import { TABS, tabOfSection, type DerivedSetup, type EditTarget, type SetupForm, type TabId } from "./model";
import Timeline, { type TimelineMarker } from "./Timeline";

/** The Casino rooms that are on, with their re-rolls (majors / minors). */
function casinoRooms(form: SetupForm): string {
  const boxes = form.casino.randomizers;
  return CASINO_ROOMS.filter((room) => boxes[room.key].enabled)
    .map((room) => {
      if (room.key === "build") {
        const { land, navyAir } = boxes.build.rerolls;
        return `Build (land ${land.major}/${land.minor}, navy/air ${navyAir.major}/${navyAir.minor})`;
      }
      const { major, minor } = (boxes[room.key] as { rerolls: { major: number; minor: number } }).rerolls;
      const tiers = room.key === "achievements" ? `, tiers ${boxes.achievements.tierFilter.join(" ")}` : "";
      return `${room.label} (${major}/${minor}${tiers})`;
    })
    .join(", ");
}

export default function ReviewTab({
  form,
  derived,
  timeZone,
  nowSec,
  markers,
  onGoTo,
  editing,
  hosts,
}: {
  form: SetupForm;
  derived: DerivedSetup;
  timeZone: string;
  nowSec: number;
  markers: TimelineMarker[];
  onGoTo: (tab: TabId) => void;
  editing: EditTarget | null;
  hosts: HostOption[];
}) {
  const hostName = (id: string | null) => {
    const host = hosts.find((entry) => entry.discord_id === id);
    return host?.display_name || host?.username || (id === editing?.hostId ? editing?.hostName : null) || "host";
  };
  const mode = modeOption(form.mode);
  const addOn = addOnOption(form.addOn);
  const lockedGroups = form.lockGroups.filter((group) => group.nations.length > 0);
  const gameMs = derived.gameSec * 1000;

  return (
    <div className="space-y-3">
      {derived.issues.length > 0 ? (
        <div className="gm-cut bg-rose-950/60 p-3 [--cut:9px]">
          <p className="flex items-center gap-2 text-sm font-semibold text-rose-100">
            <CircleAlert aria-hidden className="h-4 w-4 text-rose-300" strokeWidth={1.75} />
            Fix {derived.issues.length === 1 ? "this" : "these"} first
          </p>
          <ul className="mt-2 space-y-1">
            {derived.issues.map((issue) => (
              <li key={`${issue.section}-${issue.message}`}>
                <button
                  type="button"
                  onClick={() => onGoTo(tabOfSection(issue.section))}
                  className="flex w-full items-start gap-2 text-left text-xs text-rose-100/90 hover:text-white"
                >
                  <span className="gm-tag h-[19px] shrink-0 bg-rose-900/60 px-2 text-[10.5px] text-rose-100">
                    {TABS.find((tab) => tab.id === tabOfSection(issue.section))?.label}
                  </span>
                  {issue.message}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="gm-cut flex items-center gap-2 bg-emerald-950/70 px-3.5 py-2.5 text-[13px] font-semibold text-emerald-200 [--cut:8px]">
          <Check aria-hidden className="h-4 w-4 shrink-0" strokeWidth={2} />
          Everything checks out: ready to send to the bot.
        </p>
      )}

      {derived.conflicts.length > 0 && (
        <p className="gm-cut flex gap-2 bg-yellow-950/50 px-3 py-2.5 text-xs text-yellow-100 [--cut:8px]">
          <TriangleAlert aria-hidden className="mt-px h-4 w-4 shrink-0 text-yellow-300" strokeWidth={1.75} />
          <span>
            Another host already has a {mode?.category} game that day (
            {derived.conflicts.map((slot) => (slot.host_username ? `@${slot.host_username}` : "a host")).join(", ")}). Both
            games can run: you&apos;ll confirm when you schedule.
          </span>
        </p>
      )}

      <SectionCard icon={Gamepad2} title={mode ? mode.label : "No mode picked"} subtitle={mode?.category}>
        <p className="gm-title text-[30px]">{formatInZone(gameMs, timeZone)}</p>
        <p className="mt-1 text-xs text-ink-400">
          {zoneCity(timeZone)} time, {formatRelative(gameMs)}, unix {derived.gameSec}
        </p>
        {editing && (
          <dl className="mt-3 grid grid-cols-[70px_1fr] gap-x-3 gap-y-1 border-t border-ink-800 pt-3 text-xs">
            <dt className="text-ink-500">Was</dt>
            <dd className={editing.originalGameSec === derived.gameSec ? "text-ink-400" : "text-brand-300"}>
              {editing.originalGameSec === derived.gameSec
                ? "Time unchanged"
                : formatInZone(editing.originalGameSec * 1000, timeZone)}
            </dd>
            <dt className="text-ink-500">Host</dt>
            <dd className={form.handoverTo ? "text-brand-300" : "text-ink-400"}>
              {form.handoverTo
                ? `${hostName(editing.hostId)} → ${hostName(form.handoverTo)}`
                : hostName(editing.hostId)}
            </dd>
          </dl>
        )}
        {editing?.editable === "time_host" && (
          <p className="mt-3 flex gap-2 text-xs text-sky-200">
            <Send aria-hidden className="mt-px h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
            Already announced: the announcement updates, and every reserved player gets a DM about the change.
          </p>
        )}
      </SectionCard>

      {editing?.editable === "time_host" ? null : (
        <Timeline nowSec={nowSec} gameSec={derived.gameSec} markers={markers} timeZone={timeZone} />
      )}

      {editing?.editable !== "time_host" && <SectionCard icon={ClipboardList} title="Settings" subtitle="Everything at a glance.">
        <dl className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-1.5 text-[13px] [&_dd]:text-ink-100 [&_dt]:text-xs [&_dt]:leading-5">
          <dt className="text-ink-500">Announcement</dt>
          <dd className="text-ink-200">
            {derived.announceSec === null
              ? "Not set"
              : form.announceMode === "now"
                ? "Right away"
                : formatInZone(derived.announceSec * 1000, timeZone)}
          </dd>
          <dt className="text-ink-500">Majors</dt>
          <dd className="text-ink-200">
            {lockLevelLabel(form.majorLevel)}
            {!derived.casino && form.unlocks.major.enabled && form.majorLevel !== "All Users" &&
              `, then ${lockLevelLabel(form.unlocks.major.target)} at ${formatInZone(derived.unlockSec.major * 1000, timeZone)}`}
          </dd>
          <dt className="text-ink-500">Minors</dt>
          <dd className="text-ink-200">
            {lockLevelLabel(form.minorLevel)}
            {!derived.casino && form.unlocks.minor.enabled && form.minorLevel !== "All Users" &&
              `, then ${lockLevelLabel(form.unlocks.minor.target)} at ${formatInZone(derived.unlockSec.minor * 1000, timeZone)}`}
          </dd>
          <dt className="text-ink-500">Nation locks</dt>
          <dd className="text-ink-200">
            {lockedGroups.length === 0
              ? "None"
              : lockedGroups
                  .map(
                    (group) =>
                      `${group.label} (${group.nations.length}${
                        group.releaseEnabled
                          ? `, unlocks ${formatInZone(derived.releaseSec[group.id] * 1000, timeZone)}`
                          : ", all game"
                      })`,
                  )
                  .join("; ")}
          </dd>
          <dt className="text-ink-500">Preset</dt>
          <dd className="text-ink-200">{form.presetName ?? "None"}</dd>
          <dt className="text-ink-500">Nation groups</dt>
          <dd className="text-ink-200">
            {form.customMap
              ? "The map's majors and minors"
              : form.layout
              ? `${form.layout.filter((group) => group.enabled).map((group) => group.name).join(", ") || "none"}${
                  form.layout.some((group) => !group.enabled)
                    ? `; off: ${form.layout.filter((group) => !group.enabled).map((group) => group.name).join(", ")}`
                    : ""
                }`
              : "Whole map"}
          </dd>
          {form.customMap && (
            <>
              <dt className="text-ink-500">Map</dt>
              <dd className="text-ink-200">{form.customMap.name}</dd>
            </>
          )}
          <dt className="text-ink-500">Rules</dt>
          <dd className="text-ink-200">
            {form.rules ? form.rules.map((entry) => entry.name || "(unnamed)").join(", ") || "None" : "Standard"}
            {addOn.casino && " + casino rules"}
          </dd>
          <dt className="text-ink-500">Mods</dt>
          <dd className="text-ink-200">
            {form.mods ? form.mods.map((entry) => entry.name || "(unnamed)").join(", ") || "None" : "Standard"}
          </dd>
          <dt className="text-ink-500">Draft</dt>
          <dd className="text-ink-200">
            {form.draft
              ? `${form.draft.teams
                  .map((team) => `${team.name || "?"} (${team.captainName ?? "no captain"}: ${team.groups.join(", ") || "no groups"})`)
                  .join(" vs ")}, ${form.draft.coinFlip ? "coin toss" : `${form.draft.teams[form.draft.firstPicker].name} first`}`
              : "No"}
          </dd>
          <dt className="text-ink-500">Wanted</dt>
          <dd className="text-ink-200">{form.wanted ? "On: bounties on every reserved nation" : "No"}</dd>
          <dt className="text-ink-500">Special game mode</dt>
          <dd className="text-ink-200">
            {addOn.label}
          </dd>
          {form.addOn === "randomizer" && (
            <>
              <dt className="text-ink-500">House of Secrets</dt>
              <dd className="text-ink-200">{form.casino.secrets ? "On: nation, path and achievement sealed until the start" : "Off"}</dd>
              <dt className="text-ink-500">Casino rooms</dt>
              <dd className="text-ink-200">{casinoRooms(form) || "None"}</dd>
              <dt className="text-ink-500">Step-down</dt>
              <dd className="text-ink-200">
                {form.casino.locks.enabled
                  ? `${stepDownHours(form.casino, derived.gameSec)} h before: majors ${lockLevelLabel(fromCasinoLevel(form.casino.locks.degraded.major))}, minors ${lockLevelLabel(fromCasinoLevel(form.casino.locks.degraded.minor))}`
                  : "None"}
              </dd>
            </>
          )}
          {form.addOn === "randomizer" && (
            <>
              <dt className="text-ink-500">Co-hosts</dt>
              <dd className="text-ink-200">
                {form.coHosts.length ? form.coHosts.map((id) => hostName(id)).join(", ") : "None"}
              </dd>
            </>
          )}
          <dt className="text-ink-500">Attendance</dt>
          <dd className="text-ink-200">{form.loggingMode}</dd>
          <dt className="text-ink-500">Reminder</dt>
          <dd className="text-ink-200">{form.autoReminder ? (form.checksum ? `On, checksum ${form.checksum}` : "On, checksum missing") : "Off"}</dd>
          <dt className="text-ink-500">Description</dt>
          <dd className="whitespace-pre-wrap break-words text-ink-200">{form.description.trim() || "None"}</dd>
        </dl>
      </SectionCard>}
    </div>
  );
}
