"use client";

/** The Mods page: update them, and see what every server uses now. */

import { FolderDown, Gamepad2, Library, RefreshCw, ShieldQuestion, Undo2, UserX } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { ChoiceCard, Note } from "@/components/customMaps/parts";
import { count, day } from "@/components/customMaps/words";
import { SectionCard } from "@/components/schedule/ui";
import SiteHeader from "@/components/site/SiteHeader";
import { askAsOwner, type LibraryView, type OwnersAction } from "@/lib/modLibrary/libraryClient";
import { dateOf, type LibraryMod, type OwnersView } from "@/lib/modLibrary/libraryTypes";
import BuiltInMaps, { jobOf } from "./BuiltInMaps";
import GameModes, { modeJob, needsMap } from "./GameModes";
import { KindHeading, KindLine } from "./ModKinds";
import ModUpdatesPanel from "./ModUpdatesPanel";
import ParentSelect from "./ParentSelect";
import { useBuiltInMaps, usesAny } from "./useBuiltInMaps";
import { useModUpdates, type UploadKind } from "./useModUpdates";
import { inGroups, kindIn, type ListedMod } from "./words";

const SMALL = "gm-btn h-7 px-2.5 text-xs [--cut:6px]";

type Act = (action: OwnersAction, question?: string) => void;

