import { ChevronDown, TriangleAlert } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { addUp, type Change, type Gained, type Outcome, type Said } from "@/lib/focusTrees/addUp";
import { amountText, choicesOf, dangersOf, dateAfter, pickedBy, rowsOf, saidOf, spanOf, type Choice, type Row } from "@/lib/focusTrees/compare";
import { Picker, type Fork } from "@/lib/focusTrees/pick";
import { loadFocusGains, TreeIsGone } from "@/lib/focusTrees/source";
import { plainText } from "@/lib/focusTrees/text";
import type { FocusGains, FocusTree } from "@/lib/focusTrees/types";
import { BAR, CORNERS, FRAME, LOOK, PANEL, TYPEWRITER } from "./look";
import { IconsInTexts, TipLines, TipText } from "./TipText";

/** One of the two columns. */
export interface Side {
  choice: Choice;
  /** Where the path splits: the ways the player asked for. */
  preferred: string[];
  /** The focuses the player clicked together. */
  own: ReadonlySet<string>;
}

interface FocusCompareProps {
  tree: FocusTree;
  gains: FocusGains | "loading" | "offline" | "outdated";
  /** Knows what the player can't have together. */
  picker: Picker;
  picture: (name: string) => string;
  nation: string;
  sides: readonly [Side, Side];
  onChange: (side: number, next: Partial<Side>) => void;
  /** Go and click focuses together, beginning with these. */
  onPick: (side: number, from: readonly string[]) => void;
  onRetry: () => void;
  onClose: () => void;
}

const BUTTON = "hover:brightness-125 focus-visible:outline-2 focus-visible:outline-[#ffbd00]";
const LINK = "text-left underline decoration-current/40 underline-offset-2 hover:decoration-current focus-visible:outline-2 focus-visible:outline-[#ffbd00]";
/** The left side, what it is about, and the right side. */
const THREE = "grid grid-cols-[minmax(0,1fr)_minmax(0,1.7fr)_minmax(0,1fr)] sm:grid-cols-[minmax(0,1fr)_minmax(0,24rem)_minmax(0,1fr)]";
/** Strongest next to the middle, on either side. */
const GOLD = ["bg-linear-to-l from-[#ffbd00]/28 to-transparent", "bg-linear-to-r from-[#ffbd00]/28 to-transparent"];
const TWO = "grid gap-x-6 gap-y-3 sm:grid-cols-2";

/** What a tree's focuses add up to, from the file next to it. */
export function useFocusGains(file: string, name: string | undefined, wanted: boolean): [FocusCompareProps["gains"], () => void] {
  const [gains, setGains] = useState<FocusCompareProps["gains"]>("loading");
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!wanted || !name) return;
    let gone = false;
    loadFocusGains(file, name).then(
      (loaded) => !gone && setGains(loaded),
      (error: unknown) => !gone && setGains(error instanceof TreeIsGone ? "outdated" : "offline"),
    );
    return () => {
      gone = true;
    };
  }, [file, name, wanted, tries]);
  const retry = () => {
    setGains("loading");
    setTries((count) => count + 1);
  };
  return [gains, retry];
}

interface FoldProps {
  title: ReactNode;
  open: boolean;
  onToggle: () => void;
  left?: ReactNode;
  right?: ReactNode;
  children: ReactNode;
}

/** A part of the list that opens with an arrow. */
function Fold({ title, open, onToggle, left, right, children }: FoldProps) {
  return (
    <section>
      <h4>
        <button type="button" aria-expanded={open} onClick={onToggle} className={`${THREE} min-h-10 w-full items-center px-2 py-1.5 ${BUTTON}`} style={BAR}>
          <span className="flex items-center gap-2 text-[12.5px] text-[#b0a999]">
            <ChevronDown aria-hidden strokeWidth={2.5} className={`size-4 shrink-0 text-[#ffb35c] transition-transform duration-150 motion-reduce:transition-none ${open ? "" : "-rotate-90"}`} />
            <span className="min-w-0 flex-1 text-right">{left}</span>
          </span>
          <span className="px-2 text-center text-[14.5px] font-bold text-white">{title}</span>
          <span className="text-left text-[12.5px] text-[#b0a999]">{right}</span>
        </button>
      </h4>
      {open && <div className="bg-black/20 px-1 py-1.5 sm:px-2">{children}</div>}
    </section>
  );
}

