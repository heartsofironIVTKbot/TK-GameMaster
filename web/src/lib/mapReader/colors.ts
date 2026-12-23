// Country colors as the game draws them.
import { asNumber, asText, Block, type Value } from "./block.ts";
import type { GameFiles } from "./gameFiles.ts";

export type Rgb = readonly [number, number, number];

const clamp = (value: number) => Math.max(0, Math.min(255, Math.round(value)));

export function toHex([r, g, b]: Rgb): string {
  return "#" + [r, g, b].map((part) => clamp(part).toString(16).padStart(2, "0")).join("").toUpperCase();
}

export function fromHex(hex: string): Rgb {
  const value = parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

export function hsvToRgb(h: number, s: number, v: number): Rgb {
  const hue = (((h % 1) + 1) % 1) * 6;
  const part = Math.floor(hue);
  const rest = hue - part;
  const p = v * (1 - s);
  const q = v * (1 - s * rest);
  const t = v * (1 - s * (1 - rest));
  const [r, g, b] = [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][part % 6];
  return [clamp(r * 255), clamp(g * 255), clamp(b * 255)];
}

/** `rgb { 57 113 228 }`, `HSV { 0.1 0.5 0.8 }` or a bare `{ 57 113 228 }`. */
export function readColor(value: Value | undefined): Rgb | null {
  if (!(value instanceof Block)) return null;
  const items = value.items();
  const kind = asNumber(items[0]) === undefined ? (asText(items[0]) ?? "").toLowerCase() : "rgb";
  const parts = items.map(asNumber).filter((part) => part !== undefined);
  if (parts.length < 3) return null;
  const [a, b, c] = parts;
  if (kind === "hsv") return hsvToRgb(a, b, c);
  if (kind === "hsv360") return hsvToRgb(a / 360, b / 100, c / 100);
  // A few mods write rgb as fractions.
  if (a <= 1 && b <= 1 && c <= 1 && a + b + c > 0 && !(Number.isInteger(a) && Number.isInteger(b) && Number.isInteger(c))) {
    return [clamp(a * 255), clamp(b * 255), clamp(c * 255)];
  }
  return [clamp(a), clamp(b), clamp(c)];
}

export interface CountryColors {
  /** Tag or cosmetic tag → color. */
  byTag: Map<string, Rgb>;
}

/** The game takes a color from cosmetic.txt when a country has a cosmetic
 * name, then colors.txt, then the country's own file. */
export async function loadColors(files: GameFiles): Promise<CountryColors> {
  const byTag = new Map<string, Rgb>();
  const countryFiles = new Map<string, string>();
  for (const tags of await files.parseFolder("common/country_tags")) {
    for (const [tag, path] of tags.entries()) {
      if (tag !== null && typeof path === "string" && path.includes("/")) countryFiles.set(tag, `common/${path}`);
    }
  }
  await Promise.all(
    [...countryFiles].map(async ([tag, path]) => {
      const color = readColor((await files.parseFile(path, { color: true }))?.get("color"));
      if (color) byTag.set(tag, color);
    }),
  );
  for (const name of ["colors.txt", "cosmetic.txt"]) {
    const list = await files.parseFile(`common/countries/${name}`);
    for (const [tag, entry] of list?.entries() ?? []) {
      const color = entry instanceof Block ? readColor(entry.get("color")) : null;
      if (tag !== null && color) byTag.set(tag, color);
    }
  }
  return { byTag };
}

/** Rough "how different do these look" distance, 0 to about 765. */
export function colorDistance(a: Rgb, b: Rgb): number {
  const red = (a[0] + b[0]) / 2;
  const [dr, dg, db] = [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  return Math.sqrt((2 + red / 256) * dr * dr + 4 * dg * dg + (2 + (255 - red) / 256) * db * db);
}

/** Lighter (above 0) or darker (below 0) by a share of the way to white or black. */
export function shade(color: Rgb, amount: number): Rgb {
  const target = amount > 0 ? 255 : 0;
  const share = Math.abs(amount);
  return [
    clamp(color[0] + (target - color[0]) * share),
    clamp(color[1] + (target - color[1]) * share),
    clamp(color[2] + (target - color[2]) * share),
  ];
}
