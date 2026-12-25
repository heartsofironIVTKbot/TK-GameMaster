import type { RowDataPacket } from "mysql2";
import { getPool } from "@/lib/db";
import { KNOWN_MODS, type KnownMod } from "@/lib/modKinds";
import { isSchedulerDemo } from "@/lib/scheduleStore";
import { TtlCache } from "@/lib/ttlCache";
import { groupVersions, isEveryones, type LibraryVersion } from "./libraryTypes.ts";

/**
 * `mod_kinds`: what each mod in the library is (main mod, sub-mod, add-on),
 * for the mod lists of games on the website and in the bot's posts. A copy
 * only, like `mod_library`. The bot creates the same table: keep the DDL
 * identical. `parent`: see modKinds.ts.
 */
const DDL = `CREATE TABLE IF NOT EXISTS mod_kinds (
    workshop_id VARCHAR(12) NOT NULL PRIMARY KEY,
    name VARCHAR(200) NOT NULL,
    parent VARCHAR(220) NULL,
    parent_name VARCHAR(200) NULL
)`;

let written = "";

/** Never throws: without it, only the mods everyone knows have a kind. */
export async function writeKindsTable(all: readonly LibraryVersion[]): Promise<void> {
  if (isSchedulerDemo()) return;
  const mods = groupVersions(all.filter(isEveryones));
  const rows = mods.flatMap(({ workshopId, isGame, name, parent }) =>
    workshopId && !isGame ? [[workshopId, name.slice(0, 200), parent, mods.find(({ key }) => key === parent)?.name.slice(0, 200) ?? null]] : []);
  const state = JSON.stringify(rows);
  if (state === written || rows.length === 0) return;
  try {
    const db = getPool();
    await db.query(DDL);
    await db.query(
      `INSERT INTO mod_kinds (workshop_id, name, parent, parent_name) VALUES ?
       ON DUPLICATE KEY UPDATE name = VALUES(name), parent = VALUES(parent), parent_name = VALUES(parent_name)`,
      [rows],
    );
    await db.query("DELETE FROM mod_kinds WHERE workshop_id NOT IN (?)", [rows.map(([id]) => id)]);
    written = state;
  } catch (error) {
    console.error("[mod-library] kinds not written to the database:", (error as { code?: string }).code ?? error);
  }
}

interface KindRow extends RowDataPacket {
  workshop_id: string;
  name: string;
  parent: string | null;
  parent_name: string | null;
}

const kinds = new TtlCache<Record<string, KnownMod>>(5 * 60 * 1000, 1);

/** Every mod whose kind is known, by Workshop number. */
export async function readModKinds(): Promise<Readonly<Record<string, KnownMod>>> {
  if (isSchedulerDemo()) return KNOWN_MODS;
  return kinds
    .get("all", async () => {
      const [rows] = await getPool().query<KindRow[]>("SELECT workshop_id, name, parent, parent_name FROM mod_kinds");
      const added = rows.map(({ workshop_id, name, parent, parent_name }): [string, KnownMod] => [workshop_id, { name, parent, ...(parent_name && { parentName: parent_name }) }]);
      return { ...KNOWN_MODS, ...Object.fromEntries(added) };
    })
    .catch((error: unknown) => {
      // Nothing was written yet, or the database is away.
      if ((error as { code?: string }).code !== "ER_NO_SUCH_TABLE") console.error("[mod-library] kinds not read:", (error as { code?: string }).code ?? error);
      return KNOWN_MODS;
    });
}
