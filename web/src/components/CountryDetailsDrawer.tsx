"use client";

// Flags are small pictures or inline-SVG data URIs: nothing for Next's image
// optimizer, so plain <img> is intentional here.
/* eslint-disable @next/next/no-img-element */

import { ChevronDown, PanelRightClose, PanelRightOpen, X } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import FocusTreeButton, { type OwnTree } from "@/components/focus/FocusTreeButton";
import NationFacts from "@/components/NationFacts";
import { majorTagsFor } from "@/data/nationCategories";
import {
  DEFAULT_SCENARIO,
  placeholderFlag,
  type CountryScenarioData,
  type ScenarioId,
} from "@/data/scenarioData";
import { getCountryData, useScenarioNations } from "@/data/scenarioNations";
import type {
  NationFeatureProps,
  SelectionKind,
} from "@/lib/types";

interface CountryDetailsDrawerProps {
  selected: NationFeatureProps;
  selectionKind: SelectionKind;
  /** Locked by the host or a preset (or the lobby is in lockdown): no one can reserve it. */
  nationLocked?: boolean;
  ownerLabel: string | null;
  /** Collapsed state, owned by the page so the top bar arrow can toggle it. */
  minimized: boolean;
  /** Active scenario id (drives the scraped country data lookup). */
  scenarioId: ScenarioId;
  /** Mods of the game that the map's data doesn't have. */
  otherMods?: string[];
  /** Another focus tree than the map's (the Great Game). */
  ownTree?: OwnTree | null;
  onToggleMinimized: () => void;
  /** Close the panel (clears the selection). */
  onClose: () => void;
  /** Replaces the status chip in the header (null: no chip). Used by pages with their own status, e.g. the Great Game. */
  statusTag?: { label: string; className: string } | null;
  /** The page's own words about this nation, above its facts (the Great Game: who plays it, its boost and rules). */
  intro?: ReactNode;
  /** Phones: what the page shows over the bottom of the panel, which leaves room for it. */
  below?: "nothing" | "button" | "button and timer";
}

/** How the selected nation stands for the viewer: the tag in the panel's header. */
const SELECTION_TAGS: Record<SelectionKind, { label: string; className: string }> = {
  pending: { label: "Pending claim", className: "bg-yellow-950/80 text-yellow-200" },
  self: { label: "Your nation", className: "bg-emerald-950/80 text-emerald-300" },
  locked: { label: "Reserved", className: "bg-rose-950/80 text-rose-300" },
  coop: { label: "Co-op available", className: "bg-sky-950/80 text-sky-200" },
};

function ownerHandle(ownerLabel: string | null): string {
  if (!ownerLabel) return "another player";
  return ownerLabel.startsWith("Discord user ") ? ownerLabel : `@${ownerLabel}`;
}

