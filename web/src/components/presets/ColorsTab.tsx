"use client";

import { ChevronDown, Layers, Paintbrush, RotateCcw, Waves } from "lucide-react";
import { useState } from "react";
import ColorPicker from "@/components/ColorPicker";
import GroupMark, { GROUP_ICON } from "@/components/GroupMark";
import { GROUP_ICONS, NORMAL_WATER, colorName, iconName, type GroupLook } from "@/lib/nationColors";
import type { PresetGroup } from "@/lib/presetTypes";
import NationPicker from "./NationPicker";
import { colorNations, usedColors, type MakerState } from "./model";
import { Count, NationChip, Section } from "./parts";

const upperFirst = (text: string) => text.replace(/^./, (first) => first.toUpperCase());
const lookText = ({ color, icon }: GroupLook) =>
  upperFirst([color && colorName(color), icon && `${iconName(icon).toLowerCase()} icon`].filter(Boolean).join(", ") || "Normal colours, no icon");

/** The small icon in front of a group's name in the players' list. */
function IconPicker({ label, value, onChange }: { label: string; value: GroupLook["icon"]; onChange: (icon: GroupLook["icon"]) => void }) {
  return (
    <div role="group" aria-label={label} className="grid grid-cols-8 gap-1">
      {GROUP_ICONS.map(({ id, name }) => {
        const Icon = GROUP_ICON[id];
        const on = value === id;
        return (
          <button
            key={id} type="button" title={on ? `${name}: click to take it off` : name} aria-label={name} aria-pressed={on}
            onClick={() => onChange(on ? undefined : id)}
            className={`gm-cut grid h-8 place-items-center [--cut:6px] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink-100 ${
              on ? "bg-brand-400 text-brand-950" : "bg-ink-800 text-ink-300 hover:bg-ink-700 hover:text-ink-100"
            }`}
          >
            <Icon aria-hidden className="h-4 w-4" strokeWidth={1.75} />
          </button>
        );
      })}
    </div>
  );
}

/**
 * The Colours step: a colour and an icon for whole groups, a colour of their
 * own for single nations, and one for the water. Only looks: who can play what stays the same.
 */
