"use client";

import { CircleCheck, CircleDashed, FileUp, FolderOpen, History, TriangleAlert, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { SectionCard } from "@/components/schedule/ui";
import { Note, PathRow, PickButton } from "../parts";
import type { MapMaker } from "../useMapMaker";
import { count, gameDay } from "../words";

const SAVES_PATH = "%USERPROFILE%\\Documents\\Paradox Interactive\\Hearts of Iron IV\\save games";

function Source({ icon: Icon, title, text, active, disabled, onClick }: { icon: LucideIcon; title: string; text: string; active: boolean; disabled: boolean; onClick: () => void }) {
  return (
    <button
      type="button" role="radio" aria-checked={active} disabled={disabled} onClick={onClick}
      className={`gm-plate flex w-full items-start gap-3 p-3.5 text-left transition-colors [--cut:12px] focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-ink-100 disabled:opacity-60 ${
        active ? "bg-brand-950/60 [--line:var(--color-brand-400)]" : "hover:[--line:var(--color-ink-600)]"
      }`}
    >
      <Icon aria-hidden className={`mt-0.5 h-5 w-5 shrink-0 ${active ? "text-brand-400" : "text-ink-400"}`} strokeWidth={1.75} />
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-ink-100">{title}</span>
        <span className="mt-0.5 block text-[12.5px] text-ink-400">{text}</span>
      </span>
    </button>
  );
}

/** Which moment of the game the map shows. */
export default function SaveStep({ maker, wantsSave, onWantsSave, onMods }: { maker: MapMaker; wantsSave: boolean; onWantsSave: (wants: boolean) => void; onMods: () => void }) {
  const { save, match, busy, game } = maker;
  const fromSave = wantsSave || save !== null;
  let modList: ReactNode = null;
  if (save && match) {
    modList = (
      <SectionCard
        icon={FolderOpen}
        title="Mods this save was played with"
        subtitle={save.mods.length === 0 ? "None: it is the plain game." : match.missing.length === 0 ? "All of them are in the library and switched on." : undefined}
        right={
          <button type="button" onClick={onMods} className="gm-btn gm-btn-quiet h-7 px-2 text-xs [--cut:6px]">
            Change
          </button>
        }
      >
        {save.mods.length > 0 && (
          <ul className="space-y-1.5 text-[13px]">
            {match.found.map((mod) => (
              <li key={mod.key} className="flex items-start gap-2">
                <CircleCheck aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" strokeWidth={1.75} /> {mod.name}
              </li>
            ))}
            {match.missing.map((name) => (
              <li key={name} className="flex items-start gap-2 text-yellow-100">
                <CircleDashed aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-yellow-300" strokeWidth={1.75} />
                <span>
                  {name} <span className="text-ink-400">is not in the library</span>
                </span>
              </li>
            ))}
          </ul>
        )}
        {match.missing.length > 0 && (
          <div className="mt-3">
            <Note id="missing" tone="warning" icon={TriangleAlert}>
              <p>
                Drop {match.missing.length === 1 ? "its folder" : "their folders"} on this page to add {match.missing.length === 1 ? "it" : "them"}. Mods that change nothing on the map,
                like music or graphics, can be left out.
              </p>
            </Note>
          </div>
        )}
      </SectionCard>
    );
  }
  return (
    <>
      <div role="radiogroup" aria-label="What the map shows" className="space-y-2">
        <Source
          icon={FileUp} title="A save game" text="The world as it was in that save: borders, leaders, armies, everything."
          active={fromSave} disabled={busy} onClick={() => onWantsSave(true)}
        />
        <Source
          icon={History} title="The start of the game" text="No save needed. You get the opening day of the mods you pick."
          active={!fromSave} disabled={busy}
          onClick={() => {
            onWantsSave(false);
            if (save) maker.withoutSave();
          }}
        />
      </div>
      {fromSave ? (
        <SectionCard icon={FileUp} title={save ? save.name : "Your save"} subtitle={save ? `The world on ${gameDay(save.date) ?? "an unknown date"}` : "Drag it onto this page, or pick it here."}>
          <div className="flex flex-col items-start gap-2.5">
            <PickButton
              id="save-file" icon={FileUp} label={save ? "Pick another save" : "Pick a save"} disabled={busy} onWait={maker.setWork} onPick={maker.pickSave}
            />
            {!save && (
              <div className="w-full">
                <PathRow label="Where saves are kept" path={SAVES_PATH} />
              </div>
            )}
          </div>
        </SectionCard>
      ) : (
        <SectionCard
          icon={FolderOpen} title="Which mods?"
          subtitle={maker.ticked.size > 0 ? `${count(maker.ticked.size, "mod is", "mods are")} switched on.` : "None is switched on, so you get the plain game."}
        >
          <button type="button" onClick={onMods} className="gm-btn gm-btn-secondary">
            Choose mods
          </button>
        </SectionCard>
      )}
      {modList}
      {!game && (
        <Note tone="warning" icon={TriangleAlert}>
          <p>The library is still missing the game itself. It has to be added once, under Mods.</p>
          <button type="button" onClick={onMods} className="font-semibold underline underline-offset-2">
            Go to Mods
          </button>
        </Note>
      )}
    </>
  );
}
