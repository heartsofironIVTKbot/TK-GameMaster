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
import { useModUpdates, type Work } from "@/components/mods/useModUpdates";
import { droppedEntries, readDropped } from "@/lib/mapReader/browserFolder";
import type { CustomMap } from "@/lib/mapReader/customMap";
import { toSiteMap } from "@/lib/mapReader/siteShape";
import { MapReader } from "@/lib/mapReader/workerClient";
import type { LibraryView } from "@/lib/modLibrary/libraryClient";
import { dateOf, matchSaveMods, modsBelow, type LibraryMod, type ListedVersion } from "@/lib/modLibrary/libraryTypes";
import { compareMaps, describeChanges } from "@/lib/modLibrary/mapChanges";
import type { NationFeatureCollection } from "@/lib/types";
import { day, suggestName, treesNote } from "./words";

export type { Work };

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
  /** A sub-mod is nothing without what it goes on top of. */
  const withBelow = (keys: Iterable<string>, mods: readonly LibraryMod[]) => [...keys].flatMap((key) => [key, ...modsBelow(key, mods).map((mod) => mod.key)]);
  const updates = useModUpdates(
    start,
    // The mods of the save may be there now.
    ({ mods }) => save && setTicked(new Set(matchSaveMods(save.mods, mods).found.map((mod) => mod.key))),
    (keys, mods) => {
      if (save) return;
      const all = new Set(withBelow(keys, mods).filter((key) => key !== "game"));
      // One mod with what is below it was meant for this map. Several main
      // mods were only being updated.
      const isOne = keys.some((key) => withBelow([key], mods).filter((other) => other !== "game").length === all.size);
      if (isOne) setTicked((before) => (before.size === 0 ? all : before));
    },
  );
  const library = updates.view.mods;
  const [work, setWork] = useState<Work | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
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
  const chosenMods = mods.filter((mod) => ticked.has(mod.key));
  /** Mods of this map whose focus trees the library doesn't have, or only in
   * an older form that can't say what a path leads to. */
  const treesOf = (missing: (focuses: ListedVersion["focuses"]) => boolean) =>
    [game, ...chosenMods].flatMap((mod) => (mod && missing(mod.versions[0].focuses) ? mod.name : []));
  const lacking = { trees: treesOf((focuses) => !focuses), paths: treesOf((focuses) => !focuses?.whole) };
  /** What the map is made of: the game first. */
  const stack = game ? [game, ...chosenMods] : [];
  const inputs = inputsOf(save, stack);

  const takeSave = async (current: MapReader, file: File): Promise<Message> => {
    setWork({ text: "Reading the save" });
    const { mods: names, date } = await current.readSave(file);
    setSave({ key: `${file.name}:${file.size}:${file.lastModified}`, name: file.name, mods: names, date });
    setTicked(new Set(matchSaveMods(names, library).found.map((mod) => mod.key)));
    onTaken("save");
    return { tone: "good", text: `${file.name} is ready.` };
  };

  /** Call it while the drop event is still being handled. */
  const drop = (items: DataTransferItemList) => {
    const entries = droppedEntries(items);
    void run("Looking at what you dropped", async (current) => {
      const { folders, saves } = await readDropped(entries);
      const answer = saves.length > 0 ? await takeSave(current, saves[0]) : null;
      if (folders.length > 0) {
        updates.take(folders);
        onTaken("mods");
      }
      return answer ?? (folders.length > 0 ? null : { tone: "bad", text: 'Nothing usable there. It has to be your mods folder "394360", a mod folder such as 820260968, or a .hoi4 save.' });
    });
  };

  const pickSave = (files: FileList) => void run("Reading the save", (current) => takeSave(current, files[0]));
  const withoutSave = () =>
    void run("One moment", async (current) => {
      await current.readSave(null);
      setSave(null);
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
  const replacing = () => (save || made?.replaces?.recipe?.mods.join() !== chosenMods.map((mod) => mod.key).join() ? null : made.replaces);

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
    match: save ? matchSaveMods(save.mods, library) : null,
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
