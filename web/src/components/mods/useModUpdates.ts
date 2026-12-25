"use client";

import { useEffect, useRef, useState } from "react";
import { droppedEntries, readDropped, sortPickedFiles, type FoundFolder } from "@/lib/mapReader/browserFolder";
import { readDescriptor, type ModInfo } from "@/lib/mapReader/gameFiles";
import { MapReader } from "@/lib/mapReader/workerClient";
import { fetchLibrary, type LibraryView, type ListedAnswer } from "@/lib/modLibrary/libraryClient";
import { matchSaveMods, modKey, nameKey, type LibraryMod } from "@/lib/modLibrary/libraryTypes";
import { checkMod, needsLook, sendMod, suggestParent, type CheckedMod } from "@/lib/modLibrary/updateMod";

/** What is being waited for. Without numbers nobody knows how long. */
export interface Work {
  text: string;
  done?: number;
  total?: number;
}

/** What someone is about to drop here. The game is only for the owner. */
export type UploadKind = "mods" | "game";

/** Where a mod from the host's PC stands. */
export type ModState =
  /** To be opened. */
  | "queued"
  | "checking"
  /** Something to send, once the host says so. */
  | "ready"
  /** The library has it. */
  | "same"
  /** Steam has something newer than this PC. */
  | "old"
  /** Not in the library. Opened when the host wants it there. */
  | "unknown"
  | "sending"
  | "sent"
  | "failed";

export interface ModEntry {
  /** Of its folder. */
  id: string;
  name: string;
  key: string;
  found: FoundFolder;
  info: ModInfo;
  state: ModState;
  checked?: CheckedMod;
  answer?: ListedAnswer;
  error?: string;
  /** For a new mod: what it goes on top of. */
  parent: string | null;
  /** The host said so, so nothing is suggested any more. */
  isChosen?: boolean;
  /** Only for this server: it isn't what Steam has. */
  onlyHere?: boolean;
}

const entryOf = (found: FoundFolder): ModEntry => {
  const isGame = found.descriptor === null;
  const info = readDescriptor(found.name, found.descriptor === null ? null : new TextEncoder().encode(found.descriptor));
  return { id: found.name, name: isGame ? "Hearts of Iron IV" : info.name, key: modKey({ ...info, isGame }), found, info, state: "queued", parent: null };
};

/** The mods of a save: their names, and what Steam knows those as. */
export interface SaveNeeds {
  names: readonly string[];
  steamId: (name: string) => string | undefined;
}
const NO_SAVE: SaveNeeds = { names: [], steamId: () => undefined };

/** Whether a folder's mod is the one a save calls this. */
export const isCalled = (name: string, mod: Pick<ModEntry, "name" | "info">, { steamId }: Pick<SaveNeeds, "steamId">) =>
  nameKey(mod.name) === nameKey(name) || (mod.info.workshopId !== null && mod.info.workshopId === steamId(name));

/** Another mod the save lacks and this one names as needed. */
export const needsFirst = ({ name, checked }: ModEntry, missing: readonly string[]): string | undefined =>
  missing.find((other) => nameKey(other) !== nameKey(name) && checked?.needs.names.some((needed) => nameKey(needed) === nameKey(other)));

const isNew = ({ state, checked }: ModEntry) => state === "ready" && checked?.mod === null;

/** The library as it will be once the new mods of this go are in it: a main
 * mod and its sub-mods can be added together. */
function withNew(library: readonly LibraryMod[], entries: readonly ModEntry[]): LibraryMod[] {
  return [
    ...library,
    ...entries.filter((entry) => isNew(entry) && !library.some(({ key }) => key === entry.key)).map(({ key, name, info: { workshopId }, parent }): LibraryMod => ({
      key, name, workshopId, parent, isGame: false, own: false, live: null, steam: null, outdated: false,
      versions: [{ fingerprint: key, files: [], name, workshopId, isGame: false, filesDate: 0, addedAt: 0, addedBy: null }],
    })),
  ];
}

