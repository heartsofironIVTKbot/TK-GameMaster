"use client";

// Portraits and spirit icons are inline-SVG data URIs or already small
// pictures: nothing for Next's image optimizer, so plain <img> is
// intentional here.
/* eslint-disable @next/next/no-img-element */

import { useState, type CSSProperties, type ReactNode } from "react";
import type { CountryScenarioData, IdeologyInfo, NationalSpirit, NationalSpiritEffect } from "@/data/scenarioData";

/** Muted tints for the number boxes: game data, not status (brown civilian,
 *  green military / army, blue naval, red air). */
const TONES: Record<"brown" | "green" | "blue" | "red", { bg: string; line: string; text: string }> = {
  brown: { bg: "oklch(24% 0.035 60)", line: "oklch(40% 0.06 60)", text: "oklch(80% 0.07 65)" },
  green: { bg: "oklch(23% 0.04 145)", line: "oklch(40% 0.07 145)", text: "oklch(82% 0.09 145)" },
  blue: { bg: "oklch(23% 0.04 245)", line: "oklch(40% 0.07 245)", text: "oklch(80% 0.08 240)" },
  red: { bg: "oklch(23% 0.045 20)", line: "oklch(41% 0.08 20)", text: "oklch(80% 0.09 20)" },
};

function NumberBox({ value, label, note, tone }: { value: number; label: string; note: string; tone: keyof typeof TONES }) {
  const colors = TONES[tone];
  return (
    <div
      className="gm-plate px-1.5 pb-2 pt-2.5 text-center [--cut:10px]"
      style={{ backgroundColor: colors.bg, "--line": colors.line } as CSSProperties}
    >
      <p className="font-display text-[30px] font-extrabold leading-none text-ink-100">{value.toLocaleString()}</p>
      <p className="mt-1 text-xs font-semibold" style={{ color: colors.text }}>
        {label}
      </p>
      <p className="text-[11px] text-ink-500">{note}</p>
    </div>
  );
}

const IDEOLOGY_META = [
  { key: "democratic", label: "Democratic", color: "#3b82f6" },
  { key: "fascism", label: "Fascism", color: "#b45309" },
  { key: "communism", label: "Communism", color: "#dc2626" },
  { key: "nonAligned", label: "Non-Aligned", color: "#6b7280" },
] as const;

const RESOURCE_META = [
  { key: "oil", label: "Oil", color: "#38bdf8" },
  { key: "aluminum", label: "Aluminum", color: "#cbd5e1" },
  { key: "rubber", label: "Rubber", color: "#4ade80" },
  { key: "tungsten", label: "Tungsten", color: "#a78bfa" },
  { key: "steel", label: "Steel", color: "#facc15" },
  { key: "chromium", label: "Chromium", color: "#fb7185" },
  { key: "coal", label: "Coal", color: "#71717a" },
] as const;

type Segment = { value: number; color: string; label?: string };

function conicGradient(segments: Segment[]): string {
  const total = segments.reduce((sum, segment) => sum + segment.value, 0);
  if (total <= 0) return "#1e293b";
  let acc = 0;
  const stops = segments.map((segment) => {
    const start = acc;
    acc += (segment.value / total) * 100;
    return `${segment.color} ${start}% ${acc}%`;
  });
  return `conic-gradient(${stops.join(", ")})`;
}

function Donut({
  segments,
  size = 112,
  thickness = 14,
  hole = "bg-ink-950",
  children,
}: {
  segments: Segment[];
  size?: number;
  thickness?: number;
  /** The centre's colour: the same as what the pie sits on. */
  hole?: string;
  children?: ReactNode;
}) {
  const total = segments.reduce((sum, segment) => sum + segment.value, 0);
  return (
    <div
      className="relative shrink-0 rounded-full"
      style={{ width: size, height: size, background: conicGradient(segments) }}
    >
      <div
        className={`absolute flex flex-col items-center justify-center rounded-full ${hole}`}
        style={{
          top: thickness,
          right: thickness,
          bottom: thickness,
          left: thickness,
        }}
      >
        {children ??
          (total === 0 ? <span className="text-xs text-ink-500">—</span> : null)}
      </div>
    </div>
  );
}

