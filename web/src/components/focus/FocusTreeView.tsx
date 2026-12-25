"use client";

/* eslint-disable @next/next/no-img-element -- small game pictures, already WebP */

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useCallback, useDeferredValue, useEffect, useImperativeHandle, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type Ref } from "react";
import { preload } from "react-dom";
import { addUp } from "@/lib/focusTrees/addUp";
import { roomBeside } from "@/lib/focusTrees/beside";
import { drawnPart, lookAt, NO_COVER, sameBox, type Cover, type Size } from "@/lib/focusTrees/camera";
import { dateAfter, firstChoices, spanOf } from "@/lib/focusTrees/compare";
import { boundsOf, boxOf, cornerOf, ICON, linesOf, nextTo, rivalsOf, touches, type Box, type Direction } from "@/lib/focusTrees/layout";
import { Picker } from "@/lib/focusTrees/pick";
import { indexOf, search, withFilters } from "@/lib/focusTrees/search";
import { focusesIn, mainPiece, type Section } from "@/lib/focusTrees/sections";
import { Stage } from "@/lib/focusTrees/stage";
import type { FocusEntry, FocusTree } from "@/lib/focusTrees/types";
import FocusCompare, { useFocusGains, type Side } from "./FocusCompare";
import FocusDetails, { type FocusDetailsHandle } from "./FocusDetails";
import { stateOf } from "./FocusFacts";
import FocusFilters, { FilterIcon } from "./FocusFilters";
import FocusLines from "./FocusLines";
import FocusNode, { focusElementId } from "./FocusNode";
import FocusSections from "./FocusSections";
import FocusTip from "./FocusTip";
import { BAR, CORNERS, FRAME, LOOK, PANEL, SEARCH, TYPEWRITER } from "./look";
import MiniMap, { type MiniMapHandle } from "./MiniMap";
import PickBar from "./PickBar";
import { IconsInTexts } from "./TipText";

interface FocusTreeViewProps {
  tree: FocusTree;
  /** Address of the tree's file; what its focuses add up to is next to it. */
  file: string;
  picture: (name: string) => string;
  nation: string;
  /** Which moment of which mod the tree shows. */
  note: string;
  flagUrl: string;
  /** Goes one step back, as Esc does; false when there is nothing to close. */
  back: Ref<() => boolean>;
  onClose: () => void;
}

/** Straight across, the way there is: for "the closest to" questions. */
const awayFrom = (at: { x: number; y: number }) => (focus: { x: number; y: number }) => Math.hypot(focus.x - at.x, focus.y - at.y);

const middleOf = (focus: { x: number; y: number }) => {
  const { x, y } = cornerOf(focus);
  return { x: x + ICON.x, y: y + 40 };
};
const ARROWS: Record<string, Direction> = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" };
/** On a narrow window the details lie over the lower half (Tailwind's `sm`),
 * otherwise next to their focus. */
const isNarrow = () => window.innerWidth < 640;
const coverIn = (size: Size): Cover => (isNarrow() ? { right: 0, bottom: size.height * 0.56 } : roomBeside(size));
/** What the list of sections takes on the left, in screen pixels. */
const SECTIONS_WIDTH = 256;
/** So many filters have a button of their own in the title bar. */
const QUICK_FILTERS = 10;
const BUTTON = "hover:brightness-125 focus-visible:outline-2 focus-visible:outline-[#ffbd00]";

/** Where the game would open it, or else above the first focuses. A narrow
 * window shows too little around that: there it is a focus that can be
 * started, when one is close. */
function startOf({ opensAt, focuses }: FocusTree): { x: number; y: number } {
  if (opensAt) {
    const away = awayFrom(opensAt);
    const near = isNarrow() ? focuses.filter((focus) => focus.open && away(focus) < 8).sort((a, b) => away(a) - away(b)) : [];
    return near[0] ?? opensAt;
  }
  const top = Math.min(...focuses.map(({ y }) => y));
  const row = focuses.filter(({ y }) => y === top).sort((a, b) => a.x - b.x);
  return row[Math.floor((row.length - 1) / 2)] ?? { x: 0, y: 0 };
}

