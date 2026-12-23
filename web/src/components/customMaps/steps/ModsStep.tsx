"use client";

import { FolderPlus, FolderSearch, GitCompareArrows, Library, RefreshCw, TriangleAlert } from "lucide-react";
import { SectionCard } from "@/components/schedule/ui";
import { sizeOf, type LibraryMod } from "@/lib/modLibrary/libraryTypes";
import { Note, PathRow, PickButton, Switch } from "../parts";
import type { MapMaker } from "../useMapMaker";
import { count, day, megabytes } from "../words";

const STEAM = "C:\\Program Files (x86)\\Steam\\steamapps";
const GAME_PATH = `${STEAM}\\common\\Hearts of Iron IV`;
const WORKSHOP = `${STEAM}\\workshop\\content\\394360`;
/** Where to find them, until they are in the library. */
const USUAL_MODS = [
  { name: "Road to 56", id: "820260968" },
  { name: "Road to 56 RP", id: "2790635823" },
  { name: "TommyKay sub-mod", id: "3342783457" },
  { name: "Old World Blues", id: "2265420196" },
  { name: "Equestria at War", id: "1826643372" },
  { name: "Lord of the Rings", id: "1314446921" },
];

function facts(mod: LibraryMod): string {
  const [version] = mod.versions;
  return `Version of ${day(version.filesDate)}, ${megabytes(sizeOf(version))}${version.addedBy ? `, added by ${version.addedBy}` : ""}`;
}

function ModRow({ mod, maker, onPicked }: { mod: LibraryMod; maker: MapMaker; onPicked: () => void }) {
  const { busy, game, changes, ticked } = maker;
  const on = ticked.has(mod.key);
  return (
    <li className={`gm-cut px-3 py-2.5 [--cut:9px] ${on ? "bg-brand-950/70 shadow-[inset_3px_0_0_var(--color-brand-400)]" : "bg-ink-950"}`}>
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className={`text-[13.5px] font-semibold leading-snug ${on ? "text-ink-100" : "text-ink-300"}`}>{mod.name}</p>
          <p className="mt-0.5 text-[11.5px] text-ink-400">{facts(mod)}</p>
        </div>
        <Switch on={on} label={`Use ${mod.name}`} disabled={busy} onChange={(next) => {
            maker.tick(mod.key, next);
            if (next && !maker.save) onPicked();
          }}
        />
      </div>
      {mod.outdated && mod.steamDate && (
        <p className="mt-1.5 flex items-start gap-1.5 text-xs text-yellow-200">
          <RefreshCw aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0 text-yellow-300" strokeWidth={1.75} />
          Updated on Steam on {day(mod.steamDate)}. Drop its folder again to get the new version.
        </p>
      )}
      {mod.versions.length > 1 && changes?.key !== mod.key && (
        <button type="button" disabled={busy || !game} onClick={() => maker.compare(mod)} className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold text-ink-300 hover:text-ink-100 disabled:opacity-50">
          <GitCompareArrows aria-hidden className="h-3.5 w-3.5" strokeWidth={1.75} /> See what changed since {day(mod.versions[1].filesDate)}
        </button>
      )}
      {changes?.key === mod.key && (
        <div id="changes" className="mt-2.5 border-t border-ink-800 pt-2.5">
          <p className="text-xs font-semibold text-ink-100">{changes.title}</p>
          <ul className="roster-scroll mt-1.5 max-h-72 space-y-1 overflow-y-auto text-xs text-ink-300">
            {changes.lines.map((line) => (
              <li key={line} className="border-l-2 border-ink-700 pl-2">
                {line}
              </li>
            ))}
          </ul>
        </div>
      )}
    </li>
  );
}

/** What the map is made with, and adding to the library everyone shares. */
export default function ModsStep({ maker, onPicked }: { maker: MapMaker; /** A mod was switched on without a save: it is the opening day they want. */ onPicked: () => void }) {
  const { game, mods, busy, ticked, save, match } = maker;
  const unknown = USUAL_MODS.filter((mod) => !mods.some((known) => known.workshopId === mod.id));
  const extra = save && match ? mods.filter((mod) => ticked.has(mod.key) !== match.found.includes(mod)) : [];
  return (
    <>
      <SectionCard
        icon={Library} title="Mods on this map"
        subtitle={ticked.size > 0 ? `${count(ticked.size, "mod")} on top of the game` : mods.length > 0 ? "None: the plain game. Switch on the ones you play with." : "The library has no mods yet."}
      >
        <ul id="library" className="space-y-1.5">
          {mods.map((mod) => (
            <ModRow key={mod.key} mod={mod} maker={maker} onPicked={onPicked} />
          ))}
        </ul>
        {game && <p className="mt-3 text-[11.5px] text-ink-400">Always included: {game.name}, version of {day(game.versions[0].filesDate)}.</p>}
      </SectionCard>
      {extra.length > 0 && (
        <Note tone="warning" icon={TriangleAlert}>
          <p>Not the same mods as in your save: {extra.map((mod) => mod.name).join(", ")}. The map may come out wrong.</p>
        </Note>
      )}
      {!game && (
        <SectionCard icon={TriangleAlert} title="The game itself is needed first" subtitle="Once is enough: after that everyone can use it.">
          <PathRow label="Hearts of Iron IV" path={GAME_PATH} />
        </SectionCard>
      )}
      <SectionCard icon={FolderPlus} title="Add or update a mod" subtitle="Drag its folder from Windows Explorer onto this page. Each mod is added once and is then there for every host.">
        <div className="flex flex-col items-start gap-2.5">
          <PickButton id="folder" folder icon={FolderPlus} label="Pick a folder instead" disabled={busy} onWait={maker.setWork} onPick={maker.pickFolder} />
          <details className="w-full">
            <summary className="flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-ink-300 hover:text-ink-100">
              <FolderSearch aria-hidden className="h-4 w-4 text-ink-400" strokeWidth={1.75} /> Where are the folders on my PC?
            </summary>
            <div className="mt-2.5 space-y-1.5">
              <p className="text-xs text-ink-400">
                Every folder in here is one mod. Its number is the one at the end of the mod&apos;s Steam page address. Copy the path and paste it into Explorer&apos;s address bar.
              </p>
              <PathRow label="All your mods" path={WORKSHOP} />
              {unknown.map((mod) => (
                <PathRow key={mod.id} label={mod.name} path={`${WORKSHOP}\\${mod.id}`} />
              ))}
            </div>
          </details>
        </div>
      </SectionCard>
    </>
  );
}
