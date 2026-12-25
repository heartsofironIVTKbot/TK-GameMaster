"use client";

/**
 * Custom maps: a big map on the left, blank until there is something to show,
 * and the steps that fill it on the right. The logic is in useMapMaker.ts.
 */

import {
  ChevronRight, CircleAlert, FileUp, Flag, FolderPlus, Gamepad2, Layers, ListChecks, Map as MapIcon, PanelRightOpen, Save, type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useEffectEvent, useState } from "react";
import { BrandMark, MenuButton, PAGE_ICONS, ViewerAvatar } from "@/components/site/SiteMenu";
import { useViewer } from "@/components/site/viewer";
import { useTutorialFacts } from "@/components/tutorial/TutorialProvider";
import { newerMods, type ListedMap } from "@/lib/customMaps/savedMap";
import type { LibraryView } from "@/lib/modLibrary/libraryClient";
import NationPanel from "./NationPanel";
import { MessageStrip, WorkBar } from "./parts";
import SavedMapPanel from "./SavedMapPanel";
import SavedShelf from "./SavedShelf";
import Stage, { type Tool } from "./Stage";
import CheckStep from "./steps/CheckStep";
import FinishStep from "./steps/FinishStep";
import ModsStep from "./steps/ModsStep";
import NationsStep from "./steps/NationsStep";
import SaveStep from "./steps/SaveStep";
import { useMapMaker } from "./useMapMaker";
import { gameDay } from "./words";

type StepId = "save" | "mods" | "nations" | "check" | "finish";

const STEPS: { id: StepId; label: string; icon: LucideIcon; needsMap: boolean }[] = [
  { id: "save", label: "Save game", icon: FileUp, needsMap: false },
  { id: "mods", label: "Mods", icon: Layers, needsMap: false },
  { id: "nations", label: "Nations", icon: Flag, needsMap: true },
  { id: "check", label: "Check", icon: ListChecks, needsMap: true },
  { id: "finish", label: "Finish", icon: Save, needsMap: true },
];
const NONE: ReadonlySet<number> = new Set();

