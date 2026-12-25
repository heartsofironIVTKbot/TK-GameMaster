"use client";

import { useEffect, useRef, useState } from "react";
import { computePixelWorld, withWorldCopies, type PixelWorld } from "@/components/MapViewer";
import { PictureShelf } from "@/components/customMaps/pictures";
import { placeholderFlag, placeholderPortrait } from "@/data/scenarioData";
import { suggestNations } from "@/lib/customMaps/finishMap";
import { MAX_NAME, type SavedNation, type SavedScenario } from "@/lib/customMaps/savedMap";
import { fetchSavedMaps, type SavedMaps } from "@/lib/customMaps/savedMapClient";
import { saveMap, type SavedResult } from "@/lib/customMaps/saveMap";
import { droppedEntries, isGame, isMod, readDropped, sortPickedFiles, type PickedFolder } from "@/lib/mapReader/browserFolder";
import type { CustomMap } from "@/lib/mapReader/customMap";
import { toSiteMap } from "@/lib/mapReader/siteShape";
import { MapReader } from "@/lib/mapReader/workerClient";
import { addToLibrary, fetchLibrary } from "@/lib/modLibrary/libraryClient";
import { matchSaveMods, type LibraryMod, type ListedVersion } from "@/lib/modLibrary/libraryTypes";
import { compareMaps, describeChanges } from "@/lib/modLibrary/mapChanges";
import type { NationFeatureCollection } from "@/lib/types";
import { day, suggestName, treesNote } from "./words";

/** What is being waited for right now. Without numbers nobody knows how long. */
export interface Work {
  text: string;
  done?: number;
  total?: number;
}

/** How the last thing went. */
export interface Message {
  tone: "good" | "bad";
  text: string;
}

/** The save game the next map is made from. */
export interface Save {
  key: string;
  name: string;
  mods: string[];
  date: string | null;
}

/** A finished map, ready to draw. */
export interface MadeMap {
  /** Counts the maps made. */
  number: number;
  map: CustomMap;
  /** What the live map's nation panel would get. Pictures are still paths in the mod files. */
  scenario: SavedScenario;
  data: NationFeatureCollection;
  world: PixelWorld;
  pictures: PictureShelf;
  /** The save and mods it was made with. */
  inputs: string;
}

export interface Changes {
  /** Of the mod. */
  key: string;
  title: string;
  lines: string[];
}

type Choice = Pick<SavedNation, "playable" | "major">;

function draw(map: CustomMap, nations: readonly SavedNation[]): Pick<MadeMap, "scenario" | "data" | "world"> {
  const site = toSiteMap(map, (path) => path, { flag: placeholderFlag, portrait: placeholderPortrait });
  // The names players will see: some get their tag added to stay apart.
  const names = new Map(nations.map(({ tag, name }) => [tag, name]));
  const collection = {
    ...site.map,
    features: site.map.features.map((feature) => {
      const name = names.get(feature.properties.tag);
      return name === undefined ? feature : { ...feature, properties: { ...feature.properties, name, slot_key: name } };
    }),
  } as NationFeatureCollection;
  const world = computePixelWorld(collection);
  return { scenario: { ...site.scenario, capitals: site.capitals }, data: withWorldCopies(collection, world), world };
}

/** The same for the same copies of the same mods, focus trees included. */
const stackOf = (versions: readonly ListedVersion[]) => versions.flatMap(({ fingerprint, focuses }) => [fingerprint, focuses?.fingerprint ?? ""]).join();

/**
 * Everything the Custom maps page can do: fill the mod library, read a save,
 * make a map from both, choose who can be played, and save the result.
 * `start`: what the library held when the page opened. `onTaken` hears what
 * kind of files just came in.
 */
