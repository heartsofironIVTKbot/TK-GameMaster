// The mod library's list, as the server keeps it and the page shows it.

export interface StoredPack {
  fingerprint: string;
  files: { name: string; size: number }[];
}

/** A mod's focus trees. */
export interface FocusPack extends StoredPack {
  /** Like a version's own: which of two is newer. */
  filesDate: number;
  /** As in PackInfo. Copies made before 26 December 2026 aren't. */
  whole?: true;
}

/** One stored copy of a mod. Never changed once stored: an update is a new
 * version, so a game keeps the exact map it was scheduled with. */
export interface LibraryVersion extends StoredPack {
  name: string;
  workshopId: string | null;
  isGame: boolean;
  /** Copies added before there were focus trees have none until someone adds
   * the mod again. */
  focuses?: FocusPack;
  /** Trees that newer ones took the place of, kept while there is room. */
  earlier?: FocusPack[];
  /** When the newest file in the host's copy was written, in milliseconds.
   * Steam writes a mod's files right after downloading an update, so this
   * tells which of two copies is newer. */
  filesDate: number;
  addedAt: number;
  /** Not there for the first few, which came straight from Niko's PC. */
  addedBy?: LibraryPerson;
}

export interface LibraryPerson {
  id: string;
  name: string;
  /** The server they are a host or developer of. */
  guildId: string;
}

/** A version as browsers see it: who added it by name only. */
export type ListedVersion = Omit<LibraryVersion, "addedBy"> & { addedBy: string | null };

export const listed = ({ addedBy, ...version }: LibraryVersion): ListedVersion => ({ ...version, addedBy: addedBy?.name ?? null });

export interface LibraryMod {
  /** Steam Workshop number, "game", or the name for mods not on Steam. */
  key: string;
  name: string;
  workshopId: string | null;
  isGame: boolean;
  /** Newest first. */
  versions: ListedVersion[];
  /** When Steam last got an update. Null: not on Steam, or hidden there. */
  steamDate: number | null;
  /** Steam has something newer than the library. */
  outdated: boolean;
}

/** Mods are sent and stored in pieces of at most this many bytes. */
export const PART_SIZE = 8 * 1024 * 1024;
/** Backblaze gives 10 GB for free. Nothing is taken past this and MAPS_LIMIT
 * (finished maps), so the library can never cost anything. */
export const LIBRARY_LIMIT = 6.5e9;
/** What one person may add in a day: the game and every big mod fit. */
export const PERSON_LIMIT = 1.5e9;
export const FINGERPRINT = /^[0-9a-f]{64}$/;
/** A mod's own pack is texts-0… and pictures-0…, its focus trees are trees-0…
 * and icons-0…: a site from before there were trees leaves those alone. */
export const PART_NAME = /^(texts|pictures|trees|icons)-\d{1,2}$/;
export const WORKSHOP_ID = /^\d{5,12}$/;

type Packs = StoredPack & Pick<LibraryVersion, "focuses" | "earlier">;

/** Every pack stored for a version. */
export const packsOf = ({ fingerprint, files, focuses, earlier = [] }: Packs): StoredPack[] => [
  { fingerprint, files }, ...(focuses ? [focuses] : []), ...earlier,
];

export const packSize = ({ files }: Pick<StoredPack, "files">) => files.reduce((sum, file) => sum + file.size, 0);
export const sizeOf = (version: Packs) => packsOf(version).reduce((sum, pack) => sum + packSize(pack), 0);

export const modKey = ({ isGame, workshopId, name }: Pick<LibraryVersion, "isGame" | "workshopId" | "name">) =>
  isGame ? "game" : workshopId ?? `name:${name.trim().toLowerCase()}`;

/** Versions → one entry per mod: the game first, then by name. */
export function groupVersions(versions: readonly LibraryVersion[], steamDates: ReadonlyMap<string, number> = new Map()): LibraryMod[] {
  const byKey = new Map<string, ListedVersion[]>();
  for (const version of versions) byKey.set(modKey(version), [...(byKey.get(modKey(version)) ?? []), listed(version)]);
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