/** Each addition can be what another one goes on top of. */
function suggested(entries: readonly ModEntry[], library: readonly LibraryMod[]): ModEntry[] {
  const all = withNew(library, entries);
  return entries.map((entry) => {
    if (!isNew(entry) || entry.isChosen) return entry;
    const { needs: { ids, names }, isExtra } = entry.checked!;
    return { ...entry, parent: suggestParent(ids, names, all.filter(({ key }) => key !== entry.key), isExtra, entry.key) };
  });
}

/** What others go on top of is sent before them. */
function inSendingOrder(entries: readonly ModEntry[]): ModEntry[] {
  const left = [...entries];
  const order: ModEntry[] = [];
  while (left.length > 0) {
    const next = left.findIndex((entry) => !isNew(entry) || !left.some(({ key }) => key === entry.parent));
    order.push(...left.splice(Math.max(next, 0), 1));
  }
  return order;
}

/** When there was nothing usable in a folder. */
const WRONG_FOLDER: Record<UploadKind, string> = {
  mods: "There are no mods in that folder. The right one is named 394360. A single mod's folder works too.",
  game: "That isn't the game's folder. The right one is named Hearts of Iron IV and is in Steam's folder common. The one in your Documents only has saves and settings.",
};

/** Inside a sentence. */
const lower = (step: string) => step.charAt(0).toLowerCase() + step.slice(1);
const wordsOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * Updating mods from the folders on a host's PC: find those that need it,
 * show what is different, and send it. `onLibrary` hears whenever the library
 * was read again, `onSent` which mods were added (`refresh`: read it again).
 * `save`: what the save a map is made from needs. What the library doesn't
 * have of it is added as soon as it turns up.
 */
