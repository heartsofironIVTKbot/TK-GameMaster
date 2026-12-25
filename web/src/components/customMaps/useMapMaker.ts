"use client";

import { useEffect, useRef, useState } from "react";
import { computePixelWorld, withWorldCopies, type PixelWorld } from "@/components/MapViewer";
import { PictureShelf, SAVED_PICTURES, type Pictures } from "@/components/customMaps/pictures";
import { customScenario, placeholderFlag, placeholderPortrait } from "@/data/scenarioData";
import { loadScenarioNations } from "@/data/scenarioNations";
import { choiceOf, suggestNations, withChoices, type Choice } from "@/lib/customMaps/finishMap";
import { lookAlikes, onMap } from "@/lib/nationColors";
import { openSaved, type ShownMap } from "@/lib/customMaps/openSaved";
import { copiesOf, MAX_NAME, newerMods, type ListedMap, type Recipe, type SavedNation, type SavedScenario } from "@/lib/customMaps/savedMap";
import { changeMap, fetchDrawing, fetchSavedMaps, removeMap, type SavedMaps } from "@/lib/customMaps/savedMapClient";
import type { OlderMap } from "@/lib/customMaps/savedMapRequests";
import { saveMap, type SavedResult } from "@/lib/customMaps/saveMap";
import { isCalled, useModUpdates, type ModEntry, type SaveNeeds, type Work } from "@/components/mods/useModUpdates";
import { droppedEntries, readDropped, sortPickedFiles, type FoundFolder } from "@/lib/mapReader/browserFolder";
import type { CustomMap } from "@/lib/mapReader/customMap";
import { readDescriptor } from "@/lib/mapReader/gameFiles";
import { toSiteMap } from "@/lib/mapReader/siteShape";
import { MapReader } from "@/lib/mapReader/workerClient";
import { findModOnSteam, type LibraryView } from "@/lib/modLibrary/libraryClient";
import { dateOf, inLoadOrder, matchSaveMods, modsBelow, type LibraryMod, type ListedVersion, type SteamFind } from "@/lib/modLibrary/libraryTypes";
import { compareMaps, describeChanges } from "@/lib/modLibrary/mapChanges";
import type { NationFeatureCollection } from "@/lib/types";
import { andList, day, suggestName, treesNote } from "./words";

export type { Work };

/** How the last thing went. */
export interface Message {
  tone: "good" | "bad";
  text: string;
}

/** What Steam says to a mod's name. */
export type Lookup = SteamFind | "asking" | "none" | "failed";

/** A mod of the save that the library doesn't have. */
export interface MissingMod {
  name: string;
  /** Undefined: Steam wasn't asked. */
  steam: Lookup | undefined;
  /** Its folder, once it was here. */
  entry: ModEntry | null;
  /** More than one of the host's mods has this name. */
  several: boolean;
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
  map: ShownMap;
  /** As it came out of the mod files. Null: a saved map, opened to change it. */
  read: CustomMap | null;
  /** What the live map's nation panel would get. Pictures are still paths in the mod files. */
  scenario: SavedScenario;
  data: NationFeatureCollection;
  world: PixelWorld;
  pictures: Pictures;
  /** The save and mods it was made with. */
  inputs: string;
  recipe: Recipe | null;
  /** The saved map this is a newer version of, or a change to. */
  replaces: ListedMap | null;
}

export interface Changes {
  /** Of the mod. */
  key: string;
  title: string;
  lines: string[];
}

function draw(map: CustomMap, nations: readonly SavedNation[]): Pick<MadeMap, "scenario" | "data" | "world"> {
  const site = toSiteMap(map, (path) => path, { flag: placeholderFlag, portrait: placeholderPortrait });
  // The names players will see: some get their tag added to stay apart.
  const names = new Map(nations.map(({ tag, name }) => [tag, name]));
  const collection: NationFeatureCollection = {
    ...(site.map as NationFeatureCollection),
    features: site.map.features.map((feature) => {
      const name = names.get(feature.properties.tag);
      return name === undefined ? feature : { ...feature, properties: { ...feature.properties, name, slot_key: name } };
    }) as NationFeatureCollection["features"],
  };
  return { scenario: { ...site.scenario, capitals: site.capitals }, ...inWorld(collection) };
}

