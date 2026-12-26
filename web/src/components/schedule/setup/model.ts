import { Check, Gamepad2, Megaphone, Sparkles, Users, type LucideIcon } from "lucide-react";
import { defaultCasinoConfig, sanitizeCasinoConfig, type CasinoConfig } from "@/lib/casinoSettings";
import {
  ADD_ON_VALUES,
  addOnOption,
  categoryOfMode,
  isLockLevel,
  type LockLevel,
  type LoggingMode,
} from "@/lib/scheduleOptions";
import { pickedMap, type GameMap, type PickedMap } from "@/lib/customMaps/gameMap";
import type { GamePreset, PresetGroup, ResourceEntry } from "@/lib/presetTypes";
import { bookingTimeIssue, canBookDay, type BookingDays } from "@/lib/bookingWindow";
import type {
  CalendarDayLock,
  CalendarSlot,
  SchedulePayload,
  SlotEditability,
  SlotSettings,
  TimeEditPayload,
} from "@/lib/scheduleTypes";
import {
  validateSchedulePayload,
  validateTimeEdit,
  type IssueSection,
  type ValidationIssue,
} from "@/lib/scheduleValidation";
import {
  dateInZone,
  mondayOf,
  timeInZone,
  weekdayName,
  zonedToUnixMs,
  type ConversionStatus,
} from "@/lib/timeEngine";

/** Form state of the game setup page and how it becomes a bot payload. */

/** The form's steps. Players holds who can reserve (access) and the nation locks. */
export type TabId = "game" | "announce" | "players" | "extras" | "review";

export const TABS: { id: TabId; label: string; icon: LucideIcon }[] = [
  { id: "game", label: "Game", icon: Gamepad2 },
  { id: "announce", label: "Announce", icon: Megaphone },
  { id: "players", label: "Players", icon: Users },
  { id: "extras", label: "Extras", icon: Sparkles },
  { id: "review", label: "Review", icon: Check },
];

/** The step a problem is on (access and nation locks are both on Players). */
export function tabOfSection(section: IssueSection): TabId {
  return section === "access" || section === "nations" ? "players" : section;
}

/** Tabs available after the announcement (only day/time/host can change). */
export const TIME_HOST_TABS: TabId[] = ["game", "review"];

/** Every game announces itself (manual /announce_game is gone). */
export type AnnounceMode = "now" | "before" | "custom";

export interface UnlockForm {
  enabled: boolean;
  target: LockLevel;
  hoursBefore: number;
}

export interface LockGroupForm {
  id: string;
  label: string;
  /** Bot reservation slot names. */
  nations: string[];
  releaseEnabled: boolean;
  releaseHoursBefore: number;
}

export interface SetupForm {
  mode: string;
  date: string;
  time: string;
  loggingMode: LoggingMode;
  /** The host's note under the announcement's map link ("" = none). */
  description: string;
  addOn: string | null;
  majorLevel: LockLevel;
  minorLevel: LockLevel;
  announceMode: AnnounceMode;
  announceHoursBefore: number;
  announceDate: string;
  announceTime: string;
  unlocks: { major: UnlockForm; minor: UnlockForm };
  autoReminder: boolean;
  checksum: string;
  lockGroups: LockGroupForm[];
  activeGroupId: string;
  /** Editing only: hand the game to this host (null = keep the host). */
  handoverTo: string | null;
  /** The preset loaded into the form (its settings are copied in). */
  presetId: string | null;
  presetName: string | null;
  /** Require IronLegion for this game; null = the server's setting. */
  ironlegion: boolean | null;
  /** A preset's own nation groups; null = the whole map. */
  layout: PresetGroup[] | null;
  /** The host's own map (Custom maps page); null = the mode's. It replaces `layout`. */
  customMap: PickedMap | null;
  /** Rules / mods to post; null = the mode's standard list. */
  rules: ResourceEntry[] | null;
  mods: ResourceEntry[] | null;
  /** Draft game settings; null = a normal game. */
  draft: DraftForm | null;
  /** Wanted game: bounties on every reserved nation (docs/wanted-system.md). */
  wanted: boolean;
  /** Casino games: rooms, re-rolls and the step-down (Extras → Casino). */
  casino: CasinoConfig;
  /** Casino games: co-hosts' Discord ids. */
  coHosts: string[];
}

