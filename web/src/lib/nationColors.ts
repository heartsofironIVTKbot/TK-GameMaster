// The colours and icons hosts give nations and groups: on presets, and on the
// maps they make. The live map, the preset editor and the map maker share them.
import { colorDistance, fromHex, shade, toHex } from "./mapReader/colors.ts";

/** Ready colours. Earthy ones: the map's own signs are bright (yellow is
 * picked, green is yours, blue is a co-op, red can't be had) and what is
 * taken turns grey, so these stay clear of all that. */
export const NATION_COLORS = [
  { id: "brick", name: "Brick red", hex: "#B04A3A" },
  { id: "wine", name: "Wine", hex: "#7A2440" },
  { id: "rose", name: "Rose", hex: "#C97B95" },
  { id: "rust", name: "Rust", hex: "#C4692C" },
  { id: "brown", name: "Brown", hex: "#6B4A32" },
  { id: "sand", name: "Sand", hex: "#D3BC8C" },
  { id: "ochre", name: "Ochre", hex: "#B8912F" },
  { id: "olive", name: "Olive", hex: "#75793A" },
  { id: "sage", name: "Sage", hex: "#8FAE83" },
  { id: "forest", name: "Forest green", hex: "#33663F" },
  { id: "teal", name: "Teal", hex: "#2B8580" },
  { id: "sky", name: "Sky blue", hex: "#8AB4D0" },
  { id: "steel", name: "Steel blue", hex: "#4C7BA8" },
  { id: "navy", name: "Navy", hex: "#30437E" },
  { id: "violet", name: "Violet", hex: "#6A4797" },
  { id: "lilac", name: "Lilac", hex: "#AD91CB" },
] as const;

export type ColorId = (typeof NATION_COLORS)[number]["id"];

/** Marks for a group (components/GroupMark.tsx draws them). */
export const GROUP_ICONS = [
  { id: "crown", name: "Crown" },
  { id: "shield", name: "Shield" },
  { id: "swords", name: "Swords" },
  { id: "star", name: "Star" },
  { id: "flag", name: "Flag" },
  { id: "landmark", name: "Government" },
  { id: "handshake", name: "Handshake" },
  { id: "globe", name: "Globe" },
  { id: "anchor", name: "Anchor" },
  { id: "plane", name: "Plane" },
  { id: "factory", name: "Factory" },
  { id: "flame", name: "Flame" },
  { id: "sun", name: "Sun" },
  { id: "moon", name: "Moon" },
  { id: "snowflake", name: "Snowflake" },
  { id: "mountain", name: "Mountain" },
] as const;

export type GroupIconId = (typeof GROUP_ICONS)[number]["id"];

/** How a group looks. Both are only there when the host picked them. */
export interface GroupLook {
  color?: ColorId;
  icon?: GroupIconId;
}

const byId = new Map<string, (typeof NATION_COLORS)[number]>(NATION_COLORS.map((color) => [color.id, color]));
const iconIds: ReadonlySet<string> = new Set(GROUP_ICONS.map((icon) => icon.id));

export const isColorId = (value: unknown): value is ColorId => typeof value === "string" && byId.has(value);
export const hexOf = (id: ColorId): string => byId.get(id)!.hex;
export const colorName = (id: ColorId): string => byId.get(id)!.name;
export const iconName = (id: GroupIconId): string => GROUP_ICONS.find((icon) => icon.id === id)!.name;

/** What is stored of a group's look: nothing at all when nothing was picked,
 * so a preset without colours stays the very same preset. */
export function readLook(raw: { color?: unknown; icon?: unknown }): GroupLook {
  return {
    ...(isColorId(raw.color) && { color: raw.color }),
    ...(typeof raw.icon === "string" && iconIds.has(raw.icon) && { icon: raw.icon as GroupIconId }),
  };
}

/** Nations with a colour of their own, by the bot's names. Always in the same
 * order, so the same choices are the same preset. */
export function readColors(raw: unknown, nations: ReadonlySet<string> | null = null, most = 600): Record<string, ColorId> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
  const colors = Object.entries(raw).filter((entry): entry is [string, ColorId] => isColorId(entry[1]) && entry[0].length <= 128 && (!nations || nations.has(entry[0])));
  return Object.fromEntries(colors.sort(([a], [b]) => (a < b ? -1 : 1)).slice(0, most));
}

/** A group's nations get slightly different shades, so that neighbours in the
 * same group stay apart. */
const SHADES = [0, 0.18, -0.16, 0.34, -0.26];

export interface PaintedGroup extends GroupLook {
  enabled?: boolean;
  tiers: { nations: string[] }[];
}

/** Bot name → the colour it is drawn in. Only nations that differ from the
 * map: a nation's own colour first, then its group's. */
export function paintNations(layout: readonly PaintedGroup[] | null | undefined, own: Record<string, ColorId> | null | undefined): Map<string, string> {
  const paint = new Map<string, string>();
  for (const group of layout ?? []) {
    if (!group.color || group.enabled === false) continue;
    const base = fromHex(hexOf(group.color));
    group.tiers.flatMap((tier) => tier.nations).forEach((nation, index) => paint.set(nation, toHex(shade(base, SHADES[index % SHADES.length]))));
  }
  for (const [nation, color] of Object.entries(own ?? {})) paint.set(nation, hexOf(color));
  return paint;
}

export interface PresetGroupLook {
  name: string;
  nations: readonly string[];
  look: GroupLook;
}

/** How each of a game's groups looks in its preset now. A game keeps the
 * group names it was scheduled with, so one that was renamed in the preset
 * since is found by its nations. */
export function groupLooks(groups: readonly { name: string; tiers: { nations: string[] }[] }[], preset: readonly PresetGroupLook[]): GroupLook[] {
  const key = (name: string) => name.trim().toLowerCase();
  const byName = new Map(preset.map((group) => [key(group.name), group]));
  const taken = new Set(groups.map((group) => key(group.name)));
  const renamed = preset.filter((group) => !taken.has(key(group.name)));
  return groups.map((group) => {
    const same = byName.get(key(group.name));
    if (same) return same.look;
    const own = new Set(group.tiers.flatMap((tier) => tier.nations));
    const shared = (other: PresetGroupLook) => other.nations.filter((nation) => own.has(nation)).length;
    // More than half of them: at most one group can have that.
    return renamed.find((other) => shared(other) * 2 > own.size)?.look ?? {};
  });
}

/** Nations are drawn a little see-through over a dark sea. */
const SEA = fromHex("#0F1D21");
const SOLID = 0.8;

/** A colour the way it looks on the map. */
export function onMap(hex: string): string {
  const color = fromHex(hex);
  return toHex([0, 1, 2].map((part) => color[part] * SOLID + SEA[part] * (1 - SOLID)) as [number, number, number]);
}

/** Below this, two neighbours are hard to tell apart. */
export const TOO_ALIKE = 45;

/** The neighbours that look almost the same as this nation. */
export function lookAlikes(tag: string, neighbors: Readonly<Record<string, readonly string[]>>, colorOf: (tag: string) => string | undefined): string[] {
  const color = colorOf(tag);
  if (!color) return [];
  return (neighbors[tag] ?? []).filter((other) => {
    const theirs = colorOf(other);
    return theirs !== undefined && colorDistance(fromHex(color), fromHex(theirs)) < TOO_ALIKE;
  });
}
