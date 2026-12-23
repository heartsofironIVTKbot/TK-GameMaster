import { getPool } from "@/lib/db";
import { modKey, sizeOf, type LibraryVersion } from "./libraryTypes.ts";

/**
 * `mod_library`: the library's list in the database, for the bot's daily
 * Steam check. A copy only (the bucket has the real list), so it is simply
 * written again whenever it differs from what this server wrote last. The bot
 * creates the same table: keep the DDL identical.
 */
const DDL = `CREATE TABLE IF NOT EXISTS mod_library (
    fingerprint CHAR(64) NOT NULL PRIMARY KEY,
    mod_key VARCHAR(220) NOT NULL,
    name VARCHAR(200) NOT NULL,
    workshop_id VARCHAR(12) NULL,
    files_date BIGINT NOT NULL,
    size BIGINT NOT NULL,
    added_at BIGINT NOT NULL,
    added_by VARCHAR(32) NULL,
    added_by_name VARCHAR(64) NULL,
    guild_id VARCHAR(32) NULL,
    INDEX idx_mod_library_workshop (workshop_id)
)`;

let written = "";

/** Never throws: only the update messages depend on it. */
export async function writeLibraryTable(versions: readonly LibraryVersion[]): Promise<void> {
  const sorted = [...versions].sort((a, b) => a.fingerprint.localeCompare(b.fingerprint));
  const state = JSON.stringify(sorted.map(({ fingerprint, filesDate }) => [fingerprint, filesDate]));
  if (state === written || versions.length === 0) return;
  try {
    const db = getPool();
    await db.query(DDL);
    await db.query(
      `INSERT INTO mod_library (fingerprint, mod_key, name, workshop_id, files_date, size, added_at, added_by, added_by_name, guild_id)
       VALUES ? ON DUPLICATE KEY UPDATE files_date = VALUES(files_date)`,
      [
        sorted.map((version) => [
          version.fingerprint, modKey(version), version.name, version.workshopId, version.filesDate, sizeOf(version), version.addedAt,
          version.addedBy?.id ?? null, version.addedBy?.name.slice(0, 64) ?? null, version.addedBy?.guildId ?? null,
        ]),
      ],
    );
    await db.query("DELETE FROM mod_library WHERE fingerprint NOT IN (?)", [sorted.map((version) => version.fingerprint)]);
    written = state;
  } catch (error) {
    console.error("[mod-library] list not written to the database:", (error as { code?: string }).code ?? error);
  }
}