export function useModUpdates(start: LibraryView, onLibrary: (view: LibraryView) => void = () => {}, onSent: (keys: string[], library: LibraryMod[], refresh: () => Promise<unknown>) => void = () => {}, save = NO_SAVE) {
  const [view, setView] = useState(start);
  const [entries, setEntries] = useState<ModEntry[]>([]);
  /** The same, for what runs while the page is drawn again and again. */
  const latest = useRef<ModEntry[]>([]);
  const update = (next: (list: ModEntry[]) => ModEntry[]) => {
    latest.current = next(latest.current);
    setEntries(latest.current);
  };
  /** All mods in Steam's folder, once that was here: others aren't installed. */
  const [installed, setInstalled] = useState<readonly Pick<ModEntry, "name" | "info">[] | null>(null);
  const [work, setWork] = useState<Work | null>(null);
  const [error, setError] = useState<string | null>(null);
  const isOwner = view.owner !== undefined;
  /** A worker of its own: the map maker's keeps the map on screen. */
  const reader = useRef<MapReader | null>(null);
  useEffect(() => () => reader.current?.stop(), []);
  /** Closing the page now would lose it: the browser asks first. */
  const isUnsent = entries.some(({ state }) => state === "ready" || state === "sending");
  useEffect(() => {
    if (!isUnsent) return undefined;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [isUnsent]);
  /** As they are when it happens: sending takes a while. */
  const listeners = useRef({ onLibrary, onSent, save });
  useEffect(() => {
    listeners.current = { onLibrary, onSent, save };
  });

  const open = () => (reader.current ??= new MapReader((text, done, total) => setWork({ text, done, total })));
  const change = (id: string, patch: Partial<ModEntry>) => update((list) => list.map((entry) => (entry.id === id ? { ...entry, ...patch } : entry)));

  const refresh = async (): Promise<LibraryMod[]> => {
    const next = await fetchLibrary();
    setView(next);
    listeners.current.onLibrary(next);
    return next.mods;
  };

  const run = async (text: string, task: () => Promise<void>) => {
    setWork({ text });
    setError(null);
    try {
      await task();
    } catch (reason) {
      setError(wordsOf(reason));
    } finally {
      setWork(null);
    }
  };

  /** Open these, one after the other: big mods need a lot of memory. */
  const look = async (list: readonly ModEntry[], library: readonly LibraryMod[], anyVersion = false) => {
    for (const entry of list) {
      const { id, name, found, info } = entry;
      if (found.descriptor === null && !isOwner) {
        change(id, { state: "failed", error: "This is the game itself, and only GameMaster's owner updates that. Drop your mods folder instead: it is named 394360." });
        continue;
      }
      change(id, { state: "checking", error: undefined, onlyHere: anyVersion });
      setWork({ text: `${name}: opening` });
      const say = (step: string, done?: number, total?: number) => setWork({ text: `${name}: ${lower(step)}`, done, total });
      try {
        const checked = await checkMod(open(), found, info, library, say, anyVersion);
        const { state } = checked;
        // The library has these files, but not what this says about them: that
        // Steam still has them, or that this server wants them again.
        if (state === "same" && needsLook(checked.mod!)) await sendMod(open(), checked, library, { onlyHere: anyVersion }, say);
        const looked: Partial<ModEntry> = { checked, parent: checked.parent, state: state === "old" || state === "same" ? state : "ready" };
        // Twice, for a sub-mod of a sub-mod that was looked at first.
        update((all) => suggested(suggested(all.map((entry) => (entry.id === id ? { ...entry, ...looked } : entry)), library), library));
      } catch (reason) {
        change(id, { state: "failed", error: wordsOf(reason) });
      }
    }
  };

  const sendAll = async (list: readonly ModEntry[], start: LibraryMod[]) => {
    const sent: string[] = [];
    let library = start;
    for (const entry of inSendingOrder(list)) {
      change(entry.id, { state: "sending" });
      const say = (step: string, done?: number, total?: number) => setWork({ text: `${entry.name}: ${lower(step)}`, done, total });
      try {
        const answer = await sendMod(open(), entry.checked!, library, { ...(!entry.checked!.mod && { parent: entry.parent }), onlyHere: entry.onlyHere }, say);
        change(entry.id, { state: "sent", answer });
        sent.push(entry.key);
        library = await refresh();
      } catch (reason) {
        change(entry.id, { state: "failed", error: wordsOf(reason) });
      }
    }
    if (sent.length > 0) listeners.current.onSent(sent, library, refresh);
  };

  /** What the save's map needs goes in without another question, when it is
   * what Steam shows everyone. The rest waits for the host. */
  const addMissing = async (needs: SaveNeeds, library: LibraryMod[]) => {
    const { missing } = matchSaveMods(needs.names, library, needs.steamId);
    /** Copies often keep the name of the mod they were made from: Steam knows
     * which one most people have. Otherwise the host picks. */
    const chosen = () => {
      const picked = missing.flatMap((name) => {
        const all = latest.current.filter((entry) => isCalled(name, entry, needs));
        return all.find(({ info }) => info.workshopId !== null && info.workshopId === needs.steamId(name)) ?? (all.length === 1 ? all : []);
      });
      return [...new Set(picked)];
    };
    await look(chosen().filter(({ state }) => state === "unknown" || state === "queued"), library);
    let ready = chosen().filter(({ state, checked, onlyHere }) => state === "ready" && !onlyHere && checked?.steam && !checked.steam.unlisted);
    // Without the mod it goes on top of, the library would have it as a main mod.
    for (let before = -1; before !== ready.length; ) {
      before = ready.length;
      const absent = missing.filter((name) => !ready.some((entry) => isCalled(name, entry, needs)));
      ready = ready.filter((entry) => !needsFirst(entry, absent));
    }
    if (ready.length > 0) await sendAll(ready, library);
  };

  /** `everything`: also open mods that are up to date by Steam's word.
   * `forSave`: open nothing but what the save needs. */
  const sort = async (found: readonly FoundFolder[], { everything = false, forSave = false } = {}) => {
    const library = await refresh();
    const needs = listeners.current.save;
    const { missing } = matchSaveMods(needs.names, library, needs.steamId);
    const isWanted = (entry: ModEntry) => missing.some((name) => isCalled(name, entry, needs));
    const next = found.map((folder): ModEntry => {
      const entry = entryOf(folder);
      const mod = library.find(({ key }) => key === entry.key);
      // The library can have it under an older name.
      if (isWanted(entry)) return entry;
      // One folder by itself was dropped for a reason.
      if (everything || found.length === 1) return mod || found.length === 1 ? entry : { ...entry, state: "unknown" };
      if (!mod) return { ...entry, state: "unknown" };
      return needsLook(mod) ? entry : { ...entry, state: "same" };
    });
    if (found.some(({ amongAll }) => amongAll)) setInstalled(next.map(({ name, info }) => ({ name, info })));
    // Those from before stay: the save may need several, one after the other.
    // Only a folder picked by itself settles which of two with one name it is.
    const isReplaced = (entry: ModEntry) =>
      next.some(({ id }) => id === entry.id) || (next.length === 1 && missing.some((name) => isCalled(name, entry, needs) && isCalled(name, next[0], needs)));
    update((list) => (forSave ? [...list.filter((entry) => !isReplaced(entry)), ...next.filter((entry) => entry.state === "unknown" || isWanted(entry))] : next));
    await addMissing(needs, library);
    // Another one with the same name.
    for (const entry of latest.current) if (entry.state === "queued" && isWanted(entry)) change(entry.id, { state: "unknown" });
    const rest = latest.current.filter(({ state }) => state === "queued");
    if (rest.length === 0) return;
    await look(rest, library);
    await refresh();
  };

  const take = async (found: readonly FoundFolder[], kind: UploadKind = "mods", forSave = false) => {
    if (found.length === 0) throw new Error(WRONG_FOLDER[kind]);
    await sort(found, { forSave });
  };

  /** Call it while the drop event is still being handled. */
  const drop = (items: DataTransferItemList, kind?: UploadKind) => {
    const dropped = droppedEntries(items);
    void run("Looking at the folder", async () => take((await readDropped(dropped)).folders, kind));
  };
  const pick = (files: FileList, kind?: UploadKind) => void run("Sorting the files", async () => take(await sortPickedFiles(files), kind));

  const checkEverything = () => void run("Opening every mod", () => sort(entries.map(({ found }) => found), { everything: true }));
  /** One the library doesn't have yet, or, with `anyVersion`, one that isn't
   * what Steam has. */
  const checkOne = (entry: ModEntry, anyVersion = false) => void run(`${entry.name}: opening`, () => look([entry], view.mods, anyVersion));

  const send = () =>
    void run("Sending", () => sendAll(entries.filter(({ state }) => state === "ready"), view.mods));

  /** A save was opened: mods it needs may be in a folder that was here before. */
  const addFor = (needs: SaveNeeds) => {
    const { missing } = matchSaveMods(needs.names, view.mods, needs.steamId);
    const isHere = latest.current.some((entry) => (entry.state === "unknown" || entry.state === "ready") && missing.some((name) => isCalled(name, entry, needs)));
    if (isHere) void run("Adding what the save needs", () => addMissing(needs, view.mods));
  };

  return {
    view, entries, work, error, busy: work !== null, setWork, installed, addFor,
    take: (found: readonly FoundFolder[], forSave = false) => void run("Looking at the folder", () => take(found, "mods", forSave)),
    drop, pick, checkEverything, checkOne, send, refresh,
    /** What a new mod can go on top of. */
    offered: withNew(view.mods, entries),
    choose: (id: string, parent: string | null) => update((list) => suggested(list.map((entry) => (entry.id === id ? { ...entry, parent, isChosen: true } : entry)), view.mods)),
    skip: (id: string) => update((list) => list.filter((entry) => entry.id !== id)),
    clear: () => {
      update(() => []);
      setInstalled(null);
    },
  };
}

export type ModUpdates = ReturnType<typeof useModUpdates>;
