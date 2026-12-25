"use client";

import { CircleAlert, CircleCheck, Clock3, FolderPlus, RefreshCw, ScanSearch, TriangleAlert, Upload, type LucideIcon } from "lucide-react";
import { Note, WorkBar } from "@/components/customMaps/parts";
import { count, day } from "@/components/customMaps/words";
import { Spinner } from "@/components/schedule/ui";
import { ANY_MOD, kindOf, KINDS, type ModKind } from "@/lib/modKinds";
import { nameKey, type LibraryMod } from "@/lib/modLibrary/libraryTypes";
import FolderSteps from "./FolderSteps";
import ModNewsTable from "./ModNewsTable";
import type { ModEntry, ModUpdates, UploadKind } from "./useModUpdates";
import ParentSelect from "./ParentSelect";
import { parentName } from "./words";

/** Main mod, sub-mod or add-on: GameMaster has a guess, the host knows. */
function Kind({ entry, library, disabled, onChoose }: { entry: ModEntry; library: readonly LibraryMod[]; disabled: boolean; onChoose: (parent: string | null) => void }) {
  const chosen = kindOf(entry.parent);
  const { names } = entry.checked!.needs;
  const isThere = (name: string) => library.some((mod) => mod.versions.some((version) => nameKey(version.name) === nameKey(name)));
  // The mod it's made for, if GameMaster doesn't have that.
  const isAway = chosen === "sub" && entry.parent !== "game" && !library.some(({ key }) => key === entry.parent);
  const lacks = isAway ? parentName(entry.parent, library) : names.length > 0 && !names.some(isThere) ? names.slice(0, 3).join(" or ") : null;
  const parents: Record<ModKind, string | null> = { main: null, sub: chosen === "sub" ? entry.parent : "game", addon: ANY_MOD };
  return (
    <fieldset disabled={disabled} className="space-y-2 text-[12.5px]">
      <legend className="mb-1.5 font-semibold text-ink-100">What kind of mod is it?{!entry.isChosen && <span className="font-normal text-ink-400"> GameMaster&apos;s guess is marked.</span>}</legend>
      {(Object.keys(KINDS) as ModKind[]).map((kind) => (
        <div key={kind}>
          <label className="flex cursor-pointer items-start gap-2">
            <input type="radio" name={`kind-${entry.id}`} checked={chosen === kind} onChange={() => onChoose(parents[kind])} className="mt-0.5 shrink-0 accent-brand-500" />
            <span className="text-ink-400">
              <b className="font-semibold text-ink-100">{KINDS[kind].label}.</b> {KINDS[kind].text}
            </span>
          </label>
          {kind === "sub" && chosen === "sub" && (
            <label className="mt-1.5 flex flex-wrap items-center gap-2 pl-6">
              <span className="text-ink-200">Made for</span>
              <ParentSelect own={entry.key} value={entry.parent} library={library} disabled={disabled} label={`The mod ${entry.name} is made for`} onChoose={onChoose} />
            </label>
          )}
        </div>
      ))}
      {lacks && (
        <p className="text-yellow-200">It&apos;s made for {lacks}, which GameMaster doesn&apos;t have yet. Add that one first.</p>
      )}
    </fieldset>
  );
}

const LOOKS: Record<ModEntry["state"], { icon: LucideIcon | null; colour: string; text: string }> = {
  queued: { icon: Clock3, colour: "text-ink-400", text: "Next" },
  checking: { icon: null, colour: "text-brand-400", text: "Looking at it" },
  ready: { icon: RefreshCw, colour: "text-brand-400", text: "Has an update" },
  same: { icon: CircleCheck, colour: "text-emerald-300", text: "Up to date" },
  old: { icon: TriangleAlert, colour: "text-yellow-300", text: "Your copy isn't the newest" },
  unknown: { icon: FolderPlus, colour: "text-ink-400", text: "Not in GameMaster yet" },
  sending: { icon: null, colour: "text-brand-400", text: "Sending" },
  sent: { icon: CircleCheck, colour: "text-emerald-300", text: "Updated for everyone" },
  failed: { icon: CircleAlert, colour: "text-rose-300", text: "Didn't work" },
};

