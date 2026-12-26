import type { RowDataPacket } from "mysql2";
import { MAP_ID, pickedMap, readGameMap, type GameMap } from "@/lib/customMaps/gameMap";
import { forGame } from "@/lib/customMaps/savedMap";
import { getSavedMaps } from "@/lib/customMaps/savedMapStore";
import { getPool } from "@/lib/db";
import { onDecision, upToDate } from "@/lib/modLibrary/decisions";
import { getLibraryStore } from "@/lib/modLibrary/libraryStore";
import type { LibraryVersion } from "@/lib/modLibrary/libraryTypes";
import { isSchedulerDemo } from "@/lib/scheduleStore";
import { sharedCache } from "@/lib/ttlCache";
import { keepAgreed, liveModeMaps, modesOwnMods } from "./modeMaps.ts";
import { modModeValue, type ModeCategory, type ModMode } from "./modMode.ts";
import { rowsToWrite, type FormerNames, type ModeRow } from "./modeRows.ts";

/**
 * `mod_modes`: the game modes that came with a mod (docs/mod-modes.md), with
 * the map each is played on. Host pages and the bot read it, so neither needs
 * the mod library's storage. A mode stays here for good: games were played on
 * it. The bot creates the same table: keep the DDL identical.
 *
 *   listed  0: GameMaster's owner took it off, or moved it to the other branch
 *   map     null: it has none (yet), or its mod isn't a main mod any more
 */
const DDL = `CREATE TABLE IF NOT EXISTS mod_modes (
    mode VARCHAR(64) NOT NULL PRIMARY KEY,
    mod_key VARCHAR(12) NOT NULL,
    label VARCHAR(40) NOT NULL,
    link VARCHAR(200) NOT NULL,
    listed TINYINT(1) NOT NULL DEFAULT 1,
    map MEDIUMTEXT NULL,
    added_at BIGINT NOT NULL,
    INDEX idx_mod_modes_key (mod_key)
)`;

/** One that can be picked, with everything about its map. */
export interface FullModMode extends ModMode {
  key: string;
  game: GameMap;
  notPlayable: string[];
  former: FormerNames;
}

const demo = () => ((globalThis as { __gmModModes?: Map<string, ModeRow> }).__gmModModes ??= new Map<string, ModeRow>());

function readMap(raw: string | null): ModeRow["map"] {
  const map = readGameMap(raw);
  const { not_playable, former } = map ? (JSON.parse(raw!) as { not_playable?: unknown; former?: FormerNames }) : {};
  return map && { ...map, not_playable: Array.isArray(not_playable) ? not_playable.map(String) : [], former: former ?? {} };
}

async function readRows(): Promise<ModeRow[]> {
  if (isSchedulerDemo()) return [...demo().values()];
  const [rows] = await getPool().query<(RowDataPacket & Record<"mode" | "mod_key" | "label" | "link", string> & { listed: number; map: string | null; added_at: number })[]>(
    "SELECT mode, mod_key, label, link, listed, map, added_at FROM mod_modes ORDER BY added_at, mode",
  );
  return rows.map(({ mode, mod_key: key, label, link, listed, map, added_at }) => ({ mode, key, label, link, listed: Boolean(listed), map: readMap(map), addedAt: Number(added_at) }));
}

async function writeRow(row: ModeRow): Promise<void> {
  if (isSchedulerDemo()) {
    demo().set(row.mode, row);
    return;
  }
  await getPool().query(
    `INSERT INTO mod_modes (mode, mod_key, label, link, listed, map, added_at) VALUES (?)
     ON DUPLICATE KEY UPDATE link = VALUES(link), listed = VALUES(listed), map = VALUES(map)`,
    [[row.mode, row.key, row.label, row.link, row.listed ? 1 : 0, row.map && JSON.stringify(row.map), row.addedAt]],
  );
}

const cache = sharedCache<FullModMode[]>("mod-modes", 60_000);
let last: FullModMode[] = [];

/** After anything in the library changed. Never throws: the modes then stay as
 * they are until the next change or visit. Whether it worked. */
