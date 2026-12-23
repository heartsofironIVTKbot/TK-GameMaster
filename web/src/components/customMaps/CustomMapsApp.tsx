"use client";

/**
 * Custom maps: add the game and mods to the library once, then drop a save
 * and see the finished map with the list of things to check.
 */

import { useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import MapPreview from "@/components/customMaps/MapPreview";
import NationPreview from "@/components/customMaps/NationPreview";
import SaveMapForm from "@/components/customMaps/SaveMapForm";
import SavedMapsList from "@/components/customMaps/SavedMapsList";
import SiteHeader from "@/components/site/SiteHeader";
import {
  droppedEntries, isGame, isMod, readDropped, sortPickedFiles, type PickedFolder,
} from "@/lib/mapReader/browserFolder";
import type { CustomMap } from "@/lib/mapReader/customMap";
import { MapReader } from "@/lib/mapReader/workerClient";
import { fetchSavedMaps, type SavedMaps } from "@/lib/customMaps/savedMapClient";
import { saveMap } from "@/lib/customMaps/saveMap";
import { addToLibrary, fetchLibrary } from "@/lib/modLibrary/libraryClient";
import { matchSaveMods, type LibraryMod } from "@/lib/modLibrary/libraryTypes";
import { compareMaps, describeChanges } from "@/lib/modLibrary/mapChanges";

const STEAM = "C:\\Program Files (x86)\\Steam\\steamapps";
const GAME_PATH = `${STEAM}\\common\\Hearts of Iron IV`;
/** The mods most test saves were played with. */
const MOD_PATHS = [
  { name: "Road to 56", path: `${STEAM}\\workshop\\content\\394360\\820260968` },
  { name: "Road to 56 RP", path: `${STEAM}\\workshop\\content\\394360\\2790635823` },
  { name: "TommyKay sub-mod", path: `${STEAM}\\workshop\\content\\394360\\3342783457` },
];
const SAVES_PATH = "%USERPROFILE%\\Documents\\Paradox Interactive\\Hearts of Iron IV\\save games";

function Step({ number, title, done, children }: { number: number; title: string; done: boolean; children: ReactNode }) {
  return (
    <li className="gm-plate space-y-3 p-4">
      <h2 className="font-semibold">
        {number}. {title} {done && <span className="text-brand-400">✓</span>}
      </h2>
      {children}
    </li>
  );
}

interface PickButtonProps {
  id: string;
  label: string;
  folder?: boolean;
  disabled: boolean;
  onWait: (text: string | null) => void;
  onPick: (files: FileList) => void;
}

function PickButton({ id, label, folder = false, disabled, onWait, onPick }: PickButtonProps) {
  const input = useRef<HTMLInputElement>(null);
  /** Whether the folder window is open or its answer still on the way. */
  const asking = useRef(false);
  const choose = () => {
    if (!input.current) return;
    // The same folder can be picked again after a mistake.
    input.current.value = "";
    if (folder) {
      asking.current = true;
      onWait("Waiting for you to pick a folder…");
      // The page only hears about the folder once the browser has listed all
      // of it. The window closing is the first sign that this has begun.
      const closed = () => {
        if (asking.current) onWait("The browser is listing the files. Big folders take up to a minute…");
      };
      window.addEventListener("focus", closed, { once: true });
    }
    input.current.click();
  };
  useEffect(() => {
    const element = input.current;
    const cancel = () => {
      asking.current = false;
      onWait(null);
    };
    element?.addEventListener("cancel", cancel);
    return () => element?.removeEventListener("cancel", cancel);
  }, [onWait]);
  return (
    <div>
      <button type="button" className="gm-btn gm-btn-secondary" disabled={disabled} onClick={choose}>
        {label}
      </button>
      <input
        ref={input} id={id} type="file" className="hidden" multiple={folder} accept={folder ? undefined : ".hoi4"}
        {...((folder ? { webkitdirectory: "" } : {}) as Record<string, string>)}
        onChange={(event) => {
          asking.current = false;
          if (event.target.files?.length) onPick(event.target.files);
          else onWait(null);
        }}
      />
    </div>
  );
}

/** Paste it into the folder window's address bar to jump straight there. */
function CopyPath({ path }: { path: string }) {
  const [copied, setCopied] = useState(false);
  /** Some browsers don't let a page copy: then the path is there to copy by hand. */
  const [refused, setRefused] = useState(false);
  if (refused) return <p className="select-all break-all text-xs text-ink-300">{path}</p>;
  return (
    <button
      type="button" className="block text-left text-xs text-ink-300 underline decoration-dotted hover:text-ink-100"
      onClick={() => void navigator.clipboard.writeText(path).then(() => setCopied(true), () => setRefused(true))}
    >
      {copied ? "Copied. Paste it into the folder window." : `Copy path: …${path.slice(path.lastIndexOf("\\"))}`}
    </button>
  );
}

/** What the save on screen was played with. */
interface Save {
  name: string;
  mods: string[];
  date: string | null;
}

const day = (time: number) => new Date(time).toLocaleDateString("en-GB").replaceAll("/", ".");
const megabytes = (bytes: number) => `${Math.max(1, Math.round(bytes / 1e6))} MB`;

/** `start`: what the library held when the page opened. */
export default function CustomMapsApp({ start }: { start: LibraryMod[] }) {
  const [reader, setReader] = useState<MapReader | null>(null);
  const [library, setLibrary] = useState(start);
  /** Keys of the mods the map is made with. */
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [save, setSave] = useState<Save | null>(null);
  const [status, setStatus] = useState(
    start.length > 0
      ? "The library is ready. Drop a save, or tick mods and press Make the map."
      : "Drop the game folder and your mods below. Each is needed only once.",
  );
  /** What is being waited for right now, shown with a spinner. */
  const [waiting, setWaiting] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const [map, showMap] = useState<CustomMap | null>(null);
  /** Counts the maps made, so each starts with a fresh form. */
  const [mapNumber, setMapNumber] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [saved, setSaved] = useState<SavedMaps | null>(null);
  const [changes, setChanges] = useState<{ title: string; lines: string[] } | null>(null);
  /** Fingerprints the reader has open, so another save opens nothing again. */
  const opened = useRef("");

  useEffect(() => {
    const current = new MapReader((step, done, total) => setWaiting(`${step} (${done.toLocaleString("en")} of ${total.toLocaleString("en")})…`));
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a worker can only be started in the browser
    setReader(current);
    return () => current.stop();
  }, []);

  const setMap = (made: CustomMap) => {
    showMap(made);
    setMapNumber((number) => number + 1);
  };

  const showSaved = () =>
    fetchSavedMaps()
      .then(setSaved)
      .catch(() => {}); // The rest of the page works without the list.
  useEffect(() => {
    void showSaved();
  }, []);

  const run = async (text: string, work: (reader: MapReader) => Promise<string>) => {
    if (!reader) return;
    setWaiting(text);
    try {
      setStatus(await work(reader));
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    } finally {
      setWaiting(null);
    }
  };

  const take = async (current: MapReader, folders: readonly PickedFolder[], saves: readonly File[]): Promise<string> => {
    const said: string[] = [];
    let mods = library;
    let given = save;
    for (const folder of folders.filter((entry) => isGame(entry) || isMod(entry))) {
      const { version, known } = await addToLibrary(current, folder, mods, (step, done, total) => setWaiting(`${folder.name}: ${step} (${done + 1} of ${total})…`));
      mods = await fetchLibrary();
      setLibrary(mods);
      const mod = mods.find((entry) => entry.versions.some((other) => other.fingerprint === version.fingerprint));
      const old = mod?.versions[0].fingerprint !== version.fingerprint;
      said.push(`${version.name} ${known ? "was already in the library" : old ? "was added, but the library has a newer one" : "was added"}`);
      if (mod?.outdated) said.push("Steam has a newer version of it: start the game launcher once, then drop the folder again");
      if (mod && !mod.isGame && !save) setTicked((keys) => new Set([...keys, mod.key]));
    }
    if (saves.length > 0) {
      const { mods: names, date } = await current.readSave(saves[0]);
      given = { name: saves[0].name, mods: names, date };
      setSave(given);
      said.push(`${given.name} is ready`);
    }
    if (given && (saves.length > 0 || folders.length > 0)) {
      const { found } = matchSaveMods(given.mods, mods);
      setTicked(new Set(found.map((mod) => mod.key)));
    }
    return said.length > 0
      ? `${said.join(". ")}.`
      : 'Nothing usable there. It has to be the "Hearts of Iron IV" game folder, a numbered mod folder such as 820260968, or a .hoi4 save.';
  };

  const drop = (event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    if (waiting) return;
    const entries = droppedEntries(event.dataTransfer.items);
    let shown = 0;
    void run("Looking through the folder…", async (current) => {
      const { folders, saves } = await readDropped(entries, (files) => {
        const now = performance.now();
        if (now - shown < 100) return;
        shown = now;
        setWaiting(`Looking through the folder: ${files.toLocaleString("en")} files…`);
      });
      return take(current, folders, saves);
    });
  };

  const pick = (files: FileList) => void run("Sorting the files…", (current) => take(current, sortPickedFiles(files), []));

  const game = library.find((mod) => mod.isGame);
  const others = library.filter((mod) => !mod.isGame);

  /** `versionOf` says which version of each mod to use. */
  const open = async (current: MapReader, versionOf: (mod: LibraryMod) => LibraryMod["versions"][number]) => {
    if (!game) throw new Error("The library needs the game folder first.");
    const versions = [game, ...others.filter((mod) => ticked.has(mod.key))].map(versionOf);
    const stack = versions.map((version) => version.fingerprint).join();
    if (opened.current === stack) return;
    opened.current = "";
    await current.open(versions[0], versions.slice(1));
    opened.current = stack;
  };

  const make = () =>
    void run("Opening the mods…", async (current) => {
      const start = performance.now();
      await open(current, (mod) => mod.versions[0]);
      setWaiting("Drawing the map…");
      const built = await current.build();
      setMap(built);
      setSelected(null);
      setChanges(null);
      return (
        `Done in ${((performance.now() - start) / 1000).toFixed(1)} s: ${Object.keys(built.nations).length} nations. ` +
        `Load order: ${built.mods.join(" → ") || "base game only"}.`
      );
    });

  const compare = (mod: LibraryMod) =>
    void run("Opening the older version…", async (current) => {
      await open(current, (entry) => entry.versions[entry.key === mod.key ? 1 : 0]);
      const before = await current.build();
      setWaiting("Opening the newer version…");
      await open(current, (entry) => entry.versions[0]);
      const after = await current.build();
      setMap(after);
      setSelected(null);
      const lines = describeChanges(compareMaps(before, after));
      setChanges({
        title: `${mod.name}: ${day(mod.versions[1].filesDate)} → ${day(mod.versions[0].filesDate)}`,
        lines: lines.length > 0 ? lines : ["Nothing the map shows has changed."],
      });
      return "Compared. The map below is the newer version.";
    });

  const busy = waiting !== null || !reader;
  const nation = selected && map ? map.nations[selected] : null;
  const missing = save ? matchSaveMods(save.mods, library).missing : [];
  const versionLine = (mod: LibraryMod) => {
    const [{ filesDate, files, addedBy }] = mod.versions;
    return `${day(filesDate)} · ${megabytes(files.reduce((sum, file) => sum + file.size, 0))}${addedBy ? ` · by ${addedBy}` : ""}`;
  };
  return (
    <div
      className="min-h-screen w-full text-ink-100 accent-brand-400"
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={drop}
    >
      <SiteHeader page="maps" title="Custom maps" subtitle="Live maps from any mod and save" />
      <main className="mx-auto max-w-[1600px] space-y-4 p-4 text-sm">
      <div className={`border-2 border-dashed p-6 text-center ${over ? "border-brand-400 bg-ink-900" : "border-ink-700"}`}>
        <p className="font-semibold">Drag the game folder, mod folders or a save here from Windows Explorer</p>
        <p className="mt-1 text-ink-300">
          Several at once is fine. The game and each mod go into the library and are needed only once.
        </p>
      </div>
      <ol className="grid gap-4 lg:grid-cols-3">
        <Step number={1} title="Library" done={game !== undefined}>
          <ul id="library" className="space-y-2">
            {game && (
              <li>
                <span className="text-brand-400">✓</span> {game.name} <span className="text-ink-300">{versionLine(game)}</span>
              </li>
            )}
            {others.map((mod) => (
              <li key={mod.key}>
                <label className="flex items-start gap-2">
                  <input
                    type="checkbox" className="mt-0.5" checked={ticked.has(mod.key)} disabled={busy}
                    onChange={(event) => {
                      const next = new Set(ticked);
                      if (event.target.checked) next.add(mod.key);
                      else next.delete(mod.key);
                      setTicked(next);
                    }}
                  />
                  <span>
                    {mod.name} <span className="text-ink-300">{versionLine(mod)}</span>
                  </span>
                </label>
                {mod.outdated && mod.steamDate && <p className="pl-6 text-amber-300">Updated on Steam on {day(mod.steamDate)}. Drop its folder again.</p>}
                {mod.versions.length > 1 && (
                  <button type="button" className="pl-6 text-ink-300 underline hover:text-ink-100" disabled={busy || !game} onClick={() => compare(mod)}>
                    What changed since {day(mod.versions[1].filesDate)}?
                  </button>
                )}
              </li>
            ))}
          </ul>
          {!game && <CopyPath path={GAME_PATH} />}
          {MOD_PATHS.filter((mod) => !library.some((known) => known.workshopId && mod.path.endsWith(known.workshopId))).map((mod) => (
            <div key={mod.path}>
              <p className="text-ink-300">{mod.name}</p>
              <CopyPath path={mod.path} />
            </div>
          ))}
          <PickButton id="folder" folder label="Pick a folder instead" disabled={busy} onWait={setWaiting} onPick={pick} />
        </Step>
        <Step number={2} title="Save game" done={save !== null}>
          <CopyPath path={SAVES_PATH} />
          <PickButton
            id="save-file" label={save ? "Pick another save" : "Pick a save"} disabled={busy} onWait={setWaiting}
            onPick={(files) => void run("Reading the save…", (current) => take(current, [], [...files]))}
          />
          {save ? (
            <>
              <p className="text-ink-300">{save.name}, {save.date}</p>
              {missing.length > 0 && (
                <p id="missing" className="text-amber-300">
                  Not in the library: {missing.join(", ")}. Drop their folders, or skip them if they change nothing on the map.
                </p>
              )}
              <button
                type="button" className="text-ink-300 underline hover:text-ink-100" disabled={busy}
                onClick={() =>
                  void run("One moment…", async (current) => {
                    await current.readSave(null);
                    setSave(null);
                    return "The map will show the mod's own start.";
                  })
                }
              >
                Without a save
              </button>
            </>
          ) : (
            <p className="text-ink-300">Optional. Without one you get the mod&apos;s own start.</p>
          )}
        </Step>
        <Step number={3} title="Make the map" done={map !== null}>
          <button id="read" type="button" className="gm-btn gm-btn-primary" disabled={busy || !game} onClick={make}>
            Make the map
          </button>
        </Step>
      </ol>
      <p id="status" role="status" data-loading={waiting !== null || undefined} className="flex min-h-6 items-center gap-3">
        {waiting && <span aria-hidden className="gm-spin inline-block h-5 w-5 shrink-0 rounded-full border-2 border-ink-700 border-t-brand-400 will-change-transform" />}
        {waiting ?? status}
      </p>
      {saved && saved.maps.length > 0 && <SavedMapsList saved={saved} busy={busy} onChange={showSaved} />}
      {changes && (
        <section id="changes" className="gm-plate space-y-2 p-4">
          <h2 className="font-semibold">{changes.title}</h2>
          <ul className="list-disc space-y-1 pl-5">
            {changes.lines.map((line) => <li key={line}>{line}</li>)}
          </ul>
        </section>
      )}
      {map && (
        <>
          <MapPreview map={map} selected={selected} onSelect={setSelected} />
          <SaveMapForm
            key={mapNumber}
            map={map}
            suggestedName={(save?.name ?? map.mods.at(-1) ?? "").replace(/\.hoi4$/i, "")}
            busy={busy}
            status={waiting ?? status}
            onSelect={setSelected}
            onSave={(name, nations) =>
              void run("Collecting the pictures…", async (current) => {
                await saveMap(current, map, name, nations, setWaiting);
                await showSaved();
                return `${name} is saved. ${saved?.playable ? "Pick it under Map when you schedule a game." : ""}`;
              })
            }
          />
          <div className="grid gap-6 lg:grid-cols-2">
            <section id="nation">
              {nation && reader ? <NationPreview key={nation.tag} nation={nation} reader={reader} /> : <p>Click a nation on the map.</p>}
            </section>
            <section>
              <h2 className="font-semibold">To check ({map.doubts.length})</h2>
              <ul id="doubts" className="list-disc space-y-1 pl-5">
                {map.doubts.map((doubt, index) => (
                  <li key={index}>
                    <b>{doubt.tag ? (map.nations[doubt.tag]?.name ?? doubt.tag) : "Whole map"}:</b> {doubt.message}
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </>
      )}
      </main>
    </div>
  );
}