function statusOf({ state, checked, answer, onlyHere }: ModEntry): { icon: LucideIcon | null; colour: string; text: string } {
  if (state === "ready" && onlyHere) return { ...LOOKS.ready, text: "Only for your server" };
  if (state === "ready" && !checked?.mod) return { ...LOOKS.ready, icon: FolderPlus, text: "New to GameMaster" };
  if (state === "sent" && answer?.waiting) return { icon: Clock3, colour: "text-sky-300", text: "On your server already" };
  if (state === "sent" && !checked?.mod) return { ...LOOKS.sent, text: "Added for everyone" };
  return LOOKS[state];
}

function Row({ entry, updates }: { entry: ModEntry; updates: ModUpdates }) {
  const { busy, offered, checkOne, choose } = updates;
  const { state, checked, answer, error } = entry;
  const { icon: Icon, colour, text } = statusOf(entry);
  const live = checked?.mod?.live;
  const addsTrees = state === "ready" && !!live && !live.focuses?.whole;
  const hasNews = checked?.news && checked.news.nations.length + checked.news.lines.length > 0;
  return (
    <li className="gm-cut space-y-2.5 bg-ink-950 px-3 py-2.5 [--cut:9px]">
      <div className="flex items-center gap-2.5">
        {Icon ? <Icon aria-hidden className={`h-4 w-4 shrink-0 ${colour}`} strokeWidth={1.75} /> : <Spinner className={`h-4 w-4 shrink-0 ${colour}`} />}
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13.5px] font-semibold text-ink-100">{entry.name}</p>
          <p className="text-[11.5px] text-ink-400">{text}</p>
        </div>
        {state === "unknown" && (
          <button type="button" disabled={busy} onClick={() => checkOne(entry)} className="gm-btn gm-btn-secondary h-8 px-2.5 text-xs [--cut:6px]">
            Add it
          </button>
        )}
      </div>
      {state === "ready" && !checked?.mod && <Kind entry={entry} library={offered} disabled={busy} onChoose={(parent) => choose(entry.id, parent)} />}
      {addsTrees && <p className="text-[12.5px] text-ink-300">Adds its focus trees: GameMaster doesn&apos;t have all of them yet.</p>}
      {state === "ready" && checked?.news && (hasNews || !addsTrees) && <ModNewsTable news={checked.news} />}
      {state === "old" && (
        <div className="space-y-2 text-[12.5px] text-ink-300">
          <p>
            Steam has the version of {day(checked?.steam?.updated ?? 0)}, and your folder is a different one. Start the game&apos;s launcher, wait until Steam has finished downloading, then drop the folder again.
          </p>
          <button type="button" disabled={busy} onClick={() => checkOne(entry, true)} className="gm-btn gm-btn-quiet h-7 px-2 text-xs [--cut:6px]">
            Use my version, only on our server
          </button>
        </div>
      )}
      {state === "sent" && answer?.waiting && !answer.waiting.onlyHere && (
        <div className="text-[12.5px] text-ink-300">
          <p>Your server can use it now. Other servers get it once GameMaster&apos;s owner has looked at it, because:</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-ink-400">
            {answer.waiting.reasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        </div>
      )}
      {state === "failed" && <p className="text-[12.5px] text-rose-200">{error}</p>}
    </li>
  );
}