/** Dark silhouette avatar shown when a leader portrait is missing. */
function LeaderPortrait({ scenario }: { scenario: CountryScenarioData }) {
  // Track which source failed (not just a boolean): the component instance
  // persists when the user swaps nations, and a sticky `failed` flag from a
  // previous 404 would wrongly hide the next nation's real portrait.
  const [failedSource, setFailedSource] = useState<string | null>(null);
  const source =
    scenario.leader.portraitUrl || `/assets/portraits/${scenario.tag}.png`;
  const failed = failedSource === source;
  if (!source || failed) {
    return (
      <div className="gm-cut flex h-[70px] w-14 shrink-0 items-center justify-center bg-ink-800 [--cut:7px]">
        <svg
          viewBox="0 0 24 24"
          className="h-8 w-8 text-ink-500"
          fill="currentColor"
          aria-hidden="true"
        >
          <path d="M12 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9Zm0 2c-4.42 0-8 2.24-8 5v1h16v-1c0-2.76-3.58-5-8-5Z" />
        </svg>
      </div>
    );
  }
  return (
    <img
      src={source}
      alt={scenario.leader.name}
      className="gm-cut h-[70px] w-14 shrink-0 object-cover [--cut:7px]"
      onError={() => setFailedSource(source)}
    />
  );
}

/** HOI4-style shield glyph used as the spirit icon fallback. */
function ShieldIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M12 2 4 5v6c0 5 3.4 8.8 8 11 4.6-2.2 8-6 8-11V5l-8-3Z" />
    </svg>
  );
}

/** Spirit badge icon: real PNG when available, else the shield fallback. */
function SpiritIcon({ spirit, className }: { spirit: NationalSpirit; className?: string }) {
  // Same sticky-state guard as LeaderPortrait: remember which URL failed so
  // a new icon (different nation) retries instead of inheriting the failure.
  const [failedSource, setFailedSource] = useState<string | null>(null);
  const failed = failedSource === spirit.iconUrl;
  if (!spirit.iconUrl || failed) {
    return <ShieldIcon className={className ?? "h-4 w-4 text-ink-400"} />;
  }
  return (
    <img
      src={spirit.iconUrl}
      alt=""
      className={className ?? "h-4 w-4 rounded-sm"}
      onError={() => setFailedSource(spirit.iconUrl ?? null)}
    />
  );
}

