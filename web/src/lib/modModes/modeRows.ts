// The rows of `mod_modes` (modModes.ts) and how they follow the mod library.
import type { GameMap } from "../customMaps/gameMap.ts";
import { isBuiltInLabel, modeLabel, modModeValue } from "./modMode.ts";

/** What a preset can still call this mode's nations: older name → tag. */
export type FormerNames = Record<string, string>;
/** A mode's map, as the table has it. */
export type ModeRowMap = GameMap & { not_playable: string[]; former: FormerNames };

export interface ModeRow {
  mode: string;
  key: string;
  label: string;
  link: string;
  listed: boolean;
  map: ModeRowMap | null;
  addedAt: number;
}

/** The newest map, remembering what its nations were called on those before. */
function withFormer(map: Omit<ModeRowMap, "former">, before: ModeRowMap | null): ModeRowMap {
  const names = [...Object.entries(before?.former ?? {}), ...(before?.nations ?? []).map((name, index) => [name, before!.tags[index]] as const)];
  return { ...map, former: Object.fromEntries(names.filter(([name]) => !map.nations.includes(name))) };
}

/** The rows as they should be: one for each main mod, on its newest map.
 * Gives those that differ from what there is. */
export function rowsToWrite(rows: readonly ModeRow[], mods: readonly { key: string; name: string }[], mapOf: (key: string) => Omit<ModeRowMap, "former"> | null, now: number): ModeRow[] {
  const names = new Set(rows.map(({ mode }) => mode.toLowerCase()));
  const isTaken = (label: string) => isBuiltInLabel(label) || names.has(modModeValue("Roleplay", label).toLowerCase());
  const added = mods.filter(({ key }) => !rows.some((row) => row.key === key)).map(({ key, name }): ModeRow => {
    const label = modeLabel(name);
    let free = label;
    for (let number = 2; isTaken(free); number++) free = `${label.slice(0, 36)} ${number}`;
    names.add(modModeValue("Roleplay", free).toLowerCase());
    const map = mapOf(key);
    return { mode: modModeValue("Roleplay", free), key, label: free, link: `https://steamcommunity.com/sharedfiles/filedetails/?id=${key}`, listed: true, map: map && withFormer(map, null), addedAt: now };
  });
  const isMain = new Set(mods.map(({ key }) => key));
  const changed = rows.flatMap((row) => {
    const newest = isMain.has(row.key) ? mapOf(row.key) : null;
    const map = newest && withFormer(newest, row.map);
    return JSON.stringify(map) === JSON.stringify(row.map) ? [] : [{ ...row, map }];
  });
  return [...added, ...changed];
}
