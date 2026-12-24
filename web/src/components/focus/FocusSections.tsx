/* eslint-disable @next/next/no-img-element -- small game pictures, already WebP */
import { ArrowLeft, ArrowRight, ChevronDown } from "lucide-react";
import { useMemo, useState, type CSSProperties } from "react";
import { IDEOLOGIES, ideologiesOf, mainPiece, sameSection, SECTION_NAMES, shownPaths, type Section } from "@/lib/focusTrees/sections";
import type { FocusEntry, FocusPart, FocusTree } from "@/lib/focusTrees/types";
import { EMBLEMS, PANEL } from "./look";

interface FocusSectionsProps {
  tree: FocusTree;
  chosen: Section | null;
  iconOf: (focus: FocusEntry) => string | null;
  onChoose: (section: Section | null) => void;
  /** The details lie over it on a narrow window. */
  covered: boolean;
}

const BUTTON = "hover:brightness-125 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#ffbd00]";
const ideologyNames = new Map(IDEOLOGIES.map(({ family, name }) => [family, name]));

const Emblem = ({ of }: { of: keyof typeof EMBLEMS }) => <img src={EMBLEMS[of]} alt="" className={`size-7 shrink-0 object-contain ${of === "undecided" ? "opacity-75" : ""}`} />;

/** Folds or unfolds what is below a line of the list. */
function Fold({ name, open, onClick, className = "" }: { name: string; open: boolean; onClick: () => void; className?: string }) {
  return (
    <button type="button" aria-expanded={open} aria-label={`Paths inside ${name}`} title={open ? "Fold" : "Unfold"} onClick={onClick} className={`flex shrink-0 items-center justify-center text-[#ffb35c] ${BUTTON} ${className}`}>
      <ChevronDown aria-hidden strokeWidth={2.5} className={`size-4 transition-transform duration-150 motion-reduce:transition-none ${open ? "" : "-rotate-90"}`} />
    </button>
  );
}

interface PathsProps {
  part: FocusPart;
  chosen: Section | null;
  unfolded: ReadonlySet<number>;
  onFold: (path: number) => void;
  onToggle: (section: Section) => void;
}

/** The paths of a section: below its name, or in a row of their own on a
 * phone. Those inside another wait until it is unfolded. */
function Paths({ part, chosen, unfolded, onFold, onToggle }: PathsProps) {
  const kinds = ideologiesOf(part);
  return (
    <div role="group" aria-label={`Paths of ${SECTION_NAMES[part.kind]}`} className="flex gap-1 max-sm:items-center sm:flex-col sm:gap-0 sm:p-1.5">
      {kinds.length > 1 && (
        <div role="group" aria-label="By ideology" className="flex shrink-0 gap-1 sm:mb-1.5 sm:grid sm:grid-cols-[auto_auto] sm:border-b sm:border-white/12 sm:pb-1.5">
          {kinds.map(({ family, name }) => {
            const on = chosen?.kind === part.kind && chosen.ideology === family;
            return (
              <button
                key={family}
                type="button"
                aria-pressed={on}
                onClick={() => onToggle({ kind: part.kind, ideology: family })}
                className={`flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap px-2 text-left text-[13px] max-sm:bg-[#26221f] sm:h-9 sm:px-1 ${on ? "bg-white/12 text-[#ffbd00]" : "text-[#e6dfd0]"} ${BUTTON}`}
              >
                <Emblem of={family} />
                {name}
              </button>
            );
          })}
        </div>
      )}
      {shownPaths(part.paths, unfolded).map(({ index, holds }) => {
        const { name, ideology, level, focuses } = part.paths[index];
        const on = chosen?.kind === part.kind && chosen.path === index;
        const side = ideology && ideologyNames.get(ideology);
        return (
          <div key={index} className={`flex shrink-0 items-stretch max-sm:bg-[#26221f] sm:w-full sm:pl-[calc(var(--level)*0.875rem)] ${on ? "bg-white/12 text-[#ffbd00]" : "text-[#e6dfd0]"}`} style={{ "--level": Math.min(level, 5) } as CSSProperties}>
            <button
              type="button"
              aria-pressed={on}
              title={[name, side ?? (part.kind === "politics" && "Ideology not decided yet, or not clear"), `${focuses.length} focuses`].filter(Boolean).join("\n")}
              onClick={() => onToggle({ kind: part.kind, path: index })}
              className={`flex h-10 min-w-0 flex-1 items-center gap-1.5 px-2 text-left text-[13px] leading-tight sm:h-auto sm:min-h-8 sm:px-1 sm:py-0.5 ${BUTTON}`}
            >
              {part.kind === "politics" && <Emblem of={ideology ?? "undecided"} />}
              <span className="max-sm:whitespace-nowrap sm:min-w-0 sm:flex-1">{name}</span>
              {side && <span className="sr-only">, {side}</span>}
              <span aria-hidden className="text-[12px] text-[#b0a999]">{focuses.length}</span>
            </button>
            {holds ? <Fold name={name} open={unfolded.has(index)} onClick={() => onFold(index)} className="w-10 sm:w-6" /> : <span className="w-6 max-sm:hidden" />}
          </div>
        );
      })}
    </div>
  );
}