/** Dropping a folder, seeing what is new, and the one Update button. */
export default function ModUpdatesPanel({ updates, kind = "mods", showWork = true, makingMaps = false }: {
  updates: ModUpdates; kind?: UploadKind; /** Off where the page shows it already. */ showWork?: boolean;
  /** The built-in maps are being made from what was sent. */ makingMaps?: boolean;
}) {
  const { entries, work, error, checkEverything, send, view, clear } = updates;
  const busy = updates.busy || makingMaps;
  const ready = entries.filter(({ state }) => state === "ready");
  const looked = entries.filter(({ state }) => !["same", "unknown"].includes(state));
  const rest = entries.filter(({ state }) => state === "same");
  const unknown = entries.filter(({ state }) => state === "unknown");
  const isNew = ready.length > 0 && ready.every(({ checked }) => !checked?.mod);
  const big = !view.owner && ready.some(({ checked, onlyHere }) => !onlyHere && ((checked?.news?.big.length ?? 0) > 0 || !checked?.mod));
  const finished = !busy && entries.length > 0 && ready.length === 0;
  const allSent = !updates.busy && looked.length > 0 && looked.every(({ state }) => state === "sent");
  return (
    <div className="space-y-3">
      {entries.length === 0 && <FolderSteps kind={kind} updates={updates} />}
      {showWork && work && <WorkBar work={work} />}
      {error && (
        <Note tone="warning" icon={TriangleAlert}>
          <p>{error}</p>
        </Note>
      )}
      {looked.length > 0 && (
        <ul id="mod-updates" className="space-y-1.5">
          {looked.map((entry) => (
            <Row key={entry.id} entry={entry} updates={updates} />
          ))}
        </ul>
      )}
      {ready.length > 0 && (
        <div className="space-y-2">
          {!busy && <p className="text-[13px] font-semibold text-ink-100">Last step: press the green button. Nothing has been sent yet.</p>}
          <button id="send-updates" type="button" disabled={busy} onClick={send} className="gm-btn gm-btn-primary h-11 w-full">
            <Upload aria-hidden strokeWidth={1.75} /> {isNew ? "Add" : "Update"} {ready.length === 1 ? ready[0].name : `${ready.length} mods`}
          </button>
          {big && <p className="text-xs text-ink-400">This is a big change or a new mod: your server gets it at once, the others after GameMaster&apos;s owner has looked at it.</p>}
        </div>
      )}
      {allSent && makingMaps && (
        <p className="flex items-center gap-2 text-[13px] font-semibold text-ink-100">
          <Spinner className="h-4 w-4 shrink-0" /> Your mods are sent. Keep this page open while the maps below are updated with them.
        </p>
      )}
      {allSent && !makingMaps && (
        <p className="flex items-center gap-2 text-[13px] font-semibold text-emerald-200">
          <CircleCheck aria-hidden className="h-4 w-4 shrink-0 text-emerald-300" strokeWidth={1.75} /> All done. You can close this page.
        </p>
      )}
      {rest.length > 0 && (
        <p className="flex items-start gap-2 text-[12.5px] text-ink-300">
          <CircleCheck aria-hidden className="mt-px h-4 w-4 shrink-0 text-emerald-300" strokeWidth={1.75} />
          <span>
            {looked.length === 0 && "Nothing to update. "}Up to date: {rest.map(({ name }) => name).join(", ")}.
          </span>
        </p>
      )}
      {unknown.length > 0 && (
        <details open={looked.length === 0}>
          <summary className="cursor-pointer text-[12.5px] font-semibold text-ink-300 hover:text-ink-100">{count(unknown.length, "mod", "mods")} on your PC that GameMaster doesn&apos;t have</summary>
          <ul className="mt-2 space-y-1.5">
            {unknown.map((entry) => (
              <Row key={entry.id} entry={entry} updates={updates} />
            ))}
          </ul>
        </details>
      )}
      {entries.length > 0 && !busy && (
        <div className="flex flex-wrap items-center gap-2 border-t border-ink-800 pt-3">
          {entries.some(({ key }) => key !== "game" && view.mods.some((mod) => mod.key === key)) && (
            <button type="button" onClick={checkEverything} className="gm-btn gm-btn-quiet h-8 px-2.5 text-xs [--cut:6px]" title="Opens every mod GameMaster knows, also those Steam says are unchanged">
              <ScanSearch aria-hidden strokeWidth={1.75} /> Check everything
            </button>
          )}
          <button type="button" onClick={clear} className="gm-btn gm-btn-quiet h-8 px-2.5 text-xs [--cut:6px]">
            {finished ? "Done" : "Start over"}
          </button>
        </div>
      )}
    </div>
  );
}

