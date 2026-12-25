"use client";

import { FolderPlus, GitCompareArrows, Library, RefreshCw, TriangleAlert } from "lucide-react";
import ModUpdatesPanel from "@/components/mods/ModUpdatesPanel";
import { inOrder } from "@/components/mods/words";
import { SectionCard } from "@/components/schedule/ui";
import { dateOf, sizeOf, type LibraryMod } from "@/lib/modLibrary/libraryTypes";
import { Note, Switch } from "../parts";
import type { MapMaker } from "../useMapMaker";
import { count, day, megabytes } from "../words";

function facts(mod: LibraryMod): string {
  const [version] = mod.versions;
  return `Version of ${day(dateOf(version))}, ${megabytes(sizeOf(version))}${version.addedBy ? `, added by ${version.addedBy}` : ""}`;
}

function ModRow({ mod, depth, maker, onPicked }: { mod: LibraryMod; /** How many mods it goes on top of. */ depth: number; maker: MapMaker; onPicked: () => void }) {
  const { busy, game, changes, ticked } = maker;
  const on = ticked.has(mod.key);
  return (
    <li style={{ marginLeft: depth * 16 }} className={`gm-cut px-3 py-2.5 [--cut:9px] ${on ? "bg-brand-950/70 shadow-[inset_3px_0_0_var(--color-brand-400)]" : "bg-ink-950"}`}>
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
      {mod.outdated && mod.steam && (
        <p className="mt-1.5 flex items-start gap-1.5 text-xs text-yellow-200">
          <RefreshCw aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0 text-yellow-300" strokeWidth={1.75} />
          Updated on Steam on {day(mod.steam.updated)}. Drop your mods folder here to get the new version.
        </p>
      )}
      {mod.versions.length > 1 && changes?.key !== mod.key && (
        <button type="button" disabled={busy || !game} onClick={() => maker.compare(mod)} className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold text-ink-300 hover:text-ink-100 disabled:opacity-50">
          <GitCompareArrows aria-hidden className="h-3.5 w-3.5" strokeWidth={1.75} /> See what changed since {day(dateOf(mod.versions[1]))}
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
  const { game, mods, ticked, save, match } = maker;
  const extra = save && match ? mods.filter((mod) => ticked.has(mod.key) !== match.found.includes(mod)) : [];
  return (
    <>
      <SectionCard
        icon={Library} title="Mods on this map"
        subtitle={ticked.size > 0 ? `${count(ticked.size, "mod")} on top of the game` : mods.length > 0 ? "None: the plain game. Switch on the ones you play with." : "The library has no mods yet."}
      >
        <ul id="library" className="space-y-1.5">
          {inOrder(mods).map(({ mod, depth }) => (
            <ModRow key={mod.key} mod={mod} depth={depth} maker={maker} onPicked={onPicked} />
          ))}
        </ul>
        {game && <p className="mt-3 text-[11.5px] text-ink-400">Always included: {game.name}, version of {day(dateOf(game.versions[0]))}.</p>}
      </SectionCard>
      {extra.length > 0 && (
        <Note tone="warning" icon={TriangleAlert}>
          <p>Not the same mods as in your save: {extra.map((mod) => mod.name).join(", ")}. The map may come out wrong.</p>
        </Note>
      )}
      {!game && (
        <Note tone="warning" icon={TriangleAlert}>
          <p>The library needs the game itself first. Only GameMaster&apos;s owner can add it.</p>
        </Note>
      )}
      <SectionCard icon={FolderPlus} title="Add or update mods" subtitle="Drag your Steam mods folder, or a single mod's folder, onto this page. Every server gets the new version.">
        <ModUpdatesPanel updates={maker.updates} showWork={false} />
      </SectionCard>
    </>
  );
}
