// The colours and icons hosts give nations and groups: on presets, and on the
// maps they make. The live map, the preset editor and the map maker share them.
import { colorDistance, fromHex, hsvToRgb, shade, toHex, type Rgb } from "./mapReader/colors.ts";

/** "#30437e", "30437E" or "#abc" → "#30437E". Null: not a colour. */
export function readHex(value: unknown): string | null {
  const [, short, long] = (typeof value === "string" && /^#?(?:([0-9a-f]{3})|([0-9a-f]{6}))$/i.exec(value.trim())) || [];
  return short || long ? `#${long ?? [...short].map((digit) => digit + digit).join("")}`.toUpperCase() : null;
}

/** Hue in degrees, strength and brightness from 0 to 1: the colour square's sides. */
export interface Hsv {
  h: number;
  s: number;
  v: number;
}

export const hsvToHex = ({ h, s, v }: Hsv): string => toHex(hsvToRgb(h / 360, s, v));

export function hexToHsv(hex: string): Hsv {
  const [r, g, b] = fromHex(hex).map((part) => part / 255);
  const top = Math.max(r, g, b);
  const range = top - Math.min(r, g, b);
  const turn = range === 0 ? 0 : top === r ? (g - b) / range : top === g ? 2 + (b - r) / range : 4 + (r - g) / range;
  return { h: (turn * 60 + 360) % 360, s: top === 0 ? 0 : range / top, v: top };
}

/** Where each part of the rainbow ends, in degrees. */
const HUES: readonly [number, string][] = [[14, "red"], [42, "orange"], [68, "yellow"], [160, "green"], [192, "turquoise"], [250, "blue"], [290, "purple"], [342, "pink"], [360, "red"]];

/** What people call it: "dark blue". Many colours share a name. */
export function colorName(hex: string): string {
  const { h, s, v } = hexToHsv(hex);
  const light = v * (1 - s / 2);
  if (s < 0.12 || v < 0.12) return light < 0.13 ? "black" : light < 0.38 ? "dark grey" : light < 0.68 ? "grey" : light < 0.93 ? "light grey" : "white";
  const hue = HUES.find(([end]) => h <= end)![1];
  if (hue === "orange" && light < 0.42) return light < 0.25 ? "dark brown" : "brown";
  if (hue === "yellow" && light < 0.4) return "olive";
  return light < 0.36 ? `dark ${hue}` : light > 0.66 ? `light ${hue}` : hue;
}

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
  /** "#RRGGBB" */
  color?: string;
  icon?: GroupIconId;
}

const iconIds: ReadonlySet<string> = new Set(GROUP_ICONS.map((icon) => icon.id));

export const iconName = (id: GroupIconId): string => GROUP_ICONS.find((icon) => icon.id === id)!.name;

/** What is stored of a group's look: nothing at all when nothing was picked,
 * so a preset without colours stays the very same preset. */
export function readLook(raw: { color?: unknown; icon?: unknown }): GroupLook {
  const color = readHex(raw.color);
  return {
    ...(color && { color }),
    ...(typeof raw.icon === "string" && iconIds.has(raw.icon) && { icon: raw.icon as GroupIconId }),
  };
}

/** Nations with a colour of their own, by the bot's names. Always in the same
 * order, so the same choices are the same preset. */
export function readColors(raw: unknown, nations: ReadonlySet<string> | null = null, most = 600): Record<string, string> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
  const colors = Object.entries(raw).flatMap(([nation, value]): [string, string][] => {
    const color = readHex(value);
    return color && nation.length <= 128 && (!nations || nations.has(nation)) ? [[nation, color]] : [];
  });
  return Object.fromEntries(colors.sort(([a], [b]) => (a < b ? -1 : 1)).slice(0, most));
}

/** A group's nations get slightly different shades, so that neighbours in the
 * same group stay apart. White can only get darker, black only lighter. */
const SHADES = [0, 0.18, -0.16, 0.34, -0.26];
const ON_WHITE = [0, -0.15, -0.3, -0.08, -0.22];
const ON_BLACK = [0, 0.16, 0.32, 0.08, 0.24];

function shadesOf(hex: string): string[] {
  const base = fromHex(hex);
  const light = (base[0] * 0.299 + base[1] * 0.587 + base[2] * 0.114) / 255;
  return (light > 0.75 ? ON_WHITE : light < 0.2 ? ON_BLACK : SHADES).map((amount) => toHex(shade(base, amount)));
}

export interface PaintedGroup extends GroupLook {
  enabled?: boolean;
  tiers: { nations: string[] }[];
}

/** Bot name → the colour it is drawn in. Only nations that differ from the
 * map: a nation's own colour first, then its group's. */
export function paintNations(layout: readonly PaintedGroup[] | null | undefined, own: Record<string, string> | null | undefined): Map<string, string> {
  const paint = new Map<string, string>();
  for (const group of layout ?? []) {
    if (!group.color || group.enabled === false) continue;
    const shades = shadesOf(group.color);
    group.tiers.flatMap((tier) => tier.nations).forEach((nation, index) => paint.set(nation, shades[index % shades.length]));
  }
  for (const [nation, color] of Object.entries(own ?? {})) paint.set(nation, color);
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
export const NORMAL_WATER = "#0F1D21";
const SEA = fromHex(NORMAL_WATER);
const SOLID = 0.8;

/** A colour of the map's own the way it looks on it. */
export function onMap(hex: string): string {
  const color = fromHex(hex);
  return toHex([0, 1, 2].map((part) => color[part] * SOLID + SEA[part] * (1 - SOLID)) as unknown as Rgb);
}

/** How a nation is filled in. What a host picked is drawn exactly like that.
 * On water of another colour nothing shines through, so the land looks the
 * same on any. */
export function landFill(color: string, picked: boolean, otherWater: boolean): { fillColor: string; fillOpacity: number } {
  if (picked) return { fillColor: color, fillOpacity: 1 };
  return otherWater ? { fillColor: onMap(color), fillOpacity: 1 } : { fillColor: color, fillOpacity: SOLID };
}

/** Reserved nations get this grey over their own colour, most of it covered
 * (components/nationHighlights.ts), so they end up in these greys. */
const GREY_OVER = fromHex("#232A35");
const RESERVED = [30, 90, 150].map((own) => GREY_OVER.map((part) => part * 0.7 + own * 0.3) as unknown as Rgb);
export const looksReserved = (hex: string): boolean => RESERVED.some((grey) => colorDistance(fromHex(hex), grey) < TOO_ALIKE);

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
