// The mod library's list, as the server keeps it and the page shows it.

/** One stored copy of a mod. Never changed once stored: an update is a new
 * version, so a game keeps the exact map it was scheduled with. */
export interface LibraryVersion {
  fingerprint: string;
  name: string;
  workshopId: string | null;
  isGame: boolean;
  files: { name: string; size: number }[];
  /** When the newest file in the host's copy was written, in milliseconds.
   * Steam writes a mod's files right after downloading an update, so this
   * tells which of two copies is newer. */
  filesDate: number;
  addedAt: number;
}

export interface LibraryMod {
  /** Steam Workshop number, "game", or the name for mods not on Steam. */
  key: string;
  name: string;
  workshopId: string | null;
  isGame: boolean;
  /** Newest first. */
  versions: LibraryVersion[];
  /** When Steam last got an update. Null: not on Steam, or hidden there. */
  steamDate: number | null;
  /** Steam has something newer than the library. */
  outdated: boolean;
}

/** Mods are sent and stored in pieces of at most this many bytes. */
export const PART_SIZE = 8 * 1024 * 1024;
export const FINGERPRINT = /^[0-9a-f]{64}$/;
export const PART_NAME = /^(texts|pictures)-\d{1,2}$/;
export const WORKSHOP_ID = /^\d{5,12}$/;

export const modKey = ({ isGame, workshopId, name }: Pick<LibraryVersion, "isGame" | "workshopId" | "name">) =>
  isGame ? "game" : workshopId ?? `name:${name.trim().toLowerCase()}`;

/** Versions → one entry per mod: the game first, then by name. */
export function groupVersions(versions: readonly LibraryVersion[], steamDates: ReadonlyMap<string, number> = new Map()): LibraryMod[] {
  const byKey = new Map<string, LibraryVersion[]>();
  for (const version of versions) byKey.set(modKey(version), [...(byKey.get(modKey(version)) ?? []), version]);
  const mods = [...byKey].map(([key, list]): LibraryMod => {
    const sorted = [...list].sort((a, b) => b.filesDate - a.filesDate || b.addedAt - a.addedAt);
    const [{ name, workshopId, isGame, filesDate }] = sorted;
    const steamDate = (workshopId && steamDates.get(workshopId)) || null;
    return { key, name, workshopId, isGame, versions: sorted, steamDate, outdated: steamDate !== null && steamDate > filesDate };
  });
  return mods.sort((a, b) => Number(b.isGame) - Number(a.isGame) || a.name.localeCompare(b.name));
}

export interface SaveMods {
  /** Library mods the save was played with. */
  found: LibraryMod[];
  /** Names of the save's mods the library does not have. */
  missing: string[];
}

/** A save lists its mods by name only. */
export function matchSaveMods(names: readonly string[], library: readonly LibraryMod[]): SaveMods {
  const byName = new Map<string, LibraryMod>();
  for (const mod of [...library].reverse()) for (const version of mod.versions) byName.set(version.name.trim().toLowerCase(), mod);
  const found = new Set<LibraryMod>();
  const missing: string[] = [];
  for (const name of names) {
    const mod = byName.get(name.trim().toLowerCase());
    if (mod) found.add(mod);
    else missing.push(name);
  }
  return { found: [...found], missing };
}