interface Names {
  gains: FocusGains;
  nameOf: (focus: string) => string;
}

/** One side of a row: for good, and below it what ends by itself. */
function Cell({ change, row, side, compared }: { change: Change | undefined; row: Row; side: number; compared: boolean }) {
  const better = row.better === side;
  const days = [...new Set(change?.from.flatMap((source) => source.days ?? (source.until ? 0 : [])) ?? [])];
  const onlyPassing = change && Math.abs(change.total) < 1e-9 && change.passing !== 0;
  return (
    <span className={`flex flex-col justify-center px-2 py-1 leading-tight ${side === 0 ? "items-end text-right" : "items-start text-left"} ${better ? `font-bold ${GOLD[side]}` : ""}`}>
      {change && !onlyPassing ? <TipText text={amountText(change.total, row.stat)} /> : (compared || change) && <span className="text-[#8f8878]">{onlyPassing ? "" : "–"}</span>}
      {change && change.passing !== 0 && (
        <span className="text-[12px] font-normal text-[#b0a999]">
          <TipText text={amountText(change.passing, row.stat)} /> {days.length === 1 && days[0] > 0 ? `for ${spanOf(days[0])}` : "for a while"}
        </span>
      )}
      {better && <span className="sr-only">, better</span>}
    </span>
  );
}

/** Without days something in the game ends it, such as peace. */
const lastsFor = (days: number | undefined) => (days ? `for ${spanOf(days)}` : "until the game ends it");

/** Where a side's number comes from. */
function Sources({ change, row, gains, nameOf }: { change: Change | undefined; row: Row } & Names) {
  if (!change) return <p className="text-[#8f8878]">Nothing</p>;
  return (
    <ul className="space-y-0.5">
      {change.from.map(({ thing, focus, amount, days, until, lost }, index) => (
        <li key={index}>
          <TipText text={amountText(amount, row.stat)} /> {thing && <TipText text={gains.things[thing].name} />}
          {lost && <span className="text-[#b0a999]"> is gone</span>}
          {focus && <span className="text-[#b0a999]">{thing ? ` (${nameOf(focus)})` : ` ${nameOf(focus)}`}</span>}
          {(days || until) && <span className="text-[#b0a999]">, {lastsFor(days)}</span>}
        </li>
      ))}
    </ul>
  );
}

