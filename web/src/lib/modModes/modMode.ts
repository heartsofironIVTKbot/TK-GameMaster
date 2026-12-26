// Game modes that come with a mod: every main mod GameMaster's owner approved
// is one by itself (docs/mod-modes.md). Their names say what they are, so that
// a game keeps its label and branch wherever it is shown, also when its mod is
// long gone: "Roleplay (Old World Blues)". No imports but types: tests load it.
import type { PickedMap } from "../customMaps/gameMap.ts";

export type ModeCategory = "Roleplay" | "Historical";

/** One that can be picked now. */
export interface ModMode {
  /** What games and presets are stored with. */
  value: string;
  label: string;
  category: ModeCategory;
  /** The mod on Steam. */
  link: string;
  map: PickedMap;
}

/** Modes that come with GameMaster and look the same: no mod's mode gets one
 * of these names. */
const BUILT_IN = new Set(["millennium dawn", "novum vexillum", "kaiserreich", "vanilla", "tfb", "oak", "horst", "bffu"]);
export const isBuiltInLabel = (label: string) => BUILT_IN.has(label.toLowerCase());
const PATTERN = /^(Roleplay|Historical) \(([^()]{1,40})\)$/;
const LONGEST = 40;
/** Longer names go without their subtitle. */
const LONG = 28;

export const modModeValue = (category: ModeCategory, label: string) => `${category} (${label})`;

/** What a mode's name says about it. Null: it didn't come with a mod. */
export function readModMode(value: string | null | undefined): { label: string; category: ModeCategory } | null {
  const [, category, label] = PATTERN.exec(value ?? "") ?? [];
  return label && !isBuiltInLabel(label) ? { label, category: category as ModeCategory } : null;
}

/** A mode's label from its mod's name on Steam: without version notes in
 * brackets, "Hearts of Iron IV:", "Mod" at the end and a long subtitle. */
export function modeLabel(name: string): string {
  const plain = name
    .replace(/\[[^\]]*\]|\([^)]*\)/g, " ").replace(/[()[\]]/g, " ")
    // The branch is read from a mode's name: it can only say so once.
    .replace(/historical/gi, "Historic").replace(/roleplay/gi, "RP")
    .replace(/^\s*(hearts of iron (iv|4)|hoi ?(iv|4))\b\s*[:–—-]*/i, "")
    .replace(/\s+/g, " ").trim()
    .replace(/(?<=.) mod$/i, "");
  const [title] = plain.split(/\s*:\s|\s[–—-]\s/);
  return (plain.length > LONG && title ? title : plain).slice(0, LONGEST).trim() || "Mod";
}