export default function FocusTreeView({ tree, file, picture, nation, note, flagUrl, back, onClose }: FocusTreeViewProps) {
  const { focuses, plates } = tree;
  const textIcons = useMemo(() => ({ ...tree.textIcons, sheet: picture(tree.textIcons.sheet) }), [tree.textIcons, picture]);
  // Here before the first box with icons opens.
  preload(textIcons.sheet, { as: "image", fetchPriority: "low" });
  const byId = useMemo(() => new Map(focuses.map((focus) => [focus.id, focus])), [focuses]);
  const bounds = useMemo(() => boundsOf(focuses), [focuses]);
  const lines = useMemo(() => linesOf(focuses), [focuses]);
  const rivals = useMemo(() => rivalsOf(focuses), [focuses]);
  const leadsTo = useMemo(() => {
    const next = new Map<string, string[]>();
    for (const { from, to } of lines) next.set(from, [...(next.get(from) ?? []), to]);
    return next;
  }, [lines]);
  const isDone = useCallback((id: string) => byId.get(id)?.done === true, [byId]);
  const kindsOf = (focus: FocusEntry) => tree.filterList.filter(({ id }) => focus.filters.includes(id)).map(({ name }) => name);
  const nameOf = useCallback((id: string) => byId.get(id)?.name ?? "A focus of another tree", [byId]);

  const host = useRef<HTMLDivElement | null>(null);
  const world = useRef<HTMLDivElement | null>(null);
  const stage = useRef<Stage | null>(null);
  const miniMap = useRef<MiniMapHandle | null>(null);
  const details = useRef<FocusDetailsHandle | null>(null);
  const [drawn, setDrawn] = useState<Box | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [pointed, setPointed] = useState<string | null>(null);
  /** The tree's other set of icons, on from the start as in the game. */
  const [alternates, setAlternates] = useState(true);
  /** The army tree, one political path … the rest is dimmed. */
  const [section, setSection] = useState<Section | null>(null);
  /** The one focus the Tab key reaches; the arrow keys go on from it. */
  const [active, setActive] = useState<string>(() => {
    const away = awayFrom(startOf(tree));
    return [...focuses].sort((a, b) => away(a) - away(b))[0]?.id ?? "";
  });

  /** The same as `selected`, for what must not start over when it changes. */
  const detailsOf = useRef<string | null>(null);
  /** The focus the search is at. */
  const hitOf = useRef<string | null>(null);
  const showDetails = useCallback((id: string | null) => {
    detailsOf.current = id;
    setSelected(id);
    stage.current?.setCover(id ? coverIn : () => NO_COVER);
  }, []);
  /** Shows a focus in the part the details leave free. */
  const goTo = useCallback(
    (id: string, { zoom, always = true }: { zoom?: number; always?: boolean } = {}) => {
      const [focus, made] = [byId.get(id), stage.current];
      if (!focus || !made) return;
      if (always || !made.sees(boxOf(focus))) made.goTo(middleOf(focus), { zoom });
    },
    [byId],
  );

  useEffect(() => {
    if (!host.current || !world.current) return;
    const made = new Stage(
      host.current,
      world.current,
      bounds,
      (size) => lookAt(middleOf(startOf(tree)), isNarrow() ? 0.8 : 1, size, { x: 0.5, y: 0.2 }),
      (camera, size) => {
        const next = drawnPart(camera, size);
        setDrawn((now) => (sameBox(now, next) ? now : next));
        setPointed(null);
        miniMap.current?.follow(camera, size);
        details.current?.follow(camera, size);
      },
    );
    stage.current = made;
    // Turning a phone may leave outside what someone is looking at.
    made.resized = () => {
      const wanted = hitOf.current ?? detailsOf.current;
      if (wanted) goTo(wanted, { always: false });
    };
    return () => {
      made.destroy();
      stage.current = null;
    };
  }, [tree, bounds, goTo]);

  const firstHit = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const select = useCallback(
    (id: string, always = false) => {
      clearTimeout(firstHit.current);
      showDetails(id);
      hitOf.current = null;
      setActive(id);
      setPointed(null);
      goTo(id, { always });
    },
    [goTo, showDetails],
  );

  // ─── Search and filters ──────────────────────────────────────────────────
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [step, setStep] = useState(0);
  const asked = useDeferredValue(query);
  const words = useMemo(() => indexOf(focuses), [focuses]);
  const inSection = useMemo(() => section && new Set(focusesIn(tree.parts, section).map((at) => focuses[at].id)), [section, tree.parts, focuses]);
  const found = useMemo(() => {
    const [byWords, byFilter] = [search(words, asked), withFilters(focuses, chosen)];
    if (!byWords && !byFilter) return null;
    const all = byWords ?? [...focuses].sort((a, b) => a.x - b.x || a.y - b.y).map(({ id }) => id);
    return all.filter((id) => (!byFilter || byFilter.has(id)) && (!inSection || inSection.has(id)));
  }, [words, asked, focuses, chosen, inSection]);
  const foundIds = useMemo(() => found && new Set(found), [found]);
  const hit = found?.[step] ?? null;
  useEffect(() => {
    hitOf.current = hit;
  }, [hit]);
  const filters = useMemo(() => {
    const counts = new Map<string, number>();
    for (const focus of focuses) for (const id of focus.filters) counts.set(id, (counts.get(id) ?? 0) + 1);
    return tree.filterList.map((filter) => ({ ...filter, count: counts.get(filter.id) ?? 0 }));
  }, [focuses, tree.filterList]);

  // Once the typing stops, show the first one found.
  const hitShown = useRef(false);
  useEffect(() => {
    hitShown.current = false;
    if (!found?.length) return;
    firstHit.current = setTimeout(() => {
      hitShown.current = true;
      goTo(found[0], { always: false });
    }, 350);
    return () => clearTimeout(firstHit.current);
  }, [found, goTo]);
  const stepBy = (by: number) => {
    if (!found?.length) return;
    clearTimeout(firstHit.current);
    // Enter right after typing asks for the first one, not the second.
    const next = hitShown.current || by < 0 ? (step + by + found.length) % found.length : step;
    hitShown.current = true;
    setStep(next);
    setActive(found[next]);
    // Close enough to read.
    goTo(found[next], { zoom: Math.max(stage.current?.camera.zoom ?? 1, 0.75) });
  };
  const showSection = (next: Section | null) => {
    setSection(next);
    folding.current = true;
    setStep(0);
    const main = next && mainPiece(focuses, focusesIn(tree.parts, next));
    // Not under the list of sections, which is above the tree on a phone.
    if (main) stage.current?.show(main.box, middleOf(main.top), isNarrow() ? 0 : SECTIONS_WIDTH);
  };

  // ─── Comparing paths ─────────────────────────────────────────────────────
  const [comparing, setComparing] = useState(false);
  const [sides, setSides] = useState<[Side, Side] | null>(null);
  /** The side whose focuses are being clicked together on the tree. */
  const [picking, setPicking] = useState<number | null>(null);
  /** Clicked, but ruled out by one that is picked. */
  const [clash, setClash] = useState<{ wanted: string; instead: string } | null>(null);
  const [gains, retryGains] = useFocusGains(file, tree.gains, sides !== null);
  const picker = useMemo(() => (typeof gains === "string" ? new Picker(focuses) : new Picker(focuses, gains.order.rivals, gains.order.needs)), [focuses, gains]);
  const compareButton = useRef<HTMLButtonElement | null>(null);
  const changeSide = (at: number, next: Partial<Side>) => setSides((now) => now && [at === 0 ? { ...now[0], ...next } : now[0], at === 1 ? { ...now[1], ...next } : now[1]]);
  const compare = () => {
    const first = firstChoices(tree.parts, section);
    if (!sides) setSides([{ choice: first[0], preferred: [], own: new Set() }, { choice: first[1], preferred: [], own: new Set() }]);
    // Whoever looks at a path by now means that one.
    else if (section?.path !== undefined && ![sides[0].choice, sides[1].choice].includes(first[0])) changeSide(0, { choice: first[0], preferred: [] });
    showDetails(null);
    setFiltersOpen(false);
    setComparing(true);
  };
  const stopComparing = () => {
    setComparing(false);
    // Only there again once the window over it is gone.
    requestAnimationFrame(() => compareButton.current?.focus());
  };
  const pick = (side: number, from: readonly string[]) => {
    changeSide(side, { own: new Set(from) });
    setPicking(side);
    setComparing(false);
    setClash(null);
    requestAnimationFrame(() => toKeyboard(active));
  };
  const own = picking === null ? null : (sides?.[picking].own ?? null);
  const stopPicking = () => {
    // Without a single one there is nothing to show.
    if (picking !== null && own?.size) changeSide(picking, { choice: "own", preferred: [] });
    setPicking(null);
    setClash(null);
    setComparing(true);
  };
  /** With what it needs, or away with all that hangs on it. */
  const togglePick = (id: string, swap = false) => {
    if (picking === null || !own) return;
    setActive(id);
    setClash(null);
    if (own.has(id)) return changeSide(picking, { own: picker.without(id, own) });
    const next = picker.withNeeds([...own, id]);
    const against = [...next].find((one) => !own.has(one) && [...picker.rivalsOf(one)].some((rival) => own.has(rival)));
    if (!against) return changeSide(picking, { own: next });
    const instead = [...picker.rivalsOf(against)].find((rival) => own.has(rival))!;
    if (!swap) return setClash({ wanted: id, instead });
    let left: ReadonlySet<string> = own;
    for (const one of next) if (!own.has(one)) for (const rival of picker.rivalsOf(one)) if (left.has(rival)) left = picker.without(rival, left);
    changeSide(picking, { own: new Set(picker.possible(picker.withNeeds([...left, id]), new Set([id])).focuses) });
  };
  /** Those that can't be had with what is picked. */
  const ruledOut = useMemo(() => own && new Set([...own].flatMap((id) => [...picker.rivalsOf(id)]).filter((id) => !own.has(id))), [own, picker]);
  const pickTime = useMemo(() => {
    if (!own?.size || typeof gains === "string") return null;
    const { days } = addUp(focuses, gains, own);
    const end = dateAfter(gains.start.date, days);
    return `${spanOf(days)}${end ? `, done on ${end}` : ""}`;
  }, [own, gains, focuses]);
  const foundOf = (id: string): boolean | null => {
    if (own) return own.has(id) || (ruledOut?.has(id) ? false : null);
    return foundIds ? foundIds.has(id) : inSection && !inSection.has(id) ? false : null;
  };

  const ask = (text: string) => {
    setQuery(text);
    setStep(0);
  };

  // ─── Keys and pointers ───────────────────────────────────────────────────
  const takesFocus = useRef(false);
  useEffect(() => {
    if (!takesFocus.current) return;
    takesFocus.current = false;
    document.getElementById(focusElementId(active))?.focus({ preventScroll: true });
  }, [active]);

  const onTreeKey = (event: KeyboardEvent) => {
    // The browser's own, such as Ctrl and + for bigger letters.
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    if (event.key === "+" || event.key === "=") stage.current?.zoomBy(1.3);
    else if (event.key === "-") stage.current?.zoomBy(1 / 1.3);
    else {
      const way = ARROWS[event.key];
      const from = byId.get(active);
      if (!way || !from) return;
      event.preventDefault();
      const next = nextTo(focuses, from, way);
      if (!next) return;
      takesFocus.current = true;
      setActive(next.id);
      if (selected) select(next.id);
      else goTo(next.id, { always: false });
    }
  };
  const waiting = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(waiting.current), []);
  /** The list of sections just folded away under the mouse: what is there now
   * was not pointed at. */
  const folding = useRef(false);
  const focusUnder = (target: EventTarget) => (target instanceof Element ? target.closest<HTMLElement>("[data-focus]")?.dataset.focus ?? null : null);
  const onPoint = (event: PointerEvent) => {
    if (event.pointerType !== "mouse") return;
    clearTimeout(waiting.current);
    const id = focusUnder(event.target);
    if (!id || stage.current?.dragging || folding.current) return setPointed(null);
    waiting.current = setTimeout(() => {
      if (!stage.current?.dragging) setPointed(id);
    }, 140);
  };
  const filtersButton = useRef<HTMLButtonElement | null>(null);
  const searchBox = useRef<HTMLInputElement | null>(null);
  /** From result to result: only there while something is looked for. */
  const steps = useRef<HTMLDivElement | null>(null);
  const toKeyboard = (id: string) => document.getElementById(focusElementId(id))?.focus({ preventScroll: true });
  const closeDetails = () => {
    showDetails(null);
    toKeyboard(active);
  };
  /** Esc closes one thing at a time. */
  const goBack = () => {
    if (comparing) stopComparing();
    else if (filtersOpen) {
      setFiltersOpen(false);
      filtersButton.current?.focus();
    } else if (picking !== null) stopPicking();
    else if (selected) closeDetails();
    else if (query || chosen.size) {
      if (steps.current?.contains(document.activeElement)) searchBox.current?.focus();
      ask("");
      setChosen(new Set());
    } else if (section) setSection(null);
    else return false;
    return true;
  };

  useImperativeHandle(back, () => goBack);
  const onKey = (event: KeyboardEvent) => {
    // Otherwise the browser would close the whole window. A key held down is
    // one step, not all of them.
    if (event.key === "Escape" && (event.repeat || goBack())) event.preventDefault();
    else if (event.target === event.currentTarget) onTreeKey(event);
  };
  const choose = (next: ReadonlySet<string>) => {
    setChosen(next);
    setStep(0);
  };
  const iconOf = (focus: FocusEntry) => {
    const name = (alternates && focus.alternate) || focus.icon;
    return name && picture(name);
  };

  const plateOf = (focus: FocusEntry) => {
    const set = plates[focus.plate ?? ""] ?? plates[""];
    const name = set?.[stateOf(focus)] ?? plates[""]?.[stateOf(focus)];
    return name ? picture(name) : null;
  };
  const shown = drawn ? focuses.filter((focus) => focus.id === active || touches(boxOf(focus), drawn)) : [];
  const [open, hovered] = [selected ? byId.get(selected) : undefined, pointed ? byId.get(pointed) : undefined];

  return (
    // Can hold the keyboard, so that a click on nothing doesn't lose it.
    <div tabIndex={-1} className="relative h-full bg-[#1d1a18] text-[#e6dfd0] outline-none" onKeyDown={onKey}>
      <div inert={comparing} className="flex h-full flex-col">
      <header className="relative z-40 flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2 sm:px-5" style={BAR}>
        <img src={flagUrl} alt="" className="h-7 w-[42px] shrink-0 object-cover outline outline-1 outline-black/60 sm:h-8 sm:w-12 lg:-order-2" />
        <div className="min-w-0 flex-1 lg:-order-2">
          <h2 id="focus-window-title" className="truncate text-[21px] leading-tight sm:text-[23px] xl:text-[27px]" style={TYPEWRITER}>
            {nation}
            <span className="hidden sm:inline"> Focus Tree</span>
          </h2>
          <p className="mt-0.5 line-clamp-2 text-xs leading-tight text-[#b9b0a0]">{note}</p>
        </div>
        {tree.alternates && (
          <button type="button" aria-pressed={alternates} aria-label={`${tree.alternates.name}: other icons`} title={`${tree.alternates.name}\nTurn the other icons on or off`} onClick={() => setAlternates((now) => !now)} className={`shrink-0 ${BUTTON}`}>
            <FilterIcon src={tree.alternates.icon && picture(tree.alternates.icon)} on={alternates} />
          </button>
        )}
        <div role="group" aria-label="Show only" className="hidden shrink-0 xl:flex">
          {filters.filter(({ icon }) => icon).slice(0, QUICK_FILTERS).map(({ id, name, icon, count }, index) => (
            <button
              key={id}
              type="button"
              aria-pressed={chosen.has(id)}
              aria-label={name}
              title={`${name} (${count})`}
              onClick={() => {
                const next = new Set(chosen);
                if (!next.delete(id)) next.add(id);
                choose(next);
              }}
              className={`${index > 7 ? "hidden min-[1600px]:block" : index > 3 ? "hidden min-[1440px]:block" : ""} ${BUTTON}`}
            >
              <FilterIcon src={icon && picture(icon)} on={chosen.has(id)} />
            </button>
          ))}
        </div>
        {/* A row of its own until everything fits next to the name. */}
        <div className="order-3 flex w-full items-center gap-2 lg:contents">
          {found && (
            // Next to the name, so that it pushes no button from under the mouse.
            <div ref={steps} className="order-2 flex shrink-0 items-center text-[13px] lg:-order-1">
              <span role="status" className="whitespace-nowrap px-1">
                {found.length === 0 ? "None found" : `${step + 1} of ${found.length}`}
              </span>
              <button type="button" aria-label="The one before" disabled={found.length < 2} onClick={() => stepBy(-1)} className={`flex h-9 w-8 items-center justify-center disabled:opacity-40 ${BUTTON}`}>
                <ChevronLeft aria-hidden className="size-5" />
              </button>
              <button type="button" aria-label="The next one" disabled={found.length < 2} onClick={() => stepBy(1)} className={`flex h-9 w-8 items-center justify-center disabled:opacity-40 ${BUTTON}`}>
                <ChevronRight aria-hidden className="size-5" />
              </button>
            </div>
          )}
          {/* The game's search box is one picture: the magnifier and the field. */}
          <div className="relative h-[39px] min-w-[120px] flex-1 lg:w-[200px] lg:flex-none" style={SEARCH}>
            <input
              ref={searchBox}
              type="text"
              inputMode="search"
              value={query}
              onChange={(event) => ask(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") stepBy(event.shiftKey ? -1 : 1);
                // Whoever is typing means what they typed, not the details.
                if (event.key !== "Escape" || !query) return;
                event.preventDefault();
                event.stopPropagation();
                if (!event.repeat) ask("");
              }}
              placeholder="Type to search"
              aria-label="Search the focuses"
              className="absolute left-[42px] right-7 top-[5px] h-[29px] min-w-0 bg-transparent text-base text-white outline-none placeholder:text-[#9d9586] focus-visible:outline-1 focus-visible:outline-solid focus-visible:outline-offset-1 focus-visible:outline-[#ffbd00] sm:text-sm"
            />
            {query && (
              <button
                type="button"
                aria-label="Clear the search"
                onClick={() => {
                  ask("");
                  // This button goes away, and the keyboard would with it.
                  searchBox.current?.focus();
                }}
                className={`absolute right-0.5 top-1.5 size-7 bg-center bg-no-repeat ${BUTTON}`}
                style={{ backgroundImage: `url("${LOOK.clear}")` }}
              />
            )}
          </div>
          {filters.length > 0 && (
            <button ref={filtersButton} type="button" aria-expanded={filtersOpen} aria-controls="focus-filters" onClick={() => setFiltersOpen((now) => !now)} className={`h-9 whitespace-nowrap px-3 text-[13.5px] font-medium ${chosen.size ? "text-[#ffbd00]" : "text-[#f3ecdc]"} ${BUTTON}`} style={PANEL}>
              Filters{chosen.size > 0 && ` (${chosen.size})`}
            </button>
          )}
          {tree.gains && tree.parts.length > 0 && picking === null && (
            <button ref={compareButton} type="button" onClick={compare} title="Which path gives more, how long it takes and what can go wrong" className={`h-9 whitespace-nowrap px-3 text-[13.5px] font-medium text-[#f3ecdc] ${BUTTON}`} style={PANEL}>
              Compare
            </button>
          )}
          {filtersOpen && <FocusFilters filters={filters} chosen={chosen} picture={picture} onChange={choose} />}
        </div>
        <div className="hidden shrink-0 sm:flex">
          <button type="button" aria-label="Zoom out" title="Zoom out (or turn the mouse wheel)" onClick={() => stage.current?.zoomBy(1 / 1.3)} className={`h-[35px] w-[42px] ${BUTTON}`} style={{ backgroundImage: `url("${LOOK.further}")` }} />
          <button type="button" aria-label="Zoom in" title="Zoom in (or turn the mouse wheel)" onClick={() => stage.current?.zoomBy(1.3)} className={`h-[35px] w-[42px] ${BUTTON}`} style={{ backgroundImage: `url("${LOOK.closer}")` }} />
        </div>
        <button type="button" autoFocus aria-label="Close the focus tree" title="Close" onClick={onClose} className={`size-10 shrink-0 bg-center bg-no-repeat ${BUTTON}`} style={{ backgroundImage: `url("${LOOK.close}")` }} />
      </header>

      <div className="relative min-h-0 flex-1">
        <div aria-hidden className="absolute inset-0" style={FRAME} />
        <div aria-hidden className="absolute inset-3" style={CORNERS} />
        <div
          ref={host}
          role="group"
          aria-label="Focus tree. The arrow keys go from focus to focus, Enter opens one."
          className="absolute inset-3 cursor-grab touch-none overflow-clip data-[dragging]:cursor-grabbing data-[dragging]:[&_button]:cursor-grabbing"
          onPointerOver={onPoint}
          onPointerMove={() => {
            folding.current = false;
          }}
          onPointerLeave={() => {
            clearTimeout(waiting.current);
            setPointed(null);
          }}
          onKeyDown={onTreeKey}
          onClick={(event) => {
            clearTimeout(waiting.current);
            const id = focusUnder(event.target);
            if (picking !== null) {
              if (id && !stage.current?.dragging) togglePick(id);
            } else if (id) select(id);
            else showDetails(null);
            setFiltersOpen(false);
          }}
          onFocus={(event) => {
            // Reached with the Tab key while it is somewhere else.
            const id = focusUnder(event.target);
            if (id && event.target.matches(":focus-visible")) goTo(id, { always: false });
          }}
        >
          <div ref={world} className="absolute left-0 top-0 origin-top-left">
            {drawn && <FocusLines lines={lines} rivals={rivals} drawn={drawn} among={inSection} />}
            {shown.map((focus) => (
              <FocusNode
                key={focus.id}
                focus={focus}
                plate={plateOf(focus)}
                icon={iconOf(focus)}
                overlay={focus.overlay ? picture(focus.overlay) : null}
                found={foundOf(focus.id)}
                selected={focus.id === selected}
                current={focus.id === hit}
                picked={own?.has(focus.id) === true}
                inTabOrder={focus.id === active}
              />
            ))}
          </div>
        </div>
        {hovered && hovered.id !== selected && (
          <IconsInTexts value={textIcons}>
            <FocusTip focus={hovered} kinds={kindsOf(hovered)} nameOf={nameOf} isDone={isDone} />
          </IconsInTexts>
        )}
        <FocusSections tree={tree} chosen={section} iconOf={iconOf} onChoose={showSection} covered={open !== undefined} />
        <MiniMap ref={miniMap} focuses={focuses} tree={bounds} found={own ?? foundIds ?? inSection} onGo={(point) => stage.current?.goTo(point, { jump: true })} />
        {picking !== null && (
          <PickBar
            count={own?.size ?? 0}
            time={pickTime}
            clash={clash && { wanted: nameOf(clash.wanted), instead: nameOf(clash.instead), onSwap: () => togglePick(clash.wanted, true) }}
            onClear={() => changeSide(picking, { own: new Set() })}
            onDone={stopPicking}
          />
        )}
        {open && (
          <IconsInTexts value={textIcons}>
            <FocusDetails ref={details} view={() => stage.current} focus={open} icon={iconOf(open)} kinds={kindsOf(open)} leadsTo={leadsTo.get(open.id) ?? []} nameOf={nameOf} isDone={isDone} onGo={(id) => select(id, true)} onClose={closeDetails} />
          </IconsInTexts>
        )}
      </div>
      </div>
      {comparing && sides && (
        <FocusCompare tree={tree} gains={gains} picker={picker} picture={picture} nation={nation} sides={sides} onChange={changeSide} onPick={pick} onRetry={retryGains} onClose={stopComparing} />
      )}
    </div>
  );
}