export interface DraftTeamForm {
  name: string;
  /** Nation groups the team drafts from. */
  groups: string[];
  captainId: string | null;
  captainName: string | null;
}

export interface DraftForm {
  teams: [DraftTeamForm, DraftTeamForm];
  coinFlip: boolean;
  firstPicker: 0 | 1;
}

/**
 * A new draft's teams: factions split Axis + GEACPS vs everyone else (the old
 * Allies / Axis rule); other layouts are split down the middle for the host
 * to adjust.
 */
export function defaultDraftForm(groups: string[]): DraftForm {
  const axisLike = (name: string) => /^(axis|geacps)$/i.test(name.trim());
  const team = (name: string, picked: string[]): DraftTeamForm => ({ name, groups: picked, captainId: null, captainName: null });
  if (groups.some(axisLike)) {
    return {
      teams: [team("Allies", groups.filter((name) => !axisLike(name))), team("Axis", groups.filter(axisLike))],
      coinFlip: true,
      firstPicker: 0,
    };
  }
  const half = Math.ceil(groups.length / 2);
  return { teams: [team("Team 1", groups.slice(0, half)), team("Team 2", groups.slice(half))], coinFlip: true, firstPicker: 0 };
}

/** An existing game being edited (absent when creating). */
export interface EditTarget {
  slotId: string;
  editable: SlotEditability;
  /** Calendar date the game was on (a later staff lock never blocks it). */
  originalDate: string;
  originalGameSec: number;
  hostId: string;
  hostName: string | null;
  /** The mode it is on came with a mod: the map it was scheduled on stays. */
  modeMap: { mode: string; map: PickedMap } | null;
}

/** The map of a stored game that came with its mode. */
export function modeMapOf({ custom_map: map, not_playable: hidden }: SlotSettings): EditTarget["modeMap"] {
  if (!map?.mode) return null;
  // Nations a preset left out are in that list too.
  return { mode: map.mode, map: pickedMap(map, hidden.filter((nation) => !map.nations.includes(nation))) };
}

let groupCounter = 0;

export function newLockGroup(index: number, label?: string): LockGroupForm {
  groupCounter += 1;
  return {
    id: `group-${Date.now().toString(36)}-${groupCounter}`,
    label: label ?? (index === 0 ? "Locked nations" : `Lock group ${index + 1}`),
    nations: [],
    releaseEnabled: false,
    releaseHoursBefore: 24,
  };
}

export function initialForm(date: string): SetupForm {
  const group = newLockGroup(0);
  return {
    mode: "",
    date,
    time: "20:00",
    // Casual unless the host picks Strict (Niko, 2026-12-05).
    loggingMode: "Casual",
    description: "",
    addOn: null,
    majorLevel: "Trusted",
    minorLevel: "All Users",
    announceMode: "before",
    announceHoursBefore: 24,
    announceDate: date,
    announceTime: "18:00",
    unlocks: {
      major: { enabled: false, target: "All Users", hoursBefore: 12 },
      minor: { enabled: false, target: "All Users", hoursBefore: 24 },
    },
    autoReminder: true,
    // Empty on purpose: the host types the in-game lobby's checksum (2026-12-23).
    checksum: "",
    lockGroups: [group],
    activeGroupId: group.id,
    handoverTo: null,
    presetId: null,
    presetName: null,
    ironlegion: null,
    layout: null,
    customMap: null,
    rules: null,
    mods: null,
    draft: null,
    wanted: false,
    casino: defaultCasinoConfig(),
    coHosts: [],
  };
}

/**
 * Load a preset into the form: its mode, who can reserve, nation locks,
 * nation groups, rules and mods. Day, time, announcement and extras stay.
 */