export default function ColorsTab({
  state,
  update,
  brush,
  onBrush,
  allNations,
  majors,
  flagOf,
}: {
  state: MakerState;
  update: (patch: Partial<MakerState>) => void;
  /** The colour a click on the map gives; null gives the normal one back. */
  brush: string | null;
  onBrush: (color: string | null) => void;
  allNations: string[];
  majors: Set<string>;
  flagOf: (nation: string) => string | null;
}) {
  const groups = state.layout?.filter((group) => group.enabled) ?? [];
  const painted = Object.entries(state.colors);
  const used = usedColors(state);
  const [waterOpen, setWaterOpen] = useState(false);
  const setLook = (id: string, look: GroupLook) =>
    update({
      layout: state.layout!.map((group): PresetGroup => {
        if (group.id !== id) return group;
        const { color, icon, ...rest } = { ...group, ...look };
        return { ...rest, ...(color && { color }), ...(icon && { icon }) };
      }),
    });
  const paint = (nations: string[], color: string | null) => update({ colors: colorNations(state.colors, nations, color) });
  return (
    <div className="space-y-3">
      <Section icon={Layers} title="Groups" subtitle="A colour for all of a group's nations, and an icon beside its name in the players' list.">
        {!state.layout ? (
          <p className="text-xs text-ink-400">
            This preset plays the whole map. To colour a whole group at once, pick <b className="font-semibold text-ink-200">Our own groups</b> on the Groups step.
          </p>
        ) : (
          <ul className="space-y-1">
            {groups.map((group) => {
              const open = group.id === state.activeGroupId;
              const name = group.name || "Unnamed group";
              return (
                <li key={group.id} className={`gm-cut [--cut:8px] ${open ? "bg-ink-950 shadow-[inset_3px_0_0_var(--color-brand-400)]" : "bg-ink-950"}`}>
                  <button
                    type="button" aria-expanded={open} onClick={() => update({ activeGroupId: open ? null : group.id, activeTier: 0 })}
                    className="flex w-full items-center gap-2.5 px-2.5 py-2 text-left hover:bg-ink-800/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink-100"
                  >
                    {group.color || group.icon ? <GroupMark look={group} size={26} /> : <span aria-hidden className="h-[26px] w-[26px] shrink-0 border border-dashed border-ink-600" />}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-semibold text-ink-100">{name}</span>
                      <span className="block truncate text-[11.5px] text-ink-400">{lookText(group)}</span>
                    </span>
                    <ChevronDown aria-hidden className={`h-4 w-4 shrink-0 text-ink-500 transition-transform ${open ? "rotate-180" : ""}`} strokeWidth={1.75} />
                  </button>
                  {open && (
                    <div className="space-y-2.5 px-2.5 pb-3 pt-1">
                      <ColorPicker label={`Colour of ${name}`} value={group.color ?? null} normal="Normal colours" used={used} onChange={(hex) => setLook(group.id, { color: hex ?? undefined })} />
                      <IconPicker label={`Icon of ${name}`} value={group.icon} onChange={(icon) => setLook(group.id, { icon })} />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      <Section icon={Waves} title="Water" subtitle="The sea and lakes, and everything around the land.">
        <button
          type="button" aria-expanded={waterOpen} onClick={() => setWaterOpen(!waterOpen)}
          className="gm-cut flex w-full items-center gap-2.5 bg-ink-950 px-2.5 py-2 text-left [--cut:8px] hover:bg-ink-800/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink-100"
        >
          <span aria-hidden className="gm-cut h-[26px] w-[26px] shrink-0 border border-ink-600 [--cut:5px]" style={{ background: state.water ?? NORMAL_WATER }} />
          <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-ink-100">{state.water ? upperFirst(colorName(state.water)) : "Normal water"}</span>
          <ChevronDown aria-hidden className={`h-4 w-4 shrink-0 text-ink-500 transition-transform ${waterOpen ? "rotate-180" : ""}`} strokeWidth={1.75} />
        </button>
        {waterOpen && (
          <div className="mt-2.5">
            <ColorPicker label="Colour of the water" value={state.water} normal="Normal water" start="#1B3A5C" water onChange={(water) => update({ water })} />
          </div>
        )}
      </Section>

      <Section
        icon={Paintbrush}
        title="Single nations"
        subtitle="Pick a colour, then click nations on the map. It beats their group's colour."
        right={painted.length > 0 ? <Count>{painted.length}</Count> : undefined}
      >
        <ColorPicker label="Colour to give nations" value={brush} normal="Back to normal" used={used} onChange={onBrush} />
        <div className="mt-3">
          <NationPicker
            nations={allNations} majors={majors} flagOf={flagOf} disabled={false}
            status={(nation) => (state.colors[nation] ? upperFirst(colorName(state.colors[nation])) : "")}
            action={(nation) => (brush ? (state.colors[nation] === brush ? null : `Colour it ${colorName(brush)}`) : state.colors[nation] ? "Back to normal" : null)}
            onPick={(nation) => paint([nation], brush)}
          />
        </div>
        {painted.length > 0 && (
          <>
            <div className="mt-3 flex flex-wrap gap-1">
              {painted.map(([nation, color]) => (
                <span key={nation} className="flex min-w-0 max-w-full items-center" title={`${upperFirst(colorName(color))}, ${color}`}>
                  <span aria-hidden className="h-6 w-2 shrink-0" style={{ background: color }} />
                  <NationChip name={nation} flag={flagOf(nation)} major={majors.has(nation)} onRemove={() => paint([nation], null)} removeLabel={`Give ${nation} its normal colour back`} />
                </span>
              ))}
            </div>
            <button type="button" onClick={() => update({ colors: {} })} className="gm-btn gm-btn-quiet mt-2 h-8 px-3 text-xs">
              <RotateCcw aria-hidden strokeWidth={1.75} /> All back to normal
            </button>
          </>
        )}
      </Section>
    </div>
  );
}