/** Shown while files are dragged over the page: it takes them anywhere. */
function DropOverlay({ busy }: { busy: boolean }) {
  const kinds: { icon: LucideIcon; title: string; text: string }[] = [
    { icon: FileUp, title: "A save game", text: "Ends in .hoi4" },
    { icon: FolderPlus, title: "Your mods", text: "The folder 394360, or one mod" },
    { icon: Gamepad2, title: "The game folder", text: "Hearts of Iron IV" },
  ];
  return (
    <div className="pointer-events-none fixed inset-0 z-[6100] grid place-items-center bg-ink-950/85 p-6">
      <div aria-hidden className="absolute inset-4 border-2 border-dashed border-brand-400" />
      <div className="text-center">
        <p className="gm-title text-[clamp(36px,6vw,64px)]">{busy ? "One thing at a time" : "Let go to add it"}</p>
        {busy ? (
          <p className="mt-3 text-ink-300">Something is still being worked on. Try again when it is done.</p>
        ) : (
          <ul className="mt-7 flex flex-wrap justify-center gap-x-9 gap-y-4 text-left">
            {kinds.map(({ icon: Icon, title, text }) => (
              <li key={title} className="flex items-center gap-3">
                <Icon aria-hidden className="h-6 w-6 text-brand-400" strokeWidth={1.5} />
                <span>
                  <span className="block text-sm font-semibold text-ink-100">{title}</span>
                  <span className="block text-xs text-ink-400">{text}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/** `start`: what the library held when the page opened. */
export default function CustomMapsApp({ start }: { start: LibraryView }) {
  const viewer = useViewer();
  useTutorialFacts({ helpInBar: true });
  const [step, setStep] = useState<StepId>("save");
  const [wantsSave, setWantsSave] = useState(true);
  const [tool, setTool] = useState<Tool>("look");
  const [selected, setSelected] = useState<string | null>(null);
  const [focus, setFocus] = useState<{ tag: string; nonce: number } | null>(null);
  /** A saved map, opened to look at. */
  const [viewing, setViewing] = useState<ListedMap | null>(null);
  const [shelfOpen, setShelfOpen] = useState(false);
  /** Ticked off on the checklist, for the map with this number. */
  const [looked, setLooked] = useState<{ number: number; done: ReadonlySet<number> }>({ number: 0, done: NONE });
  const [over, setOver] = useState(false);
  /** Phones: the panel lies over the map. */
  const [panelOpen, setPanelOpen] = useState(false);

  const maker = useMapMaker(start, (kind) => {
    setViewing(null);
    setSelected(null);
    setStep(kind);
    if (kind === "save") setWantsSave(true);
  });
  const { made, stale, game, save, work, busy, message, name, nations, justSaved, saved } = maker;

  const select = useCallback((tag: string | null, move = false) => {
    setSelected(tag);
    if (!tag) return;
    if (move) setFocus({ tag, nonce: Date.now() });
    setPanelOpen(true);
  }, []);
  const selectOnMap = useCallback((tag: string) => select(tag), [select]);
  const deselect = useCallback(() => setSelected(null), []);
  const show = (map: ListedMap | null) => {
    setViewing(map);
    setSelected(null);
    setFocus(null);
  };
  const goTo = (next: StepId) => {
    setStep(next);
    setSelected(null);
  };
  const make = async () => {
    show(null);
    if (!(await maker.make())) return;
    setTool("look");
    setStep("nations");
  };
  const renew = async (map: ListedMap) => {
    show(null);
    setWantsSave(false);
    if (!(await maker.renew(map))) return;
    setTool("look");
    setStep("finish");
  };

  const done = made && looked.number === made.number ? looked.done : NONE;
  const unchecked = made ? made.map.doubts.length - done.size : 0;
  const index = STEPS.findIndex((entry) => entry.id === step);
  const canSave = name.trim() !== "" && nations.some((nation) => nation.playable);
  const picked = selected && made && !viewing && made.map.nations[selected] ? selected : null;

  // Without a save the map shows the first day, but only when that was asked for.
  const waitsForSave = wantsSave && !save;
  const canMake = !busy && game !== null && !waitsForSave;
  let status = "";
  if (!game) status = "The library needs the game first";
  else if (waitsForSave) status = step === "mods" ? "Pick a save, or switch on the mods to play" : "";
  else if (stale) status = "The map is from before your last change";
  else if (step === "finish" && !justSaved && !name.trim()) status = "It needs a name";
  const makes = !made || stale;

  const next = STEPS[index + 1];
  const nextButton = (primary: boolean) =>
    next && (
      <button type="button" disabled={next.needsMap && !made} onClick={() => goTo(next.id)} className={`gm-btn h-10 ${primary ? "gm-btn-primary" : "gm-btn-secondary px-3"}`}>
        Next: {next.label} <ChevronRight aria-hidden strokeWidth={1.75} />
      </button>
    );
  const makeButton = (primary: boolean) => (
    <button id="read" type="button" disabled={!canMake} onClick={() => void make()} className={`gm-btn h-10 ${primary ? "gm-btn-primary" : "gm-btn-secondary px-3"}`}>
      {made ? "Make it again" : "Make the map"}
    </button>
  );
  let buttons;
  if (step === "save" || step === "mods") {
    buttons = (
      <>
        {step === "save" && makes && nextButton(false)}
        {makes ? makeButton(true) : nextButton(true)}
      </>
    );
  } else if (step === "finish") {
    buttons = justSaved ? (
      <button type="button" onClick={() => goTo("save")} className="gm-btn gm-btn-secondary h-10">
        Make another map
      </button>
    ) : (
      <>
        {stale && makeButton(false)}
        <button type="submit" form="save-map" disabled={busy || !canSave} className="gm-btn gm-btn-primary h-10">
          <Save aria-hidden strokeWidth={1.75} /> Save the map
        </button>
      </>
    );
  } else {
    buttons = (
      <>
        {stale && makeButton(false)}
        {nextButton(true)}
      </>
    );
  }

  // Caught on the window, not on this page: the guided tour lies on top of it,
  // and a file let go there would otherwise be opened by the browser.
  const dropped = useEffectEvent((event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    if (!busy && event.dataTransfer) maker.drop(event.dataTransfer.items);
  });
  useEffect(() => {
    const dragged = (event: DragEvent) => {
      event.preventDefault();
      if (event.dataTransfer?.types.includes("Files")) setOver(true);
    };
    const left = (event: DragEvent) => {
      if (!event.relatedTarget) setOver(false);
    };
    const drop = (event: DragEvent) => dropped(event);
    window.addEventListener("dragover", dragged);
    window.addEventListener("dragleave", left);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragover", dragged);
      window.removeEventListener("dragleave", left);
      window.removeEventListener("drop", drop);
    };
  }, []);
  const PageIcon = PAGE_ICONS.maps;
  const title = viewing ? viewing.name : made ? name.trim() || "New map" : "Custom maps";
  const subtitle = viewing ? "Saved map" : made ? `New map${made.map.date ? `, ${gameDay(made.map.date)}` : ""}` : "Live maps from any mod and save";
  return (
    <div className="relative flex h-dvh w-full flex-col overflow-hidden bg-ink-950 text-sm text-ink-100">
      <header className="relative z-[1100] flex h-14 shrink-0 items-center gap-3 border-b border-ink-800 bg-ink-950 px-3 sm:px-4">
        <Link href="/" aria-label="GameMaster: home">
          <BrandMark size={30} />
        </Link>
        <PageIcon aria-hidden className="hidden h-5 w-5 shrink-0 text-brand-400 sm:block" strokeWidth={1.75} />
        <div className="min-w-0 leading-tight">
          <p className="gm-title truncate text-[24px]">{title}</p>
          <p className="truncate text-xs text-ink-400">{subtitle}</p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          {/* Room for the Help button (it sits here, see useTutorialFacts). */}
          <span aria-hidden className="w-[92px] shrink-0" />
          {viewer?.loggedIn && (
            <Link href="/profile" title="My profile" className="hidden sm:block">
              <ViewerAvatar viewer={viewer} size={32} />
            </Link>
          )}
          <MenuButton current="maps" label={false} />
        </div>
      </header>

      <div className="relative min-h-0 flex-1">
        <div className="absolute inset-y-0 left-0 right-0 lg:right-[420px]">
          <Stage maker={maker} viewing={viewing} selected={viewing ? selected : picked} focus={focus} tool={tool} onTool={setTool} onSelect={selectOnMap} canMake={canMake} onMake={() => void make()}>
            {saved && !work && (
              <SavedShelf saved={saved} open={(!made && !viewing) || shelfOpen} onOpen={made || viewing ? setShelfOpen : null} onPick={show} />
            )}
            <div className="border-t border-ink-800 bg-ink-950 p-2.5 lg:hidden">
              <button type="button" onClick={() => setPanelOpen(true)} className="gm-btn gm-btn-secondary h-10 w-full">
                <PanelRightOpen aria-hidden strokeWidth={1.75} /> {viewing ? "About this map" : "Open the steps"}
              </button>
            </div>
          </Stage>
        </div>

        <aside
          aria-label={viewing ? "Saved map" : "Steps"}
          className={`absolute inset-y-0 right-0 z-[1000] flex w-full flex-col border-l border-ink-800 bg-ink-950 transition-[translate,visibility] duration-300 lg:visible lg:w-[420px] lg:translate-x-0 ${
            panelOpen ? "translate-x-0" : "invisible translate-x-full"
          }`}
        >
          {viewing ? (
            <SavedMapPanel
              key={viewing.id} map={viewing} playable={saved?.playable ?? false} selected={selected} onSelect={select}
              onBack={() => show(null)}
              onRenew={!busy && newerMods(viewing, maker.library) ? () => void renew(viewing) : null}
              onRemoved={async () => {
                await maker.showSaved();
                show(null);
              }}
            />
          ) : (
            <>
              <nav className="flex shrink-0 border-b border-ink-800 px-2" aria-label="Steps" data-tour="maps.steps">
                {STEPS.map(({ id, label, icon: Icon, needsMap }, position) => {
                  const active = id === step;
                  const locked = needsMap && !made;
                  return (
                    <button
                      key={id} type="button" disabled={locked} aria-current={active ? "step" : undefined} onClick={() => goTo(id)}
                      title={locked ? "Make the map first" : undefined} data-tour={`maps.step.${id}`}
                      className={`relative flex h-[54px] flex-1 flex-col items-center justify-center gap-[3px] text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-ink-100 ${
                        active ? "text-ink-100 shadow-[inset_0_-2px_0_var(--color-brand-400)]" : locked ? "cursor-not-allowed text-ink-600" : "text-ink-400 hover:text-ink-100"
                      }`}
                    >
                      <Icon aria-hidden className={`h-[17px] w-[17px] ${active ? "text-brand-400" : made && position < index ? "text-emerald-300" : ""}`} strokeWidth={1.75} />
                      {label}
                      {id === "check" && unchecked > 0 && (
                        <span className="absolute left-[calc(50%+5px)] top-1.5 min-w-4 rounded-full bg-yellow-300 px-1 text-center text-[10px] font-bold leading-4 text-yellow-950" aria-label={`${unchecked} to look at`}>
                          {unchecked}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>

              <div className="min-h-0 flex-1">
                {picked && made ? (
                  <NationPanel key={`${made.number}:${picked}`} maker={maker} made={made} tag={picked} onBack={deselect} />
                ) : step === "nations" && made ? (
                  <div className="h-full p-3.5 pb-0">
                    <NationsStep maker={maker} made={made} onSelect={(tag) => select(tag, true)} />
                  </div>
                ) : (
                  <div key={step} className="roster-scroll h-full space-y-3 overflow-y-auto p-3.5">
                    {step === "save" && <SaveStep maker={maker} wantsSave={wantsSave} onWantsSave={setWantsSave} onMods={() => goTo("mods")} />}
                    {step === "mods" && <ModsStep maker={maker} onPicked={() => setWantsSave(false)} />}
                    {step === "check" && made && (
                      <CheckStep maker={maker} made={made} looked={done} onLooked={(next) => setLooked({ number: made.number, done: next })} onSelect={(tag) => select(tag, true)} />
                    )}
                    {step === "finish" && made && (
                      <FinishStep
                        maker={maker} made={made} unchecked={unchecked} onCheck={() => goTo("check")} onMods={() => goTo("mods")}
                        onShowSaved={() => show(saved?.maps.find((map) => map.id === justSaved?.id) ?? null)}
                      />
                    )}
                  </div>
                )}
              </div>

              <footer data-tour="maps.footer" className="shrink-0 space-y-2.5 border-t border-ink-800 px-3.5 py-3">
                {work && <WorkBar work={work} className="lg:hidden" />}
                <div id="status" role="status" className="empty:hidden" data-loading={work !== null || undefined}>
                  {work ? <span className="sr-only">{work.text}</span> : message && <MessageStrip message={message} onClose={() => maker.setMessage(null)} />}
                </div>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => setPanelOpen(false)} className="gm-btn gm-btn-quiet h-10 px-2.5 lg:hidden">
                    <MapIcon aria-hidden strokeWidth={1.75} /> Map
                  </button>
                  <p className={`min-w-0 flex-1 text-xs leading-snug ${game && waitsForSave ? "text-ink-400" : "text-yellow-200"}`}>
                    {status && (
                      <span className="flex items-center gap-1.5">
                        {!(game && waitsForSave) && <CircleAlert aria-hidden className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />} {status}
                      </span>
                    )}
                  </p>
                  {buttons}
                </div>
              </footer>
            </>
          )}
        </aside>
      </div>
      {over && <DropOverlay busy={busy} />}
    </div>
  );
}