export function useMapMaker(start: LibraryMod[], onTaken: (kind: "save" | "mods") => void) {
  const [reader, setReader] = useState<MapReader | null>(null);
  const [library, setLibrary] = useState(start);
  /** Keys of the mods the map is made with. */
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [save, setSave] = useState<Save | null>(null);
  const [work, setWork] = useState<Work | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const [made, setMade] = useState<MadeMap | null>(null);
  const [nations, setNations] = useState<SavedNation[]>([]);
  const [name, setName] = useState("");
  const [changes, setChanges] = useState<Changes | null>(null);
  const [saved, setSaved] = useState<SavedMaps | null>(null);
  /** The last map saved, until something about it changes again. */
  const [justSaved, setJustSaved] = useState<(SavedResult & { name: string }) | null>(null);
  /** Fingerprints the reader has open, so another save opens nothing again. */
  const opened = useRef("");
  /** What the host changed on this save's map. It outlives making the map again. */
  const chosen = useRef<{ save: string | null; nations: Map<string, Choice> }>({ save: null, nations: new Map() });

  useEffect(() => {
    const current = new MapReader((text, done, total) => {
      if (done < total) setWork({ text, done, total });
    });
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a worker can only be started in the browser
    setReader(current);
    return () => current.stop();
  }, []);

  const showSaved = () =>
    fetchSavedMaps()
      .then(setSaved)
      .catch(() => {}); // The rest of the page works without the list.
  useEffect(() => {
    void showSaved();
  }, []);

  const run = async (text: string, task: (reader: MapReader) => Promise<Message | null>) => {
    if (!reader) return;
    setWork({ text });
    setMessage(null);
    try {
      setMessage(await task(reader));
    } catch (error) {
      setMessage({ tone: "bad", text: error instanceof Error ? error.message : String(error) });
    } finally {
      setWork(null);
    }
  };

  const game = library.find((mod) => mod.isGame) ?? null;
  const mods = library.filter((mod) => !mod.isGame);
  const chosenMods = mods.filter((mod) => ticked.has(mod.key));
  /** Mods of this map whose focus trees the library doesn't have, or only in
   * an older form that can't say what a path leads to. */
  const treesOf = (missing: (focuses: ListedVersion["focuses"]) => boolean) =>
    [game, ...chosenMods].flatMap((mod) => (mod && missing(mod.versions[0].focuses) ? mod.name : []));
  const lacking = { trees: treesOf((focuses) => !focuses), paths: treesOf((focuses) => !focuses?.whole) };
  /** Changes when the map on screen no longer matches what is picked. */
  const inputs = `${save?.key ?? ""}|${stackOf([game, ...chosenMods].flatMap((mod) => mod?.versions[0] ?? []))}`;

  const take = async (current: MapReader, folders: readonly PickedFolder[], saves: readonly File[]): Promise<Message> => {
    const said: string[] = [];
    let known = library;
    let given = save;
    const usable = folders.filter((entry) => isGame(entry) || isMod(entry));
    if (usable.length > 0) {
      // Another host may have added the same mod since this page was opened.
      known = await fetchLibrary();
      setLibrary(known);
    }
    for (const folder of usable) {
      const added = await addToLibrary(current, folder, known, (step, done, total) => setWork({ text: `${folder.name}: ${step.toLowerCase()}`, done, total }));
      known = await fetchLibrary();
      setLibrary(known);
      const mod = known.find((entry) => entry.versions.some((other) => other.fingerprint === added.version.fingerprint));
      const old = mod?.versions[0].fingerprint !== added.version.fingerprint;
      const news = !added.known ? "was added" : added.trees === "added" ? "was already in the library, now with its focus trees too" : "was already in the library";
      said.push(`${added.version.name} ${news}${old && !added.known ? ", but the library has a newer one" : ""}`);
      if (typeof added.trees === "object") said.push(`Its focus trees could not be saved: ${added.trees.failed.replace(/\.$/, "")}`);
      if (mod?.outdated) said.push("Steam has a newer version of it: start the game launcher once, then add the folder again");
      if (mod && !mod.isGame && !save) setTicked((keys) => new Set([...keys, mod.key]));
      onTaken("mods");
    }
    if (saves.length > 0) {
      const [file] = saves;
      setWork({ text: "Reading the save" });
      const { mods: names, date } = await current.readSave(file);
      given = { key: `${file.name}:${file.size}:${file.lastModified}`, name: file.name, mods: names, date };
      setSave(given);
      said.push(`${given.name} is ready`);
      onTaken("save");
    }
    if (given && (saves.length > 0 || folders.length > 0)) {
      const { found } = matchSaveMods(given.mods, known);
      setTicked(new Set(found.map((mod) => mod.key)));
    }
    return said.length > 0
      ? { tone: "good", text: `${said.join(". ")}.` }
      : { tone: "bad", text: 'Nothing usable there. It has to be the "Hearts of Iron IV" game folder, a mod folder such as 820260968, or a .hoi4 save.' };
  };

  /** Call it while the drop event is still being handled. */
  const drop = (items: DataTransferItemList) => {
    const entries = droppedEntries(items);
    let shown = 0;
    void run("Looking through the folder", async (current) => {
      const { folders, saves } = await readDropped(entries, (files) => {
        const now = performance.now();
        if (now - shown < 100) return;
        shown = now;
        setWork({ text: `Looking through the folder: ${files.toLocaleString("en")} files` });
      });
      return take(current, folders, saves);
    });
  };

  const pickFolder = (files: FileList) => void run("Sorting the files", (current) => take(current, sortPickedFiles(files), []));
  const pickSave = (files: FileList) => void run("Reading the save", (current) => take(current, [], [...files]));
  const withoutSave = () =>
    void run("One moment", async (current) => {
      await current.readSave(null);
      setSave(null);
      return null;
    });

  const tick = (key: string, on: boolean) => {
    const next = new Set(ticked);
    if (on) next.add(key);
    else next.delete(key);
    setTicked(next);
  };

  /** `versionOf` says which version of each mod to use. */
  const open = async (current: MapReader, versionOf: (mod: LibraryMod) => ListedVersion) => {
    if (!game) throw new Error("The library needs the game folder first.");
    const versions = [game, ...chosenMods].map(versionOf);
    const stack = stackOf(versions);
    if (opened.current === stack) return;
    opened.current = "";
    await current.open(versions[0], versions.slice(1));
    opened.current = stack;
  };

  const show = (current: MapReader, map: CustomMap) => {
    const same = made !== null && chosen.current.save === (save?.key ?? null);
    if (!same) chosen.current = { save: save?.key ?? null, nations: new Map() };
    const suggested = suggestNations(map).map((nation) => ({ ...nation, ...chosen.current.nations.get(nation.tag) }));
    made?.pictures.clear();
    setMade({ number: (made?.number ?? 0) + 1, map, ...draw(map, suggested), pictures: new PictureShelf(current), inputs });
    setNations(suggested);
    if (!same || !name.trim()) setName(suggestName(save?.name ?? null, map.mods, map.date).slice(0, MAX_NAME));
    setJustSaved(null);
  };

  /** Resolves to whether there is a new map on the screen. */
  const make = async (): Promise<boolean> => {
    let done = false;
    await run("Opening the mods", async (current) => {
      await open(current, (mod) => mod.versions[0]);
      setWork({ text: "Drawing the map", done: 3, total: 4 });
      show(current, await current.build());
      setChanges(null);
      done = true;
      return null;
    });
    return done;
  };

  /** What an update of a mod did to the map. Leaves the newer one on screen. */
  const compare = (mod: LibraryMod) =>
    void run("Opening the older version", async (current) => {
      await open(current, (entry) => entry.versions[entry.key === mod.key ? 1 : 0]);
      setWork({ text: "Drawing the older version" });
      const before = await current.build();
      setWork({ text: "Opening the newer version" });
      await open(current, (entry) => entry.versions[0]);
      setWork({ text: "Drawing the newer version" });
      const after = await current.build();
      show(current, after);
      const lines = describeChanges(compareMaps(before, after));
      setChanges({
        key: mod.key,
        title: `What changed between ${day(mod.versions[1].filesDate)} and ${day(mod.versions[0].filesDate)}`,
        lines: lines.length > 0 ? lines : ["Nothing the map shows has changed."],
      });
      return { tone: "good", text: "Compared. The map shows the newer version." };
    });

  /** Playable or major, for these nations. Only playable nations can be major. */
  const choose = (tags: ReadonlySet<string>, patch: Partial<Choice>) => {
    if (work) return; // What is being saved stays as it is.
    const next = nations.map((nation) => {
      if (!tags.has(nation.tag)) return nation;
      const major = patch.playable !== false && (patch.major ?? nation.major);
      const choice: Choice = { playable: major || (patch.playable ?? nation.playable), major };
      chosen.current.nations.set(nation.tag, choice);
      return { ...nation, ...choice };
    });
    setNations(next);
    setJustSaved(null);
  };

  const rename = (next: string) => {
    if (work) return;
    setName(next);
    setJustSaved(null);
  };

  const store = () => {
    if (!made) return;
    void run("Making the focus trees", async (current) => {
      const title = name.trim();
      const result = await saveMap(current, made.map, title, nations, treesNote(made.map.date, made.map.mods), (text, done, total) => setWork({ text, done, total }));
      await showSaved();
      setJustSaved({ ...result, name: title });
      return null;
    });
  };

  return {
    ready: reader !== null,
    busy: work !== null || reader === null,
    work,
    setWork,
    message,
    setMessage,
    library,
    game,
    mods,
    lacking,
    ticked,
    tick,
    save,
    /** What the save was played with, against the library. */
    match: save ? matchSaveMods(save.mods, library) : null,
    made,
    /** The map on screen was made from something else than what is picked now. */
    stale: made !== null && made.inputs !== inputs,
    nations,
    choose,
    name,
    rename,
    changes,
    saved,
    showSaved,
    justSaved,
    drop,
    pickFolder,
    pickSave,
    withoutSave,
    make,
    compare,
    store,
  };
}

export type MapMaker = ReturnType<typeof useMapMaker>;