export default function CountryDetailsDrawer({
  selected,
  selectionKind,
  nationLocked = false,
  ownerLabel,
  minimized,
  scenarioId = DEFAULT_SCENARIO,
  otherMods,
  ownTree,
  onToggleMinimized,
  onClose,
  statusTag,
  intro,
  below = "button",
}: CountryDetailsDrawerProps) {
  // The scenario's nations load on demand; until then the panel shows the
  // name and a short loading line instead of placeholder numbers.
  const nations = useScenarioNations(scenarioId);
  const loading = nations === null;
  const scenario: CountryScenarioData = useMemo(
    () => getCountryData(selected.tag, selected.name, scenarioId, nations),
    [selected, scenarioId, nations],
  );

  // Phones: which nation's full details are open ("More about").
  const [expandedFor, setExpandedFor] = useState<string | null>(null);

  const isMajor = majorTagsFor(scenarioId).has(scenario.tag);

  const status =
    statusTag !== undefined
      ? statusTag
      : nationLocked && selectionKind === "pending"
        ? { label: "Locked", className: "bg-ink-800 text-ink-300" }
        : SELECTION_TAGS[selectionKind];
  const flag = (
    <img
      src={scenario.flagUrl || `/assets/flags/${scenario.tag}.png`}
      alt={`${scenario.name} flag`}
      className="gm-cut h-9 w-14 shrink-0 object-cover [--cut:6px]"
      onError={(event) => {
        event.currentTarget.src = placeholderFlag(scenario.tag);
      }}
    />
  );

  if (minimized) {
    return (
      <aside className="country-drawer absolute right-0 top-14 z-[1000] hidden w-12 flex-col items-center gap-3 border-l border-ink-800 bg-ink-950 py-3 text-ink-100 sm:flex">
        <button
          type="button"
          aria-label="Open the nation panel"
          title="Open the nation panel"
          className="gm-btn gm-btn-quiet h-8 w-8 p-0"
          onClick={onToggleMinimized}
        >
          <PanelRightOpen aria-hidden />
        </button>
        <img
          src={scenario.flagUrl || `/assets/flags/${scenario.tag}.png`}
          alt={`${scenario.name} flag`}
          className="h-6 w-9 object-cover outline outline-1 outline-white/10"
          onError={(event) => {
            event.currentTarget.src = placeholderFlag(scenario.tag);
          }}
        />
        <span className="text-[11px] font-semibold text-ink-400 [writing-mode:vertical-rl]">{scenario.name}</span>
      </aside>
    );
  }

  const expanded = expandedFor === scenario.tag;
  const focusTree = (className = "") => (
    <FocusTreeButton
      key={`${scenarioId} ${scenario.tag}`}
      scenarioId={scenarioId}
      tag={selected.tag}
      nation={scenario.name}
      flagUrl={scenario.flagUrl || `/assets/flags/${scenario.tag}.png`}
      otherMods={otherMods}
      ownTree={ownTree}
      className={className}
    />
  );

  return (
    <aside
      data-tour="map.details"
      className={`country-drawer absolute inset-x-0 bottom-0 z-[1000] flex max-h-[calc(100%-9.5rem)] flex-col border-t border-ink-800 bg-ink-950 ${below === "nothing" ? "pb-3" : below === "button" ? "pb-28" : "pb-[172px]"} text-ink-100 sm:inset-x-auto sm:right-0 sm:top-14 sm:max-h-none sm:w-[380px] sm:border-l sm:border-t-0 sm:pb-0`}
    >
      {/* Header: flag, name, Major / Minor and how this nation stands for
          you; fold (wide screens) and close. */}
      <div className="flex items-center gap-3 border-b border-ink-800 py-3.5 pl-4 pr-2.5">
        {flag}
        <div className="min-w-0 flex-1">
          <h2 className="gm-title truncate text-[26px]">{scenario.name}</h2>
          <p className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <span className="gm-tag bg-ink-800 text-ink-300">{isMajor ? "Major power" : "Minor nation"}</span>
            {status && <span className={`gm-tag gm-tag-dot ${status.className}`}>{status.label}</span>}
          </p>
        </div>
        <div className="flex shrink-0 self-start">
          <button
            type="button"
            aria-label="Fold the nation panel"
            title="Fold the panel"
            className="gm-btn gm-btn-quiet hidden h-8 w-8 p-0 sm:inline-flex"
            onClick={onToggleMinimized}
          >
            <PanelRightClose aria-hidden />
          </button>
          <button type="button" aria-label="Close the nation panel" title="Close" className="gm-btn gm-btn-quiet h-8 w-8 p-0" onClick={onClose}>
            <X aria-hidden />
          </button>
        </div>
      </div>

      {/* Phones: the sheet stays short until "More about" opens the rest. */}
      {intro && !expanded && <div className="max-h-[30dvh] overflow-y-auto px-4 pt-3 sm:hidden">{intro}</div>}
      <div className="px-2.5 py-1.5 sm:hidden">
        <button
          type="button"
          onClick={() => setExpandedFor(expanded ? null : scenario.tag)}
          aria-expanded={expanded}
          className="gm-btn gm-btn-quiet h-8 max-w-full px-2"
        >
          <span className="truncate">{expanded ? "Less" : `More about ${scenario.name}`}</span>
          <ChevronDown aria-hidden className={expanded ? "rotate-180" : ""} />
        </button>
        {!expanded && focusTree("mb-1.5")}
      </div>

      {/* Body */}
      <div className={`${expanded ? "block" : "hidden"} min-h-0 flex-1 space-y-[18px] overflow-y-auto p-4 sm:block`}>
        {intro}
        {loading ? (
          <p className="text-xs text-ink-500">Loading nation details…</p>
        ) : (
          <NationFacts scenario={scenario} ideologies={nations?.ideologies} resources={nations?.resources} belowSpirits={focusTree()} />
        )}

        {/* Locked / Co-Op notices */}
        {selectionKind === "locked" && (
          <p className="gm-plate bg-rose-950/50 p-2.5 text-xs text-rose-100 [--line:color-mix(in_oklab,var(--color-rose-400)_30%,transparent)]">
            This nation is already taken by {ownerHandle(ownerLabel)} in this lobby.
          </p>
        )}
        {selectionKind === "coop" && (
          <p className="gm-plate bg-sky-950/50 p-2.5 text-xs text-sky-100 [--line:color-mix(in_oklab,var(--color-sky-300)_35%,transparent)]">
            This major power is held by {ownerHandle(ownerLabel)}. You can ask to co-op it.
          </p>
        )}
      </div>

    </aside>
  );
}
