// A mod on a host's PC against the library: what is different, and sending
// just that. Everything is read and compared in the host's own browser.
import { isGame as isWholeGame, type FoundFolder, type PickedFolder } from "../mapReader/browserFolder.ts";
import type { ModInfo } from "../mapReader/gameFiles.ts";
import type { PlannedPack } from "../mapReader/mapWorker.ts";
import { libraryAddress, type MapReader } from "../mapReader/workerClient.ts";
import { ANY_MOD, KNOWN_MODS } from "../modKinds.ts";
import { fetchFromSteam, LibraryError, listVersion, sendPart, type ListedAnswer } from "./libraryClient.ts";
import { isSameCopy, modKey, modsBelow, packsOf, printOf, type LibraryMod, type ListedVersion, type SteamMod, type StoredPack } from "./libraryTypes.ts";
import type { ModNews } from "./modNews.ts";

export type Progress = (step: string, done?: number, total?: number) => void;

/** The copy everyone has: not one that only this server sees so far. */
export const everyonesCopy = (mod: LibraryMod | null): ListedVersion | null => mod?.live ?? null;

/** Whether the library learns something from a look at this mod: its copy
 * could be behind Steam, or was never checked against it. A server that uses
 * another copy than everyone may want theirs again, or have it for all now. */
export function needsLook(mod: LibraryMod): boolean {
  const live = everyonesCopy(mod);
  return !live || mod.versions[0].waitingFor !== undefined || mod.outdated || !live.focuses?.whole || (mod.steam !== null && live.steamDate === undefined);
}

export interface CheckedMod {
  folder: PickedFolder;
  /** Of the whole folder, in bytes. */
  size: number;
  mod: LibraryMod | null;
  steam: SteamMod | null;
  /** Steam didn't answer, which says nothing about the mod. */
  noAnswer?: boolean;
  /** "old": the PC doesn't have what Steam has now, and nothing was compared.
   * "same": the library has exactly these files. */
  state: "new" | "changed" | "same" | "old";
  news: ModNews | null;
  /** What it seems to go on top of: `LibraryMod.parent`. */
  parent: string | null;
  /** Its files leave the map and the game's own folders alone. */
  isExtra: boolean;
  /** The mods it needs, by Steam's word and its own. */
  needs: { ids: string[]; names: string[] };
}

/** Main mods bring their own map or clear folders of the game. What does
 * neither can go with any of them. */
export const looksExtra = ({ replacePaths }: Pick<ModInfo, "replacePaths">, paths: Iterable<string>) =>
  replacePaths.length === 0 && ![...paths].some((path) => /^(map\/definition\.csv$|history\/states\/)/i.test(path));

/** The mod among those it needs that is itself furthest up: TommyKay's needs
 * Road to 56 and the Roleplay mod, and the latter needs Road to 56 too.
 * Without one, it is an add-on or a main mod. What is known about the mod
 * (`key`) comes first, also when the mod it is made for isn't there yet. */
export function suggestParent(ids: readonly string[], names: readonly string[], library: readonly LibraryMod[], isExtra = false, key = ""): string | null {
  if (KNOWN_MODS[key]) return KNOWN_MODS[key].parent;
  const wanted = new Set(names.map((name) => name.toLowerCase()));
  const needed = library.filter((mod) => !mod.isGame && (ids.includes(mod.workshopId ?? "") || mod.versions.some(({ name }) => wanted.has(name.toLowerCase()))));
  return needed.sort((a, b) => modsBelow(b.key, library).length - modsBelow(a.key, library).length)[0]?.key ?? (isExtra ? ANY_MOD : null);
}

