// The focus trees of a saved map: what a browser sends is checked here, field
// by field, before players' browsers get it.
import type { TreeLine } from "./makeTrees.ts";

/** trees-0:1024:2048 → which file, from where, how many bytes: one gzip. */
export const TREES_NAME = /^trees-\d{1,2}$/;
export const TREE_PLACE = /^(trees-\d{1,2}):(\d{1,8}):(\d{1,7})$/;
/** 2.icons-1:1024:2048 → the map's third library copy, and where in it. */
export const ICON_PLACE = /^(\d{1,2})\.(icons-\d{1,2}):(\d{1,8}):(\d{1,7})$/;
export const TAG = /^[A-Z0-9]{2,4}$/;
const PICTURE = /^(\d{1,2}\.icons-\d{1,2}|pictures-[0-3]):\d{1,8}:\d{1,7}$/;

type Check = (value: unknown) => boolean;

const text: Check = (value) => typeof value === "string" && value.length <= 20_000;
const number: Check = (value) => typeof value === "number" && Number.isFinite(value);
const yes: Check = (value) => value === true;
const flag: Check = (value) => typeof value === "boolean";
const picture: Check = (value) => value === null || (typeof value === "string" && PICTURE.test(value));
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const orNull = (check: Check): Check => (value) => value === null || check(value);
const listOf = (check: Check, most = 5000): Check => (value) => Array.isArray(value) && value.length <= most && value.every(check);
const recordOf = (check: Check, most = 5000): Check => (value) => isRecord(value) && Object.keys(value).length <= most && Object.values(value).every(check);
/** Exactly these fields; those in `more` may be missing. */
const shape = (fields: Record<string, Check>, more: Record<string, Check> = {}): Check => (value) =>
  isRecord(value) && Object.keys(fields).every((key) => key in value) && Object.entries(value).every(([key, entry]) => (fields[key] ?? more[key])?.(entry) === true);

/** Real conditions inside conditions go some 45 deep. */
const DEEPEST = 200;

/** Any plain data, not nested without end. */
function plain(value: unknown, depth = 0): boolean {
  if (typeof value !== "object" || value === null) return value === null || text(value) || number(value) || flag(value);
  return depth < DEEPEST && Object.values(value).every((entry) => plain(entry, depth + 1));
}
const data: Check = (value) => plain(value);

const lines = listOf(shape({ depth: number, text }, { unsure: yes, met: flag, spaced: yes }));
const ids = listOf(text);
const textIcons = shape({
  sheet: (value) => value === "" || (value !== null && picture(value)), size: listOf(number, 2), places: recordOf(listOf(number, 5)),
});
const focus = shape(
  { id: text, name: text, description: text, icon: picture, x: number, y: number, days: number, needs: listOf(ids), excludes: ids, filters: ids, available: lines, bypass: lines, effects: lines },
  { alternate: picture, overlay: picture, plate: text, cancel: lines, unmet: text, done: yes, open: yes },
);
const place = listOf(number);
const isTree = shape(
  {
    tree: text, focuses: listOf(focus), shortcuts: listOf(shape({ name: text, to: text }, { zoom: number })),
    parts: listOf(shape({ kind: text, focuses: place, paths: listOf(shape({ name: text, level: number, focuses: place }, { ideology: text })) })),
    opensAt: orNull(shape({ x: number, y: number })), current: orNull(shape({ id: text, days: number })), unsure: ids,
    plates: recordOf(shape({ open: picture, closed: picture, done: picture })), filterList: listOf(shape({ id: text, name: text, icon: picture })), textIcons,
  },
  { alternates: shape({ name: text, icon: picture }) },
);
const isGains = shape({ stats: data, things: data, start: data, focuses: data, dates: data, dangers: data, order: data, textIcons });

/** One line of a file of trees; null when anything about it is wrong. */
export function readTreeLine(line: string): TreeLine | null {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return null;
  }
  const isLine = shape({ tag: (tag) => typeof tag === "string" && TAG.test(tag), tree: isTree }, { gains: isGains });
  return isLine(value) ? (value as TreeLine) : null;
}