function inWorld(collection: NationFeatureCollection): Pick<MadeMap, "data" | "world"> {
  const world = computePixelWorld(collection);
  return { data: withWorldCopies(collection, world), world };
}

const infoOf = ({ name, descriptor }: FoundFolder) => readDescriptor(name, descriptor === null ? null : new TextEncoder().encode(descriptor));
const needsOf = (names: readonly string[], finds: ReadonlyMap<string, Lookup>): SaveNeeds => ({
  names,
  steamId: (name) => {
    const find = finds.get(name);
    return typeof find === "object" ? find.id : undefined;
  },
});
const matchOf = ({ names, steamId }: SaveNeeds, library: readonly LibraryMod[]) => matchSaveMods(names, library, steamId);
/** A save can list dozens of small mods. */
const LOOKED_UP = 20;
const LOOKUPS_AT_ONCE = 3;

/** The same for the same copies of the same mods, focus trees included. */
const stackOf = (versions: readonly ListedVersion[]) => versions.flatMap(({ fingerprint, focuses }) => [fingerprint, focuses?.fingerprint ?? ""]).join();
const newest = (mod: LibraryMod) => mod.versions[0];
/** Changes when a map no longer matches what is picked. */
const inputsOf = (save: Save | null, stack: readonly LibraryMod[]) => `${save?.key ?? ""}|${stackOf(stack.map(newest))}`;

/**
 * Everything the Custom maps page can do: fill the mod library, read a save,
 * make a map from both, choose who can be played, and save the result.
 * `start`: what the library held when the page opened. `onTaken` hears what
 * kind of files just came in.
 */