/** Look at a mod's folder. `anyVersion`: go on although Steam has another. */
export async function checkMod(reader: MapReader, found: FoundFolder, info: ModInfo, library: readonly LibraryMod[], progress: Progress, anyVersion = false): Promise<CheckedMod> {
  const isGame = found.descriptor === null;
  const mod = library.find(({ key }) => key === modKey({ ...info, isGame })) ?? null;
  progress("Comparing it with Steam");
  const [size, onSteam] = await Promise.all([
    // Steam says nothing about the size of the game.
    isGame ? 0 : found.weigh(),
    mod?.steam || !info.workshopId ? { mod: mod?.steam ?? null, needs: [] } : fetchFromSteam(info.workshopId).catch(() => ({ mod: null, needs: [], noAnswer: true })),
  ]);
  const steam = onSteam.mod;
  const base = { size, mod, steam, news: null, isExtra: false, needs: { ids: onSteam.needs, names: [] as string[] }, ...("noAnswer" in onSteam && onSteam.noAnswer && { noAnswer: true }) };
  // Nothing else is read: it would only be the wrong version.
  if (!anyVersion && steam && steam.size > 0 && steam.size !== size) return { ...base, folder: { name: found.name, files: new Map() }, state: "old", parent: null };

  const folder = await found.open((files) => progress(`Looking through ${files.toLocaleString("en")} files`));
  if (isGame && !isWholeGame(folder)) throw new Error("This is neither a mod nor the game's own folder.");
  const trees = await reader.planPack(folder, true);
  const map = await reader.planPack(folder);
  base.needs.names = map.needs;
  base.isExtra = looksExtra(info, folder.files.keys());
  const parent = mod ? mod.parent : suggestParent(onSteam.needs, map.needs, library, base.isExtra, modKey({ ...info, isGame }));
  const live = everyonesCopy(mod);
  const isIn = (version: ListedVersion | null | undefined) => !!version && isSameCopy(version, { fingerprint: map.fingerprint, focuses: { ...trees, files: [] } });
  if (isIn(live)) return { ...base, folder, state: "same", parent };
  // This server's own copy, which is what Steam has by now: it can count for everyone.
  if (isIn(mod?.versions[0]) && !(mod!.own && !anyVersion && steam)) return { ...base, folder, state: "same", parent };
  if (!mod || !live) return { ...base, folder, state: "new", parent };

  const game = library.find((entry) => entry.isGame);
  const below = modsBelow(mod.key, library);
  if (!isGame && !game) return { ...base, folder, state: "changed", parent };
  try {
    const stack = isGame ? [] : [game!, ...below].map((entry) => everyonesCopy(entry) ?? entry.versions[0]);
    const news = await reader.news(folder, live, stack, !live.focuses || printOf(live.focuses) !== trees.fingerprint);
    return { ...base, folder, state: "changed", news, parent };
  } catch (error) {
    // The game's own check for missing DLC ends up here too: that one is final.
    if (isGame) throw error;
    console.error(error);
    return { ...base, folder, state: "changed", news: { nations: [], lines: [], big: ["GameMaster could not compare it with the copy before."] }, parent };
  }
}

/** Put a mod that was looked at into the library, sending only what it does
 * not have yet. `onlyHere`: for this server, without asking anyone. */
export async function sendMod(
  reader: MapReader, checked: CheckedMod, library: readonly LibraryMod[], choice: { parent?: string | null; onlyHere?: boolean }, progress: Progress,
): Promise<ListedAnswer> {
  const { folder, mod, size, news } = checked;
  const live = everyonesCopy(mod);
  /** Make and send what the library doesn't have. Only for what was planned last. */
  const store = async (there: readonly StoredPack[], { fingerprint }: PlannedPack, older: StoredPack | null, step: string) => {
    const known = there.find((pack) => printOf(pack) === fingerprint);
    if (known) return { fingerprint, files: known.files };
    const { parts, uses } = await reader.makePack(older);
    try {
      for (const [index, [name, part]] of [...parts].entries()) {
        progress(step, index, parts.size);
        await sendPart(libraryAddress(fingerprint) + name, part);
      }
    } catch (error) {
      // This server has sent it before, and the library takes what it has.
      if (!(error instanceof LibraryError && error.status === 409)) throw error;
    }
    return { fingerprint, files: [...parts].map(([name, part]) => ({ name, size: part.size })), uses };
  };

  const send = async (there: readonly StoredPack[]) => {
    const map = await reader.planPack(folder);
    const mapPack = await store(there, map, live, "Sending what is new");
    const trees = await reader.planPack(folder, true);
    const treePack = await store(there, trees, live?.focuses ?? null, "Sending the new focus trees");
    progress("Almost done");
    return listVersion({
      ...mapPack, name: map.name, workshopId: map.workshopId, isGame: map.isGame, filesDate: Math.max(map.filesDate, trees.filesDate),
      focuses: { ...treePack, filesDate: trees.filesDate, whole: trees.whole }, size, parent: choice.parent, news: news?.lines, big: news?.big, onlyHere: choice.onlyHere,
    });
  };
  const there = (mod ? [...mod.versions, ...(live ? [live] : [])] : []).flatMap(packsOf);
  try {
    return await send(there);
  } catch (error) {
    // This server's own copy has files that were everyone's until an update was
    // taken back: the library wants them from this server itself.
    if (there.length === 0 || !(error instanceof LibraryError && error.status === 424)) throw error;
    return send([]);
  }
}