const NONE: ReadonlySet<number> = new Set();

/** The trees within the tree, next to the edge: Politics with its paths,
 * Economy, Army … One at a time; the same button again shows all. */
export default function FocusSections({ tree, chosen, iconOf, onChoose, covered }: FocusSectionsProps) {
  const [open, setOpen] = useState(true);
  /** The unfolded section, and which of its paths are. */
  const [unfolded, setUnfolded] = useState<{ kind: FocusPart["kind"]; paths: ReadonlySet<number> } | null>(null);
  const { focuses, parts } = tree;
  const tops = useMemo(() => new Map(parts.map((part) => [part.kind, mainPiece(focuses, part.focuses)?.top])), [focuses, parts]);
  const pathsIn = (kind: FocusPart["kind"]) => (unfolded?.kind === kind ? unfolded.paths : NONE);
  const fold = (kind: FocusPart["kind"], path: number) => {
    const next = new Set(pathsIn(kind));
    if (!next.delete(path)) next.add(path);
    setUnfolded({ kind, paths: next });
  };
  const toggle = (section: Section) => {
    const off = sameSection(section, chosen);
    // What is inside a path is the next thing to look at.
    if (!off && section.path !== undefined) setUnfolded({ kind: section.kind, paths: new Set([...pathsIn(section.kind), section.path]) });
    onChoose(off ? { kind: section.kind } : section);
  };
  const chooseSection = (kind: FocusPart["kind"]) => {
    const off = chosen?.kind === kind;
    setUnfolded(off ? null : { kind, paths: pathsIn(kind) });
    onChoose(off ? null : { kind });
  };
  const paths = (part: FocusPart) => <Paths part={part} chosen={chosen} unfolded={pathsIn(part.kind)} onFold={(path) => fold(part.kind, path)} onToggle={toggle} />;

  if (parts.length < 2) return null;
  const shown = parts.find(({ kind, paths: own }) => kind === unfolded?.kind && own.length > 0);
  return (
    <nav
      aria-label="Sections of the tree"
      className={`absolute z-10 max-w-[calc(100%-2rem)] flex-col gap-1 max-sm:bottom-5 max-sm:left-4 sm:left-5 sm:top-5 sm:max-h-[calc(100%-2.5rem)] sm:w-[248px] ${covered ? "hidden sm:[@media(min-height:500px)]:flex" : "flex"}`}
    >
      {open && shown && <div className="overflow-x-auto [scrollbar-width:none] sm:hidden">{paths(shown)}</div>}
      <div className="flex min-h-0 gap-1 [scrollbar-color:#5b554b_transparent] max-sm:overflow-x-auto max-sm:[scrollbar-width:none] sm:flex-col sm:overflow-y-auto sm:overscroll-contain sm:[scrollbar-width:thin]">
        <button
          type="button"
          aria-expanded={open}
          aria-label={open ? "Hide the sections of the tree" : "Show the sections of the tree"}
          title={open ? "Hide the list" : "Sections of the tree"}
          onClick={() => setOpen((now) => !now)}
          className={`flex h-11 w-9 shrink-0 items-center justify-center text-[#ffb35c] sm:h-8 sm:w-10 ${BUTTON}`}
          style={PANEL}
        >
          {open ? <ArrowLeft aria-hidden strokeWidth={3} className="size-4" /> : <ArrowRight aria-hidden strokeWidth={3} className="size-4" />}
        </button>
        {open &&
          parts.map((part) => {
            const { kind } = part;
            const on = chosen?.kind === kind;
            const top = tops.get(kind);
            const icon = top && iconOf(top);
            const unfoldedHere = unfolded?.kind === kind;
            return (
              <div key={kind} className="shrink-0" style={PANEL}>
                <div className="flex items-stretch">
                  <button
                    type="button"
                    aria-pressed={on}
                    onClick={() => chooseSection(kind)}
                    className={`flex h-11 min-w-0 flex-1 items-center gap-2 px-2 text-left text-[13.5px] font-bold leading-tight sm:text-[14.5px] ${on ? "text-[#ffbd00]" : "text-[#f3ecdc]"} ${BUTTON}`}
                  >
                    <span className="flex w-10 shrink-0 justify-center">{icon && <img src={icon} alt="" className="h-9 max-w-11 object-contain" />}</span>
                    <span className="whitespace-nowrap sm:flex-1">{SECTION_NAMES[kind]}</span>
                    <span aria-hidden className="text-[12px] font-normal text-[#b0a999] max-sm:hidden">{part.focuses.length}</span>
                  </button>
                  {part.paths.length > 0 ? (
                    <Fold name={SECTION_NAMES[kind]} open={unfoldedHere} onClick={() => setUnfolded(unfoldedHere ? null : { kind, paths: NONE })} className="w-9 sm:w-8" />
                  ) : (
                    <span className="w-8 max-sm:hidden" />
                  )}
                </div>
                {unfoldedHere && part.paths.length > 0 && <div className="max-sm:hidden">{paths(part)}</div>}
              </div>
            );
          })}
      </div>
    </nav>
  );
}