export function applyPreset(form: SetupForm, preset: GamePreset): SetupForm {
  const data = preset.data;
  // Its locks are on the mode's nations, not on a custom map's.
  const lockGroups =
    form.customMap ? form.lockGroups : data.nation_locks.length > 0
      ? data.nation_locks.map((group, index) => ({
          ...newLockGroup(index, group.label),
          nations: [...group.nations],
          releaseEnabled: group.release_hours_before !== null,
          releaseHoursBefore: group.release_hours_before ?? 24,
        }))
      : [newLockGroup(0)];
  return {
    ...form,
    mode: preset.mode,
    majorLevel: data.major_lock_level,
    minorLevel: data.minor_lock_level,
    lockGroups,
    activeGroupId: lockGroups.some((group) => group.id === form.activeGroupId) ? form.activeGroupId : lockGroups[0].id,
    // The live map finds the preset's colours by this.
    presetId: preset.own_server || preset.shared ? preset.preset_id : null,
    presetName: preset.name,
    ironlegion: data.require_ironlegion ?? null,
    layout: data.layout ? structuredClone(data.layout) : null,
    rules: data.rules ? data.rules.map((entry) => ({ ...entry })) : null,
    mods: data.mods ? data.mods.map((entry) => ({ ...entry })) : null,
  };
}

/** Forget the loaded preset's groups, rules and mods (locks and access stay as they are). */
export function clearPreset(form: SetupForm): SetupForm {
  return { ...form, presetId: null, presetName: null, layout: null, rules: null, mods: null };
}

/** Play on another map. Its nations are others, so nation locks start over. */
export function changeMap(form: SetupForm, customMap: PickedMap | null): SetupForm {
  if (customMap?.id === form.customMap?.id) return form;
  return { ...form, customMap, lockGroups: form.lockGroups.map((group) => ({ ...group, nations: [] })) };
}

/** The groups a mode's own map has by itself: its majors and its minors, all
 * of them. A game keeps those too, but they aren't a preset's. */
const isWholeMap = ({ nations, majors }: GameMap, layout: PresetGroup[]): boolean =>
  layout.every(({ name, tiers }) =>
    (name === "Majors" || name === "Minors") && tiers.length === 1 && !tiers[0].label && tiers[0].nations.every((nation) => majors.includes(nation) === (name === "Majors"))) &&
  layout.reduce((sum, { tiers }) => sum + tiers[0].nations.length, 0) === nations.length;

/** A preset's nation groups, where they apply: a custom map brings its own nations. */
export const presetGroups = (form: SetupForm) => (form.customMap ? null : form.layout);

/** Hours between an earlier instant and the game, for the 1–72h sliders. */
function hoursBefore(gameSec: number, unixSec: number): number {
  return Math.min(72, Math.max(1, Math.round((gameSec - unixSec) / 3600)));
}

/** Prefill the form from a stored game (shown in the host's zone). */
export function formFromSettings(settings: SlotSettings, timeZone: string): SetupForm {
  const gameSec = settings.game_timestamp;
  const date = dateInZone(gameSec * 1000, timeZone);
  const form = initialForm(date);
  form.mode = settings.mode;
  form.time = timeInZone(gameSec * 1000, timeZone);
  form.loggingMode = settings.logging_mode === "Casual" ? "Casual" : "Strict";
  form.description = settings.description ?? "";
  // (A switched-off add-on only arrives here on Host Management's test game: currentAddOn.)
  form.addOn = settings.add_on && ADD_ON_VALUES.has(settings.add_on) ? settings.add_on : null;
  form.majorLevel = isLockLevel(settings.major_lock_level) ? settings.major_lock_level : "Trusted";
  form.minorLevel = isLockLevel(settings.minor_lock_level) ? settings.minor_lock_level : "All Users";

  const announce = settings.announce_timestamp;
  if (announce === null) {
    // Older games scheduled for a manual /announce_game: suggest a time.
    const hoursLeft = Math.floor((gameSec - Date.now() / 1000) / 3600);
    if (hoursLeft >= 2) {
      form.announceMode = "before";
      form.announceHoursBefore = Math.min(24, hoursLeft - 1);
    } else {
      form.announceMode = "now";
    }
  } else {
    const diff = gameSec - announce;
    if (diff > 0 && diff % 3600 === 0 && diff / 3600 <= 72) {
      form.announceMode = "before";
      form.announceHoursBefore = diff / 3600;
    } else {
      form.announceMode = "custom";
    }
    form.announceDate = dateInZone(announce * 1000, timeZone);
    form.announceTime = timeInZone(announce * 1000, timeZone);
  }

  for (const scope of ["major", "minor"] as const) {
    const unlock = settings.automated_unlocks[scope];
    if (unlock && isLockLevel(unlock.target_level)) {
      form.unlocks[scope] = {
        enabled: true,
        target: unlock.target_level,
        hoursBefore: hoursBefore(gameSec, unlock.unlock_timestamp),
      };
    }
  }

  form.autoReminder = settings.automatic_reminder;
  if (settings.scheduled_checksum) form.checksum = settings.scheduled_checksum;

  if (settings.nation_locks.length > 0) {
    form.lockGroups = settings.nation_locks.map((group, index) => ({
      ...newLockGroup(index, group.label),
      nations: [...group.nations],
      releaseEnabled: group.release_timestamp !== null,
      releaseHoursBefore:
        group.release_timestamp !== null ? hoursBefore(gameSec, group.release_timestamp) : 24,
    }));
    form.activeGroupId = form.lockGroups[0].id;
  }
  form.presetId = settings.preset_id;
  form.presetName = settings.preset_name;
  form.ironlegion = typeof settings.require_ironlegion === "boolean" ? settings.require_ironlegion : null;
  // A mode's own map comes with the mode (EditTarget.modeMap), and presets' groups count on it.
  const map = settings.custom_map;
  form.customMap = map && !map.mode ? pickedMap(map, settings.not_playable) : null;
  form.layout = form.customMap || (map && settings.nation_layout && isWholeMap(map, settings.nation_layout)) ? null : settings.nation_layout;
  form.rules = settings.rules;
  form.mods = settings.mods;
  if (settings.casino_settings) form.casino = sanitizeCasinoConfig(settings.casino_settings);
  form.coHosts = [...(settings.co_hosts ?? [])];
  form.wanted = settings.wanted === true;
  if (settings.draft && settings.draft.teams.length === 2) {
    const [one, two] = settings.draft.teams.map((team) => ({
      name: team.name,
      groups: [...team.groups],
      captainId: team.captain_id || null,
      captainName: team.captain_name ?? null,
    }));
    form.draft = {
      teams: [one, two],
      coinFlip: settings.draft.coin_flip,
      firstPicker: settings.draft.first_picker === 1 ? 1 : 0,
    };
  }
  return form;
}

