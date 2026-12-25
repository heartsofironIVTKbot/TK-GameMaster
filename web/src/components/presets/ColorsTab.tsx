"use client";

import { ChevronDown, Layers, Paintbrush, RotateCcw } from "lucide-react";
import ColorPicker from "@/components/ColorPicker";
import GroupMark, { GROUP_ICON } from "@/components/GroupMark";
import { GROUP_ICONS, NATION_COLORS, colorName, hexOf, iconName, onMap, type ColorId, type GroupLook } from "@/lib/nationColors";
import type { PresetGroup } from "@/lib/presetTypes";
import NationPicker from "./NationPicker";
import { colorNations, type MakerState } from "./model";
import { Count, NationChip, Section } from "./parts";

const idOf = (hex: string | null): ColorId | undefined => NATION_COLORS.find((color) => color.hex === hex)?.id;

const lookText = ({ color, icon }: GroupLook) =>
  [color && colorName(color), icon && `${iconName(icon).toLowerCase()} icon`].filter(Boolean).join(", ") || "Normal colours, no icon";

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
 * The Colours step: a colour and an icon for whole groups, and a colour of
 * their own for single nations. Only looks: who can play what stays the same.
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
  brush: ColorId | null;
  onBrush: (color: ColorId | null) => void;
  allNations: string[];
  majors: Set<string>;
  flagOf: (nation: string) => string | null;
}) {
  const groups = state.layout?.filter((group) => group.enabled) ?? [];
  const painted = Object.entries(state.colors);
  const setLook = (id: string, look: GroupLook) =>
    update({
      layout: state.layout!.map((group): PresetGroup => {
        if (group.id !== id) return group;
        const { color, icon, ...rest } = { ...group, ...look };
        return { ...rest, ...(color && { color }), ...(icon && { icon }) };
      }),
    });
  const paint = (nations: string[], color: ColorId | null) => update({ colors: colorNations(state.colors, nations, color) });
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
                      <ColorPicker label={`Colour of ${name}`} value={group.color ? hexOf(group.color) : null} normal="Normal colours" onChange={(hex) => setLook(group.id, { color: idOf(hex) })} />
                      <IconPicker label={`Icon of ${name}`} value={group.icon} onChange={(icon) => setLook(group.id, { icon })} />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      <Section
        icon={Paintbrush}
        title="Single nations"
        subtitle="Pick a colour, then click nations on the map. It beats their group's colour."
        right={painted.length > 0 ? <Count>{painted.length}</Count> : undefined}
      >
        <ColorPicker label="Colour to give nations" value={brush ? hexOf(brush) : null} normal="Back to normal" onChange={(hex) => onBrush(idOf(hex) ?? null)} />
        <div className="mt-3">
          <NationPicker
            nations={allNations} majors={majors} flagOf={flagOf} disabled={false}
            status={(nation) => (state.colors[nation] ? colorName(state.colors[nation]) : "")}
            action={(nation) => (brush ? (state.colors[nation] === brush ? null : `Colour it ${colorName(brush).toLowerCase()}`) : state.colors[nation] ? "Back to normal" : null)}
            onPick={(nation) => paint([nation], brush)}
          />
        </div>
        {painted.length > 0 && (
          <>
            <div className="mt-3 flex flex-wrap gap-1">
              {painted.map(([nation, color]) => (
                <span key={nation} className="flex min-w-0 max-w-full items-center" title={colorName(color)}>
                  <span aria-hidden className="h-6 w-2 shrink-0" style={{ background: onMap(hexOf(color)) }} />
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