export async function refreshModModes(versions?: readonly LibraryVersion[]): Promise<boolean> {
  const [store, library] = [getSavedMaps(), getLibraryStore()];
  if (!store || !library) return true;
  try {
    if (!isSchedulerDemo()) await getPool().query(DDL);
    const all = versions ?? (await library.versions());
    const maps = liveModeMaps(await store.all(), all);
    await keepAgreed(store, maps.values());
    const mapOf = (key: string) => {
      const saved = maps.get(key);
      if (!saved) return null;
      const { map, notPlayable } = forGame(saved);
      return { ...map, not_playable: notPlayable };
    };
    const rows = rowsToWrite(await readRows(), modesOwnMods(all), mapOf, Date.now());
    for (const row of rows) await writeRow(row);
    if (rows.length > 0) cache.delete("all");
    return true;
  } catch (error) {
    console.error("[mod-modes] not brought up to date:", (error as { code?: string }).code ?? error);
    return false;
  }
}

/** The branch a mod's mode is in now. Null: it is not a game mode. Undefined:
 * nothing is known about it yet. */
export async function branchesOfMods(): Promise<Map<string, ModeCategory | null>> {
  const rows = await readRows();
  return new Map(rows.map(({ key }) => {
    const row = rows.find((other) => other.key === key && other.listed);
    return [key, row ? (row.mode.startsWith("Historical") ? "Historical" : "Roleplay") : null];
  }));
}

/** GameMaster's owner moves a mod's mode to a branch, or takes it off. Games
 * already scheduled on it stay as they are, presets come along. */
export async function moveModMode(key: string, to: ModeCategory | null): Promise<ModeRow | null> {
  const rows = (await readRows()).filter((row) => row.key === key);
  const [first] = rows;
  if (!first) return null;
  const mode = to && modModeValue(to, first.label);
  for (const row of rows) if (row.listed && row.mode !== mode) await writeRow({ ...row, listed: false });
  const next = mode ? { ...(rows.find((row) => row.mode === mode) ?? first), mode, map: first.map, listed: true } : { ...first, listed: false };
  if (mode) await writeRow(next);
  const others = rows.map((row) => row.mode).filter((other) => other !== mode);
  if (mode && others.length > 0 && !isSchedulerDemo()) {
    await getPool().query("UPDATE game_presets SET mode = ? WHERE mode IN (?)", [mode, others]);
    await getPool().query("UPDATE IGNORE game_preset_defaults SET mode = ? WHERE mode IN (?)", [mode, others]);
  }
  cache.delete("all");
  return next;
}

/** A mod approved in Discord becomes a mode without anyone opening the Mods page. */
async function hearOwner(): Promise<void> {
  const library = getLibraryStore();
  if (library) await onDecision(async () => refreshModModes(await upToDate(library)));
}

/** Every mode that came with a mod and can be picked. When the database can't
 * be reached, as they were before. */
export async function readModModes(): Promise<FullModMode[]> {
  return cache.get("all", async () => {
    try {
      if (isSchedulerDemo()) await refreshModModes();
      else void hearOwner().catch((error: unknown) => (error as { code?: string }).code !== "ER_NO_SUCH_TABLE" && console.error("[mod-modes] the owner's answers:", error));
      last = (await readRows()).flatMap((row): FullModMode[] => {
        if (!row.listed || !row.map || !MAP_ID.test(row.map.id)) return [];
        const { not_playable: notPlayable, former, ...game } = row.map;
        return [{
          value: row.mode, label: row.label, category: row.mode.startsWith("Historical") ? "Historical" : "Roleplay", link: row.link, map: pickedMap(game, notPlayable), key: row.key, game, notPlayable, former,
        }];
      });
    } catch (error) {
      if ((error as { code?: string }).code === "ER_NO_SUCH_TABLE") last = [];
      else console.error("[mod-modes] not read:", (error as { code?: string }).code ?? error);
    }
    return last;
  });
}

export const findModMode = async (value: string | null | undefined): Promise<FullModMode | null> => (await readModModes()).find((mode) => mode.value === value) ?? null;

/** What pages need of them. */
export const forPages = (modes: readonly FullModMode[]): ModMode[] => modes.map(({ value, label, category, link, map }) => ({ value, label, category, link, map }));

/** The map a game on this mode carries. `mode`: it is the mode's own, so a
 * preset's nation groups count on it. */
export const gameMapOfMode = ({ value, game, notPlayable }: FullModMode) => ({ ...game, not_playable: notPlayable, mode: value });