function Requests({ owner, busy, act }: { owner: OwnersView; busy: boolean; act: Act }) {
  if (owner.requests.length === 0) return null;
  return (
    <SectionCard icon={ShieldQuestion} title="Waiting for you" subtitle="These count for every server once you approve them. You also get each one as a Discord message.">
      <ul id="requests" className="space-y-2">
        {owner.requests.map(({ id, name, workshopId, isNew, reasons, news, addedBy, since }) => (
          <li key={id} className="gm-cut space-y-2 bg-ink-950 px-3 py-2.5 text-[12.5px] [--cut:9px]">
            <div>
              <p className="text-[13.5px] font-semibold text-ink-100">
                {name} {isNew && <span className="text-sky-300">(new)</span>}
              </p>
              <p className="text-[11.5px] text-ink-400">
                From {addedBy.name}, {day(since)}
                {workshopId && (
                  <>
                    {", "}
                    <a href={`https://steamcommunity.com/sharedfiles/filedetails/?id=${workshopId}`} target="_blank" rel="noreferrer" className="underline hover:text-ink-100">
                      Steam page
                    </a>
                  </>
                )}
              </p>
            </div>
            <div>
              <p className="font-semibold text-ink-300">Why you are asked</p>
              <ul className="mt-0.5 list-disc space-y-0.5 pl-4 text-ink-300">
                {reasons.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            </div>
            {news.length > 0 && (
              <details>
                <summary className="cursor-pointer font-semibold text-ink-300 hover:text-ink-100">What changed</summary>
                <ul className="mt-1 space-y-0.5 text-ink-300">
                  {news.map((line) => (
                    <li key={line} className="border-l-2 border-ink-700 pl-2">{line}</li>
                  ))}
                </ul>
              </details>
            )}
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy} onClick={() => act({ action: "approve", id })} className={`${SMALL} gm-btn-primary`}>Approve</button>
              <button type="button" disabled={busy} onClick={() => act({ action: "decline", id })} className={`${SMALL} gm-btn-danger`}>Decline</button>
              <button
                type="button" disabled={busy} className={`${SMALL} gm-btn-quiet`}
                onClick={() => act({ action: "block", id: addedBy.id, name: addedBy.name }, `Stop taking mods from ${addedBy.name}? You can allow it again below.`)}
              >
                <UserX aria-hidden strokeWidth={1.75} /> Block {addedBy.name}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}

function ModLine({ mod, depth, library, isOwner, canUndo, busy, act }: {
  mod: LibraryMod; depth: number; library: readonly LibraryMod[]; /** GameMaster's owner can say what it goes on top of. */ isOwner: boolean; canUndo: boolean; busy: boolean; act: Act;
}) {
  const [version] = mod.versions;
  const { kind, text } = kindIn(mod, library);
  return (
    <li className="border-t border-ink-800 py-2 first:border-t-0" style={{ paddingLeft: depth * 20 }}>
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13.5px] font-semibold text-ink-100">{mod.name}</p>
          {kind === "sub" && <KindLine kind={kind} text={text} />}
          <p className="text-[11.5px] text-ink-400">
            Version of {day(dateOf(version))}
            {version.addedBy && `, added by ${version.addedBy}`}
          </p>
        </div>
        {version.waitingFor ? (
          <span
            className="gm-tag bg-sky-950 text-sky-200"
            title={mod.own ? "Your server asked for this copy. Drop the mod's newest version here to use everyone's again." : version.waitingFor.join(" ")}
          >
            Only on your server
          </span>
        ) : mod.outdated ? (
          <span className="gm-tag bg-yellow-950 text-yellow-200">
            <RefreshCw aria-hidden className="h-3 w-3" strokeWidth={2} /> Update of {day(mod.steam!.updated)}
          </span>
        ) : !version.focuses?.whole ? (
          <span className="gm-tag bg-yellow-950 text-yellow-200" title="Drop the mod here once more to add them.">Focus trees missing</span>
        ) : (
          <span className="gm-tag bg-emerald-950 text-emerald-200">Up to date</span>
        )}
        {canUndo && (
          <button
            type="button" disabled={busy} title="Take the last update back, for every server" className={`${SMALL} gm-btn-quiet`}
            onClick={() => act({ action: "undo", key: mod.key }, `Take back the last update of ${mod.name} for every server?`)}
          >
            <Undo2 aria-hidden strokeWidth={1.75} /> Undo
          </button>
        )}
      </div>
      {(version.news || isOwner) && (
        <details className="mt-1">
          <summary className="cursor-pointer text-xs font-semibold text-ink-400 hover:text-ink-100">{isOwner ? "Details" : "What its last update changed"}</summary>
          {version.news && (
            <ul className="mt-1 space-y-0.5 text-xs text-ink-300">
              {version.news.map((line) => (
                <li key={line} className="border-l-2 border-ink-700 pl-2">{line}</li>
              ))}
            </ul>
          )}
          {isOwner && (
            <label className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-ink-400">
              Goes on top of
              <ParentSelect
                own={mod.key} value={mod.parent} library={library} disabled={busy} kinds label={`What ${mod.name} goes on top of`}
                onChoose={(parent) => act({ action: "parent", key: mod.key, parent })}
              />
            </label>
          )}
        </details>
      )}
    </li>
  );
}

export default function ModsApp({ start }: { start: LibraryView }) {
  const builtIn = useBuiltInMaps();
  /** The library as it was read last, also before React has drawn it. */
  const latest = useRef(start);
  const updates = useModUpdates(
    start,
    (next) => {
      latest.current = next;
    },
    // The maps made from what was just sent.
    (keys, library, readAgain) => {
      const { maps, modes, mayMake } = latest.current;
      const old = [...modes.filter((mode) => needsMap(mode) && usesAny(mode.map, keys)).map(modeJob), ...maps.filter(({ map, state }) => state === "old" && usesAny(map, keys)).map(jobOf)];
      if (mayMake) builtIn.update(old, library, readAgain);
    },
  );
  const { view, entries, drop, refresh } = updates;
  const busy = updates.busy || builtIn.work !== null;
  /** Only the owner has a choice. */
  const [kind, setKind] = useState<UploadKind>("mods");
  const [over, setOver] = useState(false);
  const [acting, setActing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const act: Act = (action, question) => {
    if (question && !window.confirm(question)) return;
    setActing(true);
    setProblem(null);
    void askAsOwner(action)
      .then(refresh)
      .catch((reason: unknown) => setProblem(reason instanceof Error ? reason.message : String(reason)))
      .finally(() => setActing(false));
  };

  const dropped = useEffectEvent((event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    if (!busy && event.dataTransfer) drop(event.dataTransfer.items, kind);
  });
  useEffect(() => {
    const dragged = (event: DragEvent) => {
      event.preventDefault();
      if (event.dataTransfer?.types.includes("Files")) setOver(true);
    };
    const left = (event: DragEvent) => {
      if (!event.relatedTarget) setOver(false);
    };
    const onDrop = (event: DragEvent) => dropped(event);
    window.addEventListener("dragover", dragged);
    window.addEventListener("dragleave", left);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragover", dragged);
      window.removeEventListener("dragleave", left);
      window.removeEventListener("drop", onDrop);
    };
  }, []);

  const outdated = view.mods.filter((mod) => mod.outdated);
  const lacking = view.mods.filter((mod) => !mod.isGame && !mod.outdated && !mod.versions[0].focuses?.whole);
  const mods = inGroups(view.mods);
  const game = view.mods.find((mod) => mod.isGame);
  const isOwner = view.owner !== undefined;
  const isStart = entries.length === 0;
  const isGame = isOwner && !isStart && entries.every(({ key }) => key === "game");
  const lines = (list: readonly ListedMod[]) => (
    <ul>
      {list.map(({ mod, depth }) => (
        <ModLine key={mod.key} mod={mod} depth={depth} library={view.mods} isOwner={isOwner} canUndo={view.owner?.undoable.includes(mod.key) ?? false} busy={busy || acting} act={act} />
      ))}
    </ul>
  );
  return (
    <div className="min-h-screen w-full text-ink-100">
      <SiteHeader page="mods" title="Mods" subtitle="Update them once, for every server" />
      <main className="mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)] items-start gap-4 px-4 py-6 sm:px-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <div className="space-y-4">
          <SectionCard
            icon={isGame ? Gamepad2 : FolderDown} title={isStart ? (isOwner ? "What do you want to update?" : "Update your mods") : isGame ? "Updating the game" : "Updating your mods"}
            subtitle={isStart && isOwner ? "Pick one, then follow the three steps." : isGame ? undefined : "GameMaster opens only the mods that have an update, shows you what changed, and sends only that."}
          >
            {isStart && isOwner && (
              <div role="radiogroup" aria-label="What do you want to update?" className="mb-4 grid gap-2 sm:grid-cols-2">
                <ChoiceCard icon={FolderDown} title="Mods" text="All your mods in one go. GameMaster finds the ones with an update." active={kind === "mods"} disabled={busy} onClick={() => setKind("mods")} />
                <ChoiceCard
                  icon={Gamepad2} title="Hearts of Iron IV" active={kind === "game"} disabled={busy} onClick={() => setKind("game")}
                  text={game && !game.versions[0].focuses?.whole ? <span className="text-yellow-200">Needed: its focus trees are missing.</span> : "The game itself, after a new patch or DLC. Only you see this."}
                />
              </div>
            )}
            <ModUpdatesPanel updates={updates} kind={kind} makingMaps={builtIn.work !== null} />
          </SectionCard>
          <GameModes view={view} builtIn={builtIn} busy={busy || acting} refresh={refresh} onMove={(key, branch) => act({ action: "mode", key, branch })} />
          <BuiltInMaps view={view} builtIn={builtIn} busy={busy || acting} refresh={refresh} />
          {problem && (
            <Note tone="warning" icon={ShieldQuestion}>
              <p>{problem}</p>
            </Note>
          )}
          {view.owner && <Requests owner={view.owner} busy={busy || acting} act={act} />}
          {view.owner && view.owner.blocked.length > 0 && (
            <SectionCard icon={UserX} title="Blocked from adding mods">
              <ul className="space-y-1.5 text-[13px]">
                {view.owner.blocked.map(({ id, name, at }) => (
                  <li key={id} className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate">
                      {name} <span className="text-ink-400">since {day(at)}</span>
                    </span>
                    <button type="button" disabled={busy || acting} onClick={() => act({ action: "unblock", id, name })} className={`${SMALL} gm-btn-secondary`}>Allow again</button>
                  </li>
                ))}
              </ul>
            </SectionCard>
          )}
        </div>
        <SectionCard
          icon={Library} title="What every server uses now"
          subtitle={
            outdated.length > 0 ? `${count(outdated.length, "mod has", "mods have")} an update on Steam`
              : lacking.length > 0 ? `${count(lacking.length, "mod lacks its", "mods lack their")} focus trees. Drop your mods folder once to add them.` : "Everything is up to date"
          }
        >
          <div id="library" className="space-y-5">
            {mods.main.length > 0 && (
              <div>
                <KindHeading kind="main" note={mods.main.some(({ depth }) => depth > 0) ? "Sub-mods stand under the mod they are made for: they change it or add to it, and only work together with it." : undefined} />
                {lines(mods.main)}
              </div>
            )}
            {mods.addon.length > 0 && (
              <div>
                <KindHeading kind="addon" />
                {lines(mods.addon)}
              </div>
            )}
          </div>
          {game && (
            <p className="mt-2 border-t border-ink-800 pt-2.5 text-xs text-ink-400">
              All of them on {game.name}, version of {day(dateOf(game.versions[0]))}, with every DLC. Reservations and custom maps stay as they are.
            </p>
          )}
        </SectionCard>
      </main>
      {over && (
        <div className="pointer-events-none fixed inset-0 z-[6100] grid place-items-center bg-ink-950/85 p-6">
          <div aria-hidden className="absolute inset-4 border-2 border-dashed border-brand-400" />
          <div className="text-center">
            <p className="gm-title text-[clamp(36px,6vw,64px)]">{busy ? "One thing at a time" : "Let go of the folder"}</p>
            <p className="mt-3 text-ink-300">{busy ? "Something is still being worked on. Try again when it is done." : kind === "game" ? "The game's folder, Hearts of Iron IV." : "The whole folder 394360, or a single mod's folder."}</p>
          </div>
        </div>
      )}
    </div>
  );
}