export function useMapMaker(start: LibraryView, onTaken: (kind: "save" | "mods") => void) {
  const [reader, setReader] = useState<MapReader | null>(null);
  /** Keys of the mods the map is made with. */
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [save, setSave] = useState<Save | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  /** What Steam says about the mods that are missing, by their names. */
  const [finds, setFinds] = useState<ReadonlyMap<string, Lookup>>(new Map());
  const needs = needsOf(save?.mods ?? [], finds);
  /** A sub-mod is nothing without what it goes on top of. */
  const withBelow = (keys: Iterable<string>, mods: readonly LibraryMod[]) => [...keys].flatMap((key) => [key, ...modsBelow(key, mods).map((mod) => mod.key)]);
  const updates = useModUpdates(
    start,
    // The mods of the save may be there now.
    ({ mods }) => save && setTicked(new Set(matchOf(needs, mods).found.map((mod) => mod.key))),
    (keys, mods) => {
      if (save) {
        const added = matchOf(needs, mods).found.filter((mod) => keys.includes(mod.key));
        if (added.length > 0) setMessage({ tone: "good", text: `${andList(added.map((mod) => mod.name))} ${added.length === 1 ? "is" : "are"} added and switched on.` });
        return;
      }
      const all = new Set(withBelow(keys, mods).filter((key) => key !== "game"));
      // One mod with what is below it was meant for this map. Several main
      // mods were only being updated.
      const isOne = keys.some((key) => withBelow([key], mods).filter((other) => other !== "game").length === all.size);
      if (isOne) setTicked((before) => (before.size === 0 ? all : before));
    },
    needs,
  );
  const library = updates.view.mods;
  const [work, setWork] = useState<Work | null>(null);
  const [made, setMade] = useState<MadeMap | null>(null);
  const [nations, setNations] = useState<SavedNation[]>([]);
  /** The water's color. Null: the usual one. */
  const [water, setWater] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [changes, setChanges] = useState<Changes | null>(null);
  const [saved, setSaved] = useState<SavedMaps | null>(null);
  /** The last map saved, until something about it changes again. */
  const [justSaved, setJustSaved] = useState<(SavedResult & { name: string; older: OlderMap }) | null>(null);
  /** Fingerprints the reader has open, so another save opens nothing again. */
  const opened = useRef("");
  /** What the host changed on this save's map. It outlives making the map again. */
  const chosen = useRef<{ save: string | null; nations: Map<string, Choice>; water: string | null }>({ save: null, nations: new Map(), water: null });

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
  const chosenMods = inLoadOrder(mods.filter((mod) => ticked.has(mod.key)), library);
  const match = save ? matchOf(needs, library) : null;
  /** Mods of this map whose focus trees the library doesn't have, or only in
   * an older form that can't say what a path leads to. */
  const treesOf = (missing: (focuses: ListedVersion["focuses"]) => boolean) =>
    [game, ...chosenMods].flatMap((mod) => (mod && missing(mod.versions[0].focuses) ? mod.name : []));
  const lacking = { trees: treesOf((focuses) => !focuses), paths: treesOf((focuses) => !focuses?.whole) };
  /** What the map is made of: the game first. */
  const stack = game ? [game, ...chosenMods] : [];
  const inputs = inputsOf(save, stack);

  /** The save on the page, for answers that come later. */
  const saveNow = useRef("");
  const lookUp = async (from: string, names: readonly string[]) => {
    const next = names.filter((name) => ["failed", undefined].includes(finds.get(name) as string | undefined)).slice(0, LOOKED_UP);
    const note = (name: string, find: Lookup) => setFinds((before) => new Map(before).set(name, find));
    next.forEach((name) => note(name, "asking"));
    const lane = async () => {
      for (let name = next.shift(); name !== undefined; name = next.shift()) {
        const find: Lookup = await findModOnSteam(name).then((mod) => mod ?? "none", () => "failed");
        note(name, find);
        // The library has it under another name.
        if (typeof find === "object" && saveNow.current === from && library.some(({ key }) => key === find.id)) setTicked((before) => new Set([...before, find.id]));
      }
    };
    await Promise.all(Array.from({ length: LOOKUPS_AT_ONCE }, lane));
  };
  const missing = (match?.missing ?? []).map((name): MissingMod => {
    const all = updates.entries.filter((entry) => isCalled(name, entry, needs));
    const known = all.find(({ info }) => info.workshopId !== null && info.workshopId === needs.steamId(name));
    return { name, steam: finds.get(name), entry: known ?? all[0] ?? null, several: !known && all.length > 1 };
  });

  const takeSave = async (current: MapReader, file: File): Promise<{ message: Message; needs: SaveNeeds }> => {
    setWork({ text: "Reading the save" });
    const { mods: names, date } = await current.readSave(file);
    const key = `${file.name}:${file.size}:${file.lastModified}`;
    setSave({ key, name: file.name, mods: names, date });
    saveNow.current = key;
    const itsNeeds = needsOf(names, finds);
    const { found, missing: lacks } = matchOf(itsNeeds, library);
    setTicked(new Set(found.map((mod) => mod.key)));
    onTaken("save");
    void lookUp(key, lacks);
    return { message: { tone: "good", text: `${file.name} is ready.` }, needs: itsNeeds };
  };

  /** `forSave`: they came where the save's missing mods are listed. */
  const takeFolders = (folders: readonly FoundFolder[], of: SaveNeeds, forSave: boolean) => {
    const lacks = matchOf(of, library).missing;
    const isNeeded = (folder: FoundFolder) => {
      const info = infoOf(folder);
      return lacks.some((name) => isCalled(name, { name: info.name, info }, of));
    };
    const isMeant = forSave && lacks.length > 0 && (folders.length > 1 || folders.some(isNeeded));
    updates.take(folders, isMeant);
    if (!isMeant) onTaken("mods");
  };

  /** Call it while the drop event is still being handled. */
  const drop = (items: DataTransferItemList, forSave: boolean) => {
    const entries = droppedEntries(items);
    void run("Looking at what you dropped", async (current) => {
      const { folders, saves } = await readDropped(entries);
      const answer = saves.length > 0 ? await takeSave(current, saves[0]) : null;
      if (folders.length > 0) takeFolders(folders, answer?.needs ?? needs, forSave || answer !== null);
      else if (answer) updates.addFor(answer.needs);
      return answer?.message ?? (folders.length > 0 ? null : { tone: "bad", text: 'Nothing usable there. It has to be your mods folder "394360", a mod folder such as 820260968, or a .hoi4 save.' });
    });
  };

  const pickSave = (files: FileList) =>
    void run("Reading the save", async (current) => {
      const { message: said, needs: itsNeeds } = await takeSave(current, files[0]);
      updates.addFor(itsNeeds);
      return said;
    });
  /** The folder of a mod the save needs, or the one with all of them. */
  const pickMissing = (files: FileList) =>
    void run("Sorting the files", async () => {
      const folders = await sortPickedFiles(files);
      if (folders.length === 0) return { tone: "bad", text: "That isn't a mod's folder. Copy the address again and paste it into the window." };
      takeFolders(folders, needs, true);
      return null;
    });
  const withoutSave = () =>
    void run("One moment", async (current) => {
      await current.readSave(null);
      setSave(null);
      saveNow.current = "";
      return null;
    });

  const tick = (key: string, on: boolean) => {
    const next = new Set(ticked);
    if (on) for (const needed of withBelow([key], library)) next.add(needed);
    else next.delete(key);
    setTicked(next);
  };

  /** `versionOf` says which version of each mod to use. */
  const open = async (current: MapReader, mods: readonly LibraryMod[], versionOf: (mod: LibraryMod) => ListedVersion) => {
    if (mods.length === 0) throw new Error("The library needs the game folder first.");
    const versions = mods.map(versionOf);
    const wanted = stackOf(versions);
    if (opened.current === wanted) return;
    opened.current = "";
    await current.open(versions[0], versions.slice(1));
    opened.current = wanted;
  };

  const show = (current: MapReader, map: CustomMap, mods: readonly LibraryMod[], from: Save | null, replaces: ListedMap | null) => {
    const same = replaces !== null || (made !== null && chosen.current.save === (from?.key ?? null));
    if (!same) chosen.current = { save: from?.key ?? null, nations: new Map(), water: null };
    const suggested = withChoices(suggestNations(map), chosen.current.nations);
    made?.pictures.clear();
    setMade({ number: (made?.number ?? 0) + 1, map, read: map, ...draw(map, suggested), pictures: new PictureShelf(current), inputs: inputsOf(from, mods),
      recipe: from ? null : { mods: mods.slice(1).map((mod) => mod.key), copies: copiesOf(mods.map(newest)) }, replaces });
    setNations(suggested);
    setWater(chosen.current.water);
    const before = made?.read ? made.replaces : null;
    if (replaces && replaces !== before) setName(replaces.name);
    // Another map by now: the older one's name isn't its own.
    else if (!same || !name.trim() || (!replaces && name === before?.name)) setName(suggestName(from?.name ?? null, map.mods, map.date).slice(0, MAX_NAME));
    setJustSaved(null);
  };

  /** The same map, made once more after a change, still takes the older one's
   * place; with other mods or a save it is another map. */
  const replacing = () => (save || made?.replaces?.recipe?.mods.toSorted().join() !== chosenMods.map((mod) => mod.key).sort().join() ? null : made.replaces);

  /** Resolves to whether there is a new map on the screen. */
  const make = async (): Promise<boolean> => {
    let done = false;
    await run("Opening the mods", async (current) => {
      await open(current, stack, newest);
      setWork({ text: "Drawing the map", done: 3, total: 4 });
      show(current, await current.build(), stack, save, replacing());
      setChanges(null);
      done = true;
      return null;
    });
    return done;
  };

  /** A saved map once more, from the newest copies of its mods, with the same
   * nations playable. Resolves to whether it is on the screen. */
  const renew = async (old: ListedMap): Promise<boolean> => {
    const mods = newerMods(old, library);
    if (!mods) return false;
    let done = false;
    await run("Opening the mods", async (current) => {
      await current.readSave(null);
      setSave(null);
      saveNow.current = "";
      setTicked(new Set(mods.slice(1).map((mod) => mod.key)));
      await open(current, mods, newest);
      setWork({ text: "Drawing the map", done: 3, total: 4 });
      const map = await current.build();
      const before = new Set(old.nations.map((nation) => nation.tag));
      const added = suggestNations(map).filter((nation) => !before.has(nation.tag));
      const playable = old.nations.every((nation) => nation.playable);
      chosen.current = { save: null, nations: new Map([...old.nations, ...added.map((nation) => ({ ...nation, playable, major: false }))].map((nation) => [nation.tag, choiceOf(nation)])), water: old.water ?? null };
      show(current, map, mods, null, old);
      setChanges(null);
      done = true;
      const now = new Set(Object.keys(map.nations));
      const gone = old.nations.filter((nation) => !now.has(nation.tag)).map((nation) => nation.name);
      const news = [
        ...(gone.length > 0 ? [`No longer on it: ${gone.join(", ")}.`] : []),
        ...(added.length > 0 ? [`New on it${playable ? "" : ", and not playable until you say so"}: ${added.map((nation) => nation.name).join(", ")}.`] : []),
      ];
      return { tone: "good", text: ["Made again with the newest mods.", ...news, "Look it over, then save it."].join(" ") };
    });
    return done;
  };

  /** A saved map, opened to change it. Needs no mods, nor the save it was made
   * from. Resolves to whether it is on the screen. */
  const edit = async (old: ListedMap): Promise<boolean> => {
    let done = false;
    await run("Opening the map", async () => {
      const [drawing, contents] = await Promise.all([fetchDrawing(old.id), loadScenarioNations(customScenario({ id: old.id, name: old.name, majorTags: [] }))]);
      const scenario: SavedScenario = { ...contents, ideologies: contents.ideologies ?? {}, capitals: (contents.capitals ?? {}) as SavedScenario["capitals"] };
      const map = openSaved(old, drawing, scenario);
      made?.pictures.clear();
      chosen.current = { save: `saved:${old.id}`, nations: new Map(), water: old.water ?? null };
      setMade({ number: (made?.number ?? 0) + 1, map, read: null, scenario, ...inWorld(map.map as NationFeatureCollection), pictures: SAVED_PICTURES, inputs: "", recipe: null, replaces: old });
      setNations(old.nations);
      setWater(old.water ?? null);
      setName(old.name);
      setChanges(null);
      setJustSaved(null);
      done = true;
      return null;
    });
    return done;
  };

  /** Off the screen, with everything that wasn't saved. */
  const close = () => {
    made?.pictures.clear();
    chosen.current = { save: null, nations: new Map(), water: null };
    setMade(null);
    setNations([]);
    setWater(null);
    setName("");
    setJustSaved(null);
    setMessage(null);
  };

  /** What an update of a mod did to the map. Leaves the newer one on screen. */
  const compare = (mod: LibraryMod) =>
    void run("Opening the older version", async (current) => {
      await open(current, stack, (entry) => entry.versions[entry.key === mod.key ? 1 : 0]);
      setWork({ text: "Drawing the older version" });
      const before = await current.build();
      setWork({ text: "Opening the newer version" });
      await open(current, stack, newest);
      setWork({ text: "Drawing the newer version" });
      const after = await current.build();
      show(current, after, stack, save, replacing());
      const lines = describeChanges(compareMaps(before, after));
      setChanges({
        key: mod.key,
        title: `What changed between ${day(dateOf(mod.versions[1]))} and ${day(dateOf(mod.versions[0]))}`,
        lines: lines.length > 0 ? lines : ["Nothing the map shows has changed."],
      });
      return { tone: "good", text: "Compared. The map shows the newer version." };
    });

  /** Playable, major, another name or color, for these nations. Only playable
   * nations can be major. A null name or color is the game's own again. */
  const choose = (tags: ReadonlySet<string>, patch: { playable?: boolean; major?: boolean; name?: string | null; color?: string | null }) => {
    if (work) return; // What is being saved stays as it is.
    const next = nations.map((nation) => {
      if (!tags.has(nation.tag)) return nation;
      const major = patch.playable !== false && (patch.major ?? nation.major);
      const color = patch.color === undefined ? nation.color : (patch.color ?? undefined);
      const gameName = nation.gameName ?? nation.name;
      const called = patch.name === undefined ? nation.name : (patch.name ?? gameName);
      const now: SavedNation = {
        tag: nation.tag, name: called, ...(called !== gameName && { gameName }), playable: major || (patch.playable ?? nation.playable), major, ...(color && { color }),
      };
      chosen.current.nations.set(nation.tag, choiceOf(now));
      return now;
    });
    setNations(next);
    setJustSaved(null);
  };

  const paintWater = (color: string | null) => {
    if (work) return;
    chosen.current.water = color;
    setWater(color);
    setJustSaved(null);
  };

  /** Names of the neighbours that would look almost the same in this color. */
  const alikeIn = (tag: string, color: string | null): string[] => {
    if (!made) return [];
    const own = new Map(made.map.map.features.map(({ properties }) => [properties.tag, onMap(properties.color)]));
    const now = new Map(nations.map((nation) => [nation.tag, nation]));
    const colorOf = (other: string) => (other === tag && color ? color : ((other === tag ? null : now.get(other)?.color) ?? own.get(other)));
    return lookAlikes(tag, made.map.neighbors, colorOf).map((other) => now.get(other)?.name ?? other);
  };

  const rename = (next: string) => {
    if (work) return;
    setName(next);
    setJustSaved(null);
  };

  const storeChanges = ({ map, scenario }: MadeMap, old: ListedMap) =>
    void run("Saving the map", async () => {
      const title = name.trim();
      const { id, older } = await changeMap(old.id, { name: title, nations, water });
      // What is changed from here on is a change to the new one.
      setMade((now) => now && { ...now, replaces: { ...old, id, name: title, date: map.date, nations, water: water ?? undefined, addedAt: Date.now(), removable: true } });
      await showSaved();
      const trees = Object.keys(scenario.trees?.places ?? {}).length;
      setJustSaved({ id, trees: trees > 0 ? trees : "The older one had none either.", name: title, older });
      return null;
    });

  const store = () => {
    if (!made) return;
    const { read } = made;
    if (!read) {
      if (made.replaces) storeChanges(made, made.replaces);
      return;
    }
    void run("Making the focus trees", async (current) => {
      const title = name.trim();
      const result = await saveMap(current, read, title, nations, treesNote(read.date, read.mods), (text, done, total) => setWork({ text, done, total }), { recipe: made.recipe, water });
      // Without focus trees it isn't as good as the older one: both stay.
      const kept = made.replaces !== null && typeof result.trees !== "number";
      if (made.replaces?.removable && !kept) await removeMap(made.replaces.id).catch(() => {}); // Someone may have removed it already.
      setMade({ ...made, replaces: null });
      await showSaved();
      setJustSaved({ ...result, name: title, older: kept ? "stays" : "replaced" });
      return null;
    });
  };

  return {
    ready: reader !== null,
    busy: work !== null || reader === null || updates.busy,
    work: work ?? updates.work,
    /** Adding and updating mods. */
    updates,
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
    match,
    missing,
    /** Whether the host's Steam folder was here and doesn't have it. */
    isAbsent: (name: string) => updates.installed !== null && !updates.installed.some((mod) => isCalled(name, mod, needs)),
    made,
    /** The map on screen was made from something else than what is picked now. */
    stale: made !== null && made.read !== null && made.inputs !== inputs,
    /** The saved map that is being changed. */
    editing: made && !made.read ? made.replaces : null,
    /** Nothing about it is different yet. */
    untouched: made?.replaces ? nations === made.replaces.nations && water === (made.replaces.water ?? null) && name.trim() === made.replaces.name : false,
    nations,
    choose,
    water,
    paintWater,
    alikeIn,
    name,
    rename,
    changes,
    saved,
    showSaved,
    justSaved,
    drop,
    pickSave,
    pickMissing,
    withoutSave,
    make,
    renew,
    edit,
    close,
    compare,
    store,
  };
}

export type MapMaker = ReturnType<typeof useMapMaker>;