function Numbers({ rows, compared, ...names }: { rows: readonly Row[]; compared: boolean } & Names) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <ul className="text-[13.5px]">
      {rows.map((row) => (
        <li key={row.at} className="border-b border-white/8 last:border-0">
          <button type="button" aria-expanded={open === row.at} title="Where it comes from" onClick={() => setOpen(open === row.at ? null : row.at)} className={`${THREE} min-h-8 w-full items-stretch hover:bg-white/6 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#ffbd00]`}>
            <Cell change={row.sides[0]} row={row} side={0} compared={compared} />
            <span className="self-center text-balance px-2 py-1 text-center leading-tight text-[#efe9dc]">
              <TipText text={row.stat.name} />
            </span>
            {compared ? <Cell change={row.sides[1]} row={row} side={1} compared /> : <span />}
          </button>
          {open === row.at && (
            <div className={`${compared ? "grid grid-cols-2 gap-4" : ""} bg-black/25 px-2 py-2 text-[12.5px] leading-snug`}>
              {row.sides.map((change, side) => (
                <Sources key={side} change={change} row={row} {...names} />
              ))}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

function Quotes({ said, nameOf }: { said: readonly Said[] } & Pick<Names, "nameOf">) {
  if (said.length === 0) return <p className="text-[#8f8878]">Nothing</p>;
  return (
    <ul className="space-y-2">
      {said.map(({ focus, lines }, index) => (
        <li key={index}>
          <p className="text-[12px] text-[#b0a999]">{nameOf(focus)}</p>
          <TipLines lines={lines} most={14} />
        </li>
      ))}
    </ul>
  );
}

/** The spirits and laws at the end, each with what it does. */
function Spirits({ outcome, gains, nameOf }: { outcome: Outcome } & Names) {
  const one = ({ thing, days, until, focus }: Gained) => {
    const { name, gives } = gains.things[thing];
    const lines = gives.flatMap(([at, value]) => {
      const stat = gains.stats[at];
      return typeof value === "number" ? [{ text: stat.format ? `${stat.name}: ${amountText(value, stat)}` : stat.name, depth: 0 }] : [];
    });
    return (
      <li key={`${thing} ${days ?? ""}`}>
        <details className="group/spirit">
          <summary className="flex cursor-pointer list-none items-start gap-1 focus-visible:outline-2 focus-visible:outline-[#ffbd00] [&::-webkit-details-marker]:hidden">
            <ChevronDown aria-hidden strokeWidth={2.5} className="mt-0.5 size-4 shrink-0 -rotate-90 text-[#ffb35c] group-open/spirit:rotate-0" />
            <span className="font-semibold text-[#ffbd00]">
              <TipText text={name} />
              {(days || until) && <span className="font-normal text-[#b0a999]"> {lastsFor(days)}</span>}
            </span>
          </summary>
          <div className="pb-1 pl-5">
            <p className="text-[12px] text-[#b0a999]">{nameOf(focus)}</p>
            <TipLines lines={lines} />
          </div>
        </details>
      </li>
    );
  };
  return (
    <div className="space-y-2">
      {outcome.gained.length > 0 ? <ul className="space-y-1">{outcome.gained.map(one)}</ul> : <p className="text-[#8f8878]">No new ones</p>}
      {outcome.lost.length > 0 && (
        <p>
          <span className="text-[#b0a999]">No longer there: </span>
          {outcome.lost.map((thing) => plainText(gains.things[thing].name)).join(", ")}
        </p>
      )}
    </div>
  );
}

/** How long a path takes. */
function Time({ outcome, whole, gains, nameOf }: { outcome: Outcome; whole: Outcome } & Names) {
  const { date } = gains.start;
  const [end, last] = [dateAfter(date, outcome.days), dateAfter(date, whole.days)];
  const byThemselves = outcome.focuses.filter(({ days }) => days === 0).map(({ id }) => nameOf(id));
  return (
    <dl className="space-y-1.5">
      <div>
        <dt className="text-[12.5px] text-[#b0a999]">To finish this path</dt>
        <dd>
          <span className="text-[18px] font-bold leading-tight text-white sm:text-[20px]">{spanOf(outcome.days)}</span>
          <span className="block text-[12.5px] leading-snug text-[#d8cfbd]">
            {outcome.focuses.length} focuses, {outcome.days.toLocaleString("en")} days{end && <>, done on {end}</>}
          </span>
        </dd>
      </div>
      <div>
        <dt className="text-[12.5px] text-[#b0a999]">To finish the whole tree this way</dt>
        <dd className="leading-snug">
          <span className="font-bold text-white">{spanOf(whole.days)}</span>
          <span className="block text-[12.5px] text-[#d8cfbd]">
            {whole.focuses.length} focuses{last && <>, done on {last}</>}
          </span>
        </dd>
      </div>
      {byThemselves.length > 0 && (
        <p className="text-[12.5px] leading-snug text-[#d8cfbd]">Nobody picks these, they come through an event or another country: {byThemselves.join(", ")}</p>
      )}
      {outcome.waits.map(({ focus, days, date: opens }) => (
        <p key={focus} className="text-[12.5px] leading-snug text-[#d8cfbd]">
          Waits {spanOf(days)}: {nameOf(focus)} opens after {dateAfter(opens, 0)}
        </p>
      ))}
    </dl>
  );
}

function Dangers({ outcome, nameOf }: { outcome: Outcome } & Pick<Names, "nameOf">) {
  const lines = dangersOf(outcome);
  if (lines.length === 0 && outcome.late.length === 0) return <p className="text-[13px] text-[#8fd198]">No civil war, lost land or other danger found</p>;
  return (
    <ul className="space-y-1.5">
      {lines.map(({ text, grave, from }) => (
        <li key={text} className="flex gap-1.5 leading-snug">
          <TriangleAlert aria-hidden className={`mt-0.5 size-4 shrink-0 ${grave ? "text-[#ff6b5c]" : "text-[#ffbd00]"}`} />
          <span className="min-w-0">
            <span className={grave ? "font-bold text-[#ff8a7d]" : "text-[#ffd35c]"}>{text}</span>
            <span className="block text-[12.5px] text-[#b0a999]">
              {from.map(({ focus, through }) => (through ? `${nameOf(focus)}, through “${through}”` : nameOf(focus))).join("; ")}
            </span>
          </span>
        </li>
      ))}
      {outcome.late.map(({ focus, date }) => (
        <li key={focus} className="flex gap-1.5 leading-snug">
          <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-[#ffbd00]" />
          <span className="text-[#ffd35c]">
            Too late for {nameOf(focus)}: it has to begin before {dateAfter(date, 0)}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** The choices inside a path, each of which can be made the other way. */
function Forks({ forks, nameOf, onTake }: { forks: readonly Fork[]; onTake: (id: string, instead: string) => void } & Pick<Names, "nameOf">) {
  const [open, setOpen] = useState(forks.length < 4);
  return (
    <div className="text-[13px] leading-snug">
      <button type="button" aria-expanded={open} onClick={() => setOpen((now) => !now)} className={`flex items-center gap-1 text-[#d8cfbd] ${BUTTON}`}>
        <ChevronDown aria-hidden strokeWidth={2.5} className={`size-4 text-[#ffb35c] ${open ? "" : "-rotate-90"}`} />
        {forks.length === 1 ? "One choice on the way" : `${forks.length} choices on the way`}
      </button>
      {open && (
        <ul className="mt-1 space-y-1 pl-5">
          {forks.map(({ chosen, instead }) => (
            <li key={chosen}>
              <span className="font-semibold text-white">{nameOf(chosen)}</span>
              {instead.map((id) => (
                <span key={id} className="text-[#b0a999]">
                  {" or "}
                  <button type="button" title="Take this one instead" onClick={() => onTake(id, chosen)} className={`text-[#ffbd00] ${LINK}`}>
                    {nameOf(id)}
                  </button>
                </span>
              ))}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const LETTERS = ["left", "right"];

/** Two paths next to each other: how long they take, what can go wrong, and
 * every number they change. Over the whole focus window. */
export default function FocusCompare({ tree, gains, picker, picture, nation, sides, onChange, onPick, onRetry, onClose }: FocusCompareProps) {
  const { focuses, parts } = tree;
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set(["headlines"]));
  const [all, setAll] = useState(false);
  const groups = useMemo(() => choicesOf(parts), [parts]);
  const known = typeof gains === "string" ? null : gains;
  // One game goes one way: not a communist and a fascist path after another.
  const strict = useMemo(() => (known ? new Picker(focuses, [...known.order.rivals, ...known.order.sides], known.order.needs) : picker), [known, focuses, picker]);
  const picked = useMemo(
    () => sides.map(({ choice, own, preferred }) => pickedBy(choice, own, preferred, { parts, focuses }, choice === "own" ? picker : strict)),
    [sides, parts, focuses, picker, strict],
  );
  const results = useMemo(() => {
    if (!known) return null;
    const outcomes = picked.map((one) => addUp(focuses, known, one.focuses));
    const wholes = picked.map((one) => addUp(focuses, known, strict.everythingWith(new Set(one.focuses)).focuses));
    return { outcomes, wholes };
  }, [known, picked, focuses, strict]);
  const textIcons = useMemo(() => known && { ...known.textIcons, sheet: picture(known.textIcons.sheet) }, [known, picture]);

  const compared = sides[1].choice !== "";
  const nameOf = (id: string) => picker.get(id)?.name ?? "Another focus";
  const nameOfSide = ({ choice }: Side) => (choice === "own" ? "My own focuses" : (groups.flatMap(({ choices }) => choices).find(({ value }) => value === choice)?.name ?? ""));
  const toggle = (id: string) => {
    const next = new Set(open);
    if (!next.delete(id)) next.add(id);
    setOpen(next);
  };

  const picks = (side: number) => (
    <div className="space-y-1.5">
      <select
        aria-label={`Path on the ${LETTERS[side]}`}
        value={sides[side].choice}
        onChange={(event) => {
          const choice = event.target.value as Choice;
          if (choice === "own" && sides[side].own.size === 0) onPick(side, []);
          else onChange(side, { choice, preferred: [] });
        }}
        className="h-11 w-full truncate border border-black/70 bg-[#26221f] px-2 text-base font-bold text-[#ffbd00] focus-visible:outline-2 focus-visible:outline-[#ffbd00] sm:text-[15px] [&_optgroup]:bg-[#26221f] [&_optgroup]:text-[#b0a999] [&_option]:bg-[#26221f] [&_option]:font-normal [&_option]:text-[#f3ecdc]"
      >
        {side === 1 && <option value="">Nothing to compare with</option>}
        <option value="own">My own focuses{sides[side].own.size > 0 ? ` (${sides[side].own.size})` : "…"}</option>
        {groups.map(({ name, choices }) => (
          <optgroup key={name} label={name}>
            {choices.map(({ value, name: path, level }) => (
              <option key={value} value={value}>
                {" ".repeat(Math.min(level, 5)) + path}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      {sides[side].choice !== "" && (
        <button type="button" onClick={() => onPick(side, picked[side].focuses)} className={`text-[13px] text-[#d8cfbd] ${LINK}`}>
          {sides[side].choice === "own" ? "Change my focuses" : "Change it focus by focus"}
        </button>
      )}
    </div>
  );

  const body = () => {
    if (!known || !results) {
      return (
        <div className="mx-auto mt-8 max-w-sm text-center text-sm">
          <p role="status">
            {gains === "outdated"
              ? "GameMaster was updated since you opened this page. Reload it to compare paths."
              : gains === "offline"
                ? "The numbers didn't load. Check your connection and try again."
                : "Adding everything up…"}
          </p>
          {gains !== "loading" && (
            <button type="button" className="gm-btn gm-btn-primary mt-3 h-9 px-4" onClick={() => (gains === "outdated" ? window.location.reload() : onRetry())}>
              {gains === "outdated" ? "Reload the page" : "Try again"}
            </button>
          )}
        </div>
      );
    }
    const { wholes } = results;
    const outcomes = compared ? results.outcomes : results.outcomes.slice(0, 1);
    const names = { gains: known, nameOf };
    const rows = rowsOf(known.stats, outcomes);
    const kept = (list: readonly Row[]) => (all || !compared ? list : list.filter(({ same }) => !same));
    const said = saidOf(outcomes, all);
    const unsure = outcomes.map((outcome, side) => outcome.said.filter(({ maybe, focus }) => maybe && (all || !compared || !outcomes[1 - side].focuses.some(({ id }) => id === focus))));
    const wins = (list: readonly Row[], side: number) => list.filter(({ better }) => better === side).length;
    const winsText = (list: readonly Row[], side: number) => (compared && wins(list, side) > 0 ? `${wins(list, side)} better` : "");
    /** Two columns; on a phone one below the other, each with its name. */
    const both = (content: (side: number) => ReactNode) => (
      <div className={`${compared ? TWO : ""} px-1 py-1 text-[13px] leading-snug`}>
        {outcomes.map((_, side) => (
          <div key={side} className="min-w-0">
            {compared && <p className="mb-1 border-b border-white/15 pb-0.5 font-bold text-white sm:sr-only">{nameOfSide(sides[side])}</p>}
            {content(side)}
          </div>
        ))}
      </div>
    );
    return (
      <>
        <div className={`${TWO} mt-3 text-[13.5px]`}>
          {outcomes.map((outcome, side) => (
            <div key={side} className="min-w-0 space-y-3 bg-black/25 p-3">
              {compared && <p className="border-b border-white/15 pb-1 font-bold text-[#ffbd00] sm:hidden">{nameOfSide(sides[side])}</p>}
              <Time outcome={outcome} whole={wholes[side]} {...names} />
              <div>
                <h3 className="mb-1 text-[12.5px] text-[#b0a999]">Dangers</h3>
                <Dangers outcome={outcome} nameOf={nameOf} />
              </div>
              {picked[side].forks.length > 0 && (
                <Forks
                  key={sides[side].choice}
                  forks={picked[side].forks}
                  nameOf={nameOf}
                  onTake={(id, instead) => onChange(side, { preferred: [...sides[side].preferred.filter((one) => one !== instead && one !== id), id] })}
                />
              )}
            </div>
          ))}
        </div>
        {compared && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-1 text-[13px] text-[#d8cfbd]">
            <p>
              <span className="mr-1.5 bg-[#ffbd00]/28 px-1.5 py-0.5 font-bold text-white">Gold</span>
              is the better side. Click a line to see what it comes from.
            </p>
            <label className="flex cursor-pointer items-center gap-2 py-1">
              <input type="checkbox" checked={all} onChange={(event) => setAll(event.target.checked)} className="size-4 accent-[#ffbd00]" />
              Also show what is the same on both sides
            </label>
          </div>
        )}
        <div className="relative mt-2 space-y-1.5">
          {compared && (
            // Stays in sight, however far down someone reads.
            <div aria-hidden className={`${THREE} sticky top-0 z-10 items-center bg-[#1d1a18] px-1 py-1.5 text-[12.5px] font-bold leading-tight text-[#ffbd00] sm:px-2 sm:text-[14px]`}>
              <span className="text-right">{nameOfSide(sides[0])}</span>
              <span className="text-center font-normal text-[#b0a999]">or</span>
              <span>{nameOfSide(sides[1])}</span>
            </div>
          )}
          <Fold title="The most important" open={open.has("headlines")} onToggle={() => toggle("headlines")} left={winsText(rows.headlines, 0)} right={winsText(rows.headlines, 1)}>
            {rows.headlines.length > 0 ? <Numbers rows={rows.headlines} compared={compared} {...names} /> : <p className="p-2 text-center text-[13px] text-[#b0a999]">Nothing of this changes.</p>}
          </Fold>
          {rows.groups.map(({ group, name, rows: list }) =>
            kept(list).length > 0 ? (
              <Fold key={group} title={`${name} (${kept(list).length})`} open={open.has(group)} onToggle={() => toggle(group)} left={winsText(list, 0)} right={winsText(list, 1)}>
                <Numbers rows={kept(list)} compared={compared} {...names} />
              </Fold>
            ) : null,
          )}
          <Fold title="Spirits and laws at the end" open={open.has("spirits")} onToggle={() => toggle("spirits")}>
            {both((side) => (
              <Spirits outcome={outcomes[side]} {...names} />
            ))}
          </Fold>
          {said.map(({ group, name, sides: lists }) => (
            <Fold key={group} title={name} open={open.has(`say ${group}`)} onToggle={() => toggle(`say ${group}`)} left={lists[0].length || ""} right={lists[1]?.length || ""}>
              {both((side) => (
                <Quotes said={lists[side]} nameOf={nameOf} />
              ))}
            </Fold>
          ))}
          {unsure.some(({ length }) => length > 0) && (
            <Fold title="Depends on your game" open={open.has("unsure")} onToggle={() => toggle("unsure")} left={unsure[0].length || ""} right={unsure[1]?.length || ""}>
              {both((side) => (
                <Quotes said={unsure[side]} nameOf={nameOf} />
              ))}
            </Fold>
          )}
        </div>
        <p className="mx-auto mt-4 max-w-[70ch] text-pretty text-center text-[12.5px] leading-snug text-[#b0a999]">
          Counted from {dateAfter(known.start.date, 0) ?? "the start"}, one focus right after the other. What events, decisions and wars bring is not in the numbers.
        </p>
      </>
    );
  };

  return (
    <section aria-labelledby="focus-compare-title" className="absolute inset-0 z-50 flex flex-col bg-[#1d1a18] text-[#e6dfd0]">
      <header className="flex shrink-0 items-center gap-3 px-3 py-2 sm:px-5" style={BAR}>
        <h2 id="focus-compare-title" className="min-w-0 flex-1 truncate text-[21px] leading-tight sm:text-[25px]" style={TYPEWRITER}>
          Compare paths<span className="hidden sm:inline">: {nation}</span>
        </h2>
        <button type="button" autoFocus aria-label="Back to the focus tree" title="Back to the tree" onClick={onClose} className={`size-10 shrink-0 bg-center bg-no-repeat ${BUTTON}`} style={{ backgroundImage: `url("${LOOK.close}")` }} />
      </header>
      <div className="relative min-h-0 flex-1">
        <div aria-hidden className="absolute inset-0" style={FRAME} />
        <div aria-hidden className="absolute inset-3" style={CORNERS} />
        <div className="absolute inset-3 overflow-y-auto overscroll-contain [scrollbar-color:#6b6458_transparent] [scrollbar-width:thin]">
          <div className="mx-auto max-w-[1080px] p-2.5 sm:my-3 sm:p-4" style={PANEL}>
            <div className={TWO}>
              {picks(0)}
              {picks(1)}
            </div>
            <IconsInTexts value={textIcons}>{body()}</IconsInTexts>
          </div>
        </div>
      </div>
    </section>
  );
}