export interface SetupContext {
  timeZone: string;
  nowSec: number;
  today: string;
  /** Games on the board around the chosen day (for conflict warnings). */
  slots: CalendarSlot[];
  locks: CalendarDayLock[];
  editing: EditTarget | null;
  /** How far ahead the host may book (HostProfile.booking_days). */
  booking: BookingDays;
}

export interface DerivedSetup {
  gameSec: number;
  conversion: ConversionStatus;
  announceSec: number | null;
  unlockSec: { major: number; minor: number };
  releaseSec: Record<string, number>;
  casino: boolean;
  /** Ready-to-send body (a time-only edit after the announcement). */
  payload: SchedulePayload | TimeEditPayload | null;
  issues: ValidationIssue[];
  /** Same-day games of the same category by other hosts (heads-up only). */
  conflicts: CalendarSlot[];
  sameDay: CalendarSlot[];
  lockedDay: CalendarDayLock | null;
}

export function deriveSetup(form: SetupForm, context: SetupContext): DerivedSetup {
  const { timeZone, nowSec, today, editing } = context;
  const { unixMs, status } = zonedToUnixMs(form.date, form.time, timeZone);
  const gameSec = Math.floor(unixMs / 1000);
  const casino = Boolean(addOnOption(form.addOn).casino);
  const timeOnly = editing?.editable === "time_host";

  let announceSec: number | null = null;
  if (!timeOnly) {
    if (form.announceMode === "now") announceSec = nowSec;
    // A game sooner than the lead time is announced right away (not "in the past").
    if (form.announceMode === "before") announceSec = Math.max(nowSec, gameSec - form.announceHoursBefore * 3600);
    if (form.announceMode === "custom") {
      announceSec = Math.floor(
        zonedToUnixMs(form.announceDate, form.announceTime, timeZone).unixMs / 1000,
      );
    }
  }

  const unlockSec = {
    major: gameSec - form.unlocks.major.hoursBefore * 3600,
    minor: gameSec - form.unlocks.minor.hoursBefore * 3600,
  };
  const releaseSec: Record<string, number> = {};
  for (const group of form.lockGroups) {
    releaseSec[group.id] = gameSec - group.releaseHoursBefore * 3600;
  }

  const automatedUnlocks: SchedulePayload["automated_unlocks"] = {};
  if (!casino) {
    for (const scope of ["major", "minor"] as const) {
      const unlock = form.unlocks[scope];
      if (unlock.enabled) {
        automatedUnlocks[scope] = { target_level: unlock.target, unlock_timestamp: unlockSec[scope] };
      }
    }
  }

  const timeFields = {
    game_timestamp: gameSec,
    day: weekdayName(form.date),
    week: mondayOf(form.date),
    timezone: timeZone,
  };
  const raw = {
    ...timeFields,
    mode: form.mode,
    logging_mode: form.loggingMode,
    description: form.description.trim(),
    add_on: form.addOn,
    major_lock_level: form.majorLevel,
    minor_lock_level: form.minorLevel,
    announce_timestamp: announceSec,
    automated_unlock: casino || Object.keys(automatedUnlocks).length > 0,
    automated_unlocks: automatedUnlocks,
    automatic_reminder: form.autoReminder,
    scheduled_checksum: form.autoReminder ? form.checksum : null,
    nation_locks: form.lockGroups
      .filter((group) => group.nations.length > 0)
      .map((group) => ({
        label: group.label,
        nations: group.nations,
        release_timestamp: group.releaseEnabled ? releaseSec[group.id] : null,
      })),
    preset_id: form.presetId,
    preset_name: form.presetName,
    require_ironlegion: form.ironlegion,
    nation_layout: presetGroups(form),
    custom_map_id: form.customMap?.id ?? null,
    rules: form.rules,
    mods: form.mods,
    draft: form.draft
      ? {
          teams: form.draft.teams.map((team) => ({ name: team.name, groups: team.groups, captain_id: team.captainId ?? "" })),
          coin_flip: form.draft.coinFlip,
          first_picker: form.draft.coinFlip ? null : form.draft.firstPicker,
        }
      : null,
    wanted: form.wanted,
    casino_settings: form.addOn === "randomizer" ? form.casino : null,
    co_hosts: form.addOn === "randomizer" ? form.coHosts : [],
  };

  const validation = timeOnly
    ? validateTimeEdit(timeFields, nowSec)
    : validateSchedulePayload(raw, nowSec);
  const issues: ValidationIssue[] = validation.ok ? [] : [...validation.issues];

  // A game keeps its own day even if staff locked it after it was booked.
  const keepsDay = editing !== null && form.date === editing.originalDate;
  const lockedDay =
    context.locks.find(
      (lock) => lock.week === mondayOf(form.date) && lock.day === weekdayName(form.date),
    ) ?? null;
  if (lockedDay && !keepsDay) {
    issues.unshift({
      section: "game",
      message: `Staff locked ${weekdayName(form.date)}${lockedDay.reason ? ` (${lockedDay.reason})` : ""} — pick another day.`,
    });
  } else if (!keepsDay && !canBookDay(context.booking, form.date, today, nowSec * 1000, timeZone, form.mode || null)) {
    issues.unshift({ section: "game", message: "That day isn't open for booking — pick another day." });
  } else if (gameSec !== editing?.originalGameSec) {
    // The last bookable day ends mid-day: the exact hour counts (the bot checks the same).
    const tooFar = bookingTimeIssue(context.booking, form.mode, gameSec, nowSec);
    if (tooFar) issues.unshift({ section: "game", message: tooFar });
  }

  const sameDay = context.slots.filter(
    (slot) =>
      slot.slot_id !== editing?.slotId &&
      dateInZone(slot.game_timestamp * 1000, timeZone) === form.date &&
      slot.status !== "cancelled",
  );
  const conflicts = form.mode
    ? sameDay.filter(
        (slot) => !slot.mine && categoryOfMode(slot.mode) === categoryOfMode(form.mode),
      )
    : [];

  return {
    gameSec,
    conversion: status,
    announceSec,
    unlockSec,
    releaseSec,
    casino,
    payload: validation.ok && issues.length === 0 ? validation.value : null,
    issues: dedupeIssues(issues),
    conflicts,
    sameDay,
    lockedDay: keepsDay ? null : lockedDay,
  };
}

function dedupeIssues(issues: ValidationIssue[]): ValidationIssue[] {
  const seen = new Set<string>();
  return issues.filter((issue) => {
    const key = `${issue.section}|${issue.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