/** Prettify a raw modifier key when no localised label exists. */
function prettifyModifierKey(key: string): string {
  return key
    .replace(/_/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

/** Format one spirit effect the way the HOI4 tooltip does. */
function formatNumber(value: number, decimals: number): string {
  const factor = 10 ** Math.max(0, Math.min(4, decimals));
  const rounded = Math.round(value * factor) / factor;
  return String(Number(rounded.toFixed(decimals)));
}

function formatSpiritEffect(effect: NationalSpiritEffect): {
  label: string;
  value: string;
  positive: boolean | null;
  yellow: boolean;
} {
  let label = effect.label.includes("_")
    ? prettifyModifierKey(effect.label)
    : effect.label;
  if (typeof effect.value === "string") {
    return { label, value: effect.value, positive: null, yellow: false };
  }
  const percent = effect.percent ?? false;
  if (percent && label.endsWith(" factor")) {
    label = label.slice(0, -" factor".length);
  }
  const scale = percent === true ? 100 : 1;
  const decimals =
    effect.decimals ?? (percent === false ? 2 : 1);
  const scaled = effect.value * scale;
  const suffix = percent === false ? "" : "%";
  // The game's ``Y=`` flag: positive values show in yellow with NO plus
  // sign; negative values fall through to the normal colour logic below.
  const yellow = effect.yellow === true && scaled > 0;
  const sign =
    yellow || effect.kind === "neutral"
      ? ""
      : scaled >= 0
        ? "+"
        : "";
  const value = `${sign}${formatNumber(scaled, decimals)}${suffix}`;
  if (yellow || effect.kind === "neutral") {
    return { label, value, positive: null, yellow };
  }
  const positive = effect.kind === "bad" ? scaled < 0 : scaled >= 0;
  return { label, value, positive, yellow: false };
}

/** Text colour for one formatted effect (null = neutral, uncoulored). */
function effectColor(positive: boolean | null, yellow: boolean): string {
  if (yellow) return "text-yellow-300";
  if (positive === null) return "text-ink-200";
  return positive ? "text-emerald-400" : "text-red-400";
}

/** HOI4-style tooltip card: name, modifier effects, and description. */
function SpiritDetailCard({ spirit }: { spirit: NationalSpirit | null }) {
  if (!spirit) return null;
  const effects = (spirit.effects ?? []).filter(
    (effect) =>
      effect.value !== 0 &&
      effect.value !== "0" &&
      effect.value !== "0.0" &&
      !(typeof effect.value === "string" && /^[-+]?0+\.?0*$/.test(effect.value.trim())),
  );
  const traits = spirit.traits ?? [];
  return (
    <div className="gm-plate mt-2 p-3">
      <div className="flex items-center gap-2.5">
        <SpiritIcon spirit={spirit} className="h-8 w-8 object-contain" />
        <p className="text-sm font-semibold leading-snug text-ink-100">
          {spirit.name}
        </p>
      </div>
      {effects.length > 0 && (
        <ul className="mt-2.5 space-y-1">
          {effects.map((effect) => {
            const formatted = formatSpiritEffect(effect);
            return (
              <li
                key={effect.key}
                className="flex items-baseline justify-between gap-3 text-xs"
              >
                <span className="text-ink-300">{formatted.label}</span>
                <span
                  className={`font-mono font-semibold tabular-nums ${effectColor(
                    formatted.positive,
                    formatted.yellow,
                  )}`}
                >
                  {formatted.value}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {traits.map((trait) => (
        <div key={trait.id} className="mt-2.5">
          <p className="text-xs font-semibold text-ink-200">
            {trait.name}
          </p>
          <ul className="mt-1 space-y-1">
            {trait.effects
              .filter(
                (effect) =>
                  effect.value !== 0 &&
                  effect.value !== "0" &&
                  effect.value !== "0.0",
              )
              .map((effect) => {
                const formatted = formatSpiritEffect(effect);
                return (
                  <li
                    key={effect.key}
                    className="flex items-baseline justify-between gap-3 text-xs"
                  >
                    <span className="text-ink-300">{formatted.label}</span>
                    <span
                      className={`font-mono font-semibold tabular-nums ${effectColor(
                        formatted.positive,
                        formatted.yellow,
                      )}`}
                    >
                      {formatted.value}
                    </span>
                  </li>
                );
              })}
          </ul>
        </div>
      ))}
      {spirit.description && (
        <p className="mt-2.5 text-xs leading-relaxed text-ink-400">
          {spirit.description}
        </p>
      )}
    </div>
  );
}

function StatBar({ label, value, barClass }: { label: string; value: number; barClass: string }) {
  const clamped = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div>
      <div className="flex items-center justify-between gap-1 text-xs text-ink-400">
        {label}
        <span className="font-semibold tabular-nums text-ink-100">{clamped}%</span>
      </div>
      <div className="mt-1.5 h-[5px] w-full overflow-hidden rounded-full bg-ink-800">
        <div className={`h-full rounded-full ${barClass}`} style={{ width: `${clamped}%` }} />
      </div>
    </div>
  );
}

/**
 * Everything a nation's panel says below its name: leader, ideology, spirits,
 * industry, resources and armed forces. The live map's panel and the Custom
 * maps page both use it, so hosts check exactly what players will see.
 */
export default function NationFacts({
  scenario,
  ideologies,
}: {
  scenario: CountryScenarioData;
  /** The map's own parties. Absent: the four vanilla families. */
  ideologies?: Record<string, IdeologyInfo>;
}) {
  const [hoveredSpiritId, setHoveredSpiritId] = useState<string | null>(null);

  // Ideology wheel: total-conversion scenarios (Kaiserreich) ship a registry
  // of their own parties with names + colours; legacy datasets fall back to
  // the four vanilla families.
  const ideologySegments: Segment[] = ideologies
    ? Object.entries(ideologies)
        .map(([key, info]) => ({
          value: scenario.ideology.breakdown[key] ?? 0,
          color: info.color,
          label: info.name,
        }))
        .filter((segment) => segment.value > 0)
    : IDEOLOGY_META.map((meta) => ({
        value: scenario.ideology.breakdown[meta.key] ?? 0,
        color: meta.color,
        label: meta.label,
      }));

  const resourceSegments: Segment[] = RESOURCE_META.map((meta) => ({
    value: scenario.resources[meta.key],
    color: meta.color,
    label: meta.label,
  }));

  const totalResources = resourceSegments.reduce((sum, segment) => sum + segment.value, 0);

  return (
    <>
      {/* Leader & ideology */}
      <section className="gm-plate p-3">
        <div className="flex items-center gap-3">
          <LeaderPortrait scenario={scenario} />
          <div className="min-w-0 flex-1">
            <p className="text-[11.5px] text-ink-500">Leader</p>
            <p className="text-[15px] font-semibold leading-tight text-ink-100">{scenario.leader.name}</p>
            <p className="mt-0.5 text-[12.5px] text-ink-400">{scenario.ideology.name}</p>
          </div>
          <Donut segments={ideologySegments} size={76} thickness={9} hole="bg-ink-900">
            <span className="font-display text-xl font-extrabold leading-none text-ink-100">
              {scenario.ideology.rulingPartyShare}%
            </span>
            <span className="text-[10.5px] text-ink-400">ruling</span>
          </Donut>
        </div>

        {/* Stability & War Support */}
        <div className="mt-3 grid grid-cols-2 gap-3.5">
          <StatBar label="Stability" value={scenario.stability} barClass="bg-sky-300" />
          <StatBar label="War support" value={scenario.warSupport} barClass="bg-[oklch(66%_0.09_60)]" />
        </div>
      </section>

      {/* National spirits */}
      <section>
        <h3 className="mb-2 text-xs font-semibold text-ink-500">National spirits</h3>
        {scenario.nationalSpirits.length === 0 ? (
          <p className="text-xs text-ink-500">No national spirits.</p>
        ) : (
          <>
            <div className="flex flex-wrap gap-2">
              {scenario.nationalSpirits.map((spirit) => (
                <div
                  key={spirit.id}
                  className={`gm-cut h-12 w-12 cursor-help p-1 transition-colors [--cut:8px] ${
                    hoveredSpiritId === spirit.id ? "bg-ink-700" : "bg-ink-800"
                  }`}
                  onMouseEnter={() => setHoveredSpiritId(spirit.id)}
                  onMouseLeave={() =>
                    setHoveredSpiritId((current) =>
                      current === spirit.id ? null : current,
                    )
                  }
                >
                  <SpiritIcon spirit={spirit} className="h-full w-full object-contain" />
                </div>
              ))}
            </div>
            {hoveredSpiritId !== null && (
              <SpiritDetailCard
                spirit={
                  scenario.nationalSpirits.find(
                    (spirit) => spirit.id === hoveredSpiritId,
                  ) ?? null
                }
              />
            )}
          </>
        )}
      </section>

      {/* Industrial capacity */}
      <section>
        <h3 className="mb-2 text-xs font-semibold text-ink-500">Industrial capacity</h3>
        <div className="grid grid-cols-3 gap-2">
          <NumberBox value={scenario.industry.civilianFactories} label="Civilian" note="factories" tone="brown" />
          <NumberBox value={scenario.industry.militaryFactories} label="Military" note="factories" tone="green" />
          <NumberBox value={scenario.industry.navalDockyards} label="Dockyards" note="naval" tone="blue" />
        </div>
      </section>

      {/* Resources */}
      <section>
        <h3 className="mb-2 text-xs font-semibold text-ink-500">Resources</h3>
        <div className="flex items-center gap-[18px]">
          <Donut segments={resourceSegments} size={112} thickness={15}>
            <span className="text-[10.5px] text-ink-400">Total</span>
            <span className="font-display text-xl font-extrabold leading-none text-ink-100">{totalResources}</span>
          </Donut>
          <ul className="flex-1 space-y-1">
            {RESOURCE_META.map((meta) => (
              <li key={meta.key} className="flex items-center gap-2 text-[12.5px] text-ink-300">
                <span className="inline-block h-[9px] w-[9px] rounded-full" style={{ background: meta.color }} />
                {meta.label}
                <span className="ml-auto font-semibold tabular-nums text-ink-100">{scenario.resources[meta.key]}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Armed forces */}
      <section>
        <h3 className="mb-2 text-xs font-semibold text-ink-500">Armed forces</h3>
        <div className="grid grid-cols-3 gap-2">
          <NumberBox value={scenario.armedForces.divisions} label="Divisions" note="army" tone="green" />
          <NumberBox value={scenario.armedForces.totalWarships} label="Warships" note="navy" tone="blue" />
          <NumberBox value={scenario.armedForces.totalAircraft} label="Aircraft" note="air force" tone="red" />
        </div>
      </section>
    </>
  );
}
