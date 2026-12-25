// The variables behind modifiers that grow. Many mods work them out from
// others: what the cartels cost in stability is their strength times -0.002.
// This finds out which ones a tree's numbers and conditions hang on, so that
// gains.ts takes down every step that leads there and no others.
import { asNumber, asText, Block, type Value } from "./block.ts";
import { change } from "./effectsInScript.ts";
import type { GameFiles } from "./gameFiles.ts";
import type { Working } from "./sums.ts";

/** The sums a script can make: `{ value = a multiply = b }`. */
export const SUMS: Readonly<Record<string, "plus" | Working>> = {
  add: "plus", subtract: "minus", multiply: "times", divide: "over", modulo: "rest", mod: "rest", max: "least", min: "most",
};

/** Without what doesn't belong to the name: `var:x?0` → x */
const bareName = (name: string) => name.toLowerCase().replace(/^var:/, "").split("?", 1)[0];

/** A variable of the nation itself, however the script writes it. */
export function ownVariable(name: string, tag: string): string | null {
  const own = bareName(name).replace(new RegExp(`^(root|this|${tag.toLowerCase()})[.:]`), "");
  return own === "" || /[.:@^]/.test(own) || asNumber(own) !== undefined ? null : own;
}

/** One of the script's scratch numbers, which are the same in every scope. */
export function scratch(name: string): string | null {
  const own = bareName(name).replace(/^.*\./, "");
  return own === "" || /[:@^]/.test(own) || asNumber(own) !== undefined ? null : `~${own}`;
}

const STEP = /^(set|add_to|subtract_from|multiply|divide|modulo|clamp|round)_(temp_)?variable(_to_random)?$/;

/** What a script does with variables: each with those it is made from. */
export class Workings {
  private readonly from = new Map<string, Set<string>>();
  private readonly asked = new Set<string>();
  private readonly tag: string;

  constructor(tag: string) {
    this.tag = tag;
  }

  /** One line of the script. */
  note(kind: string, value: Value): void {
    if (kind === "check_variable") for (const name of this.namesIn(value)) this.asked.add(name);
    const [, , temporary] = STEP.exec(kind) ?? (kind === "clear_variable" ? [] : [null, null, null]);
    if (temporary === null) return;
    const what = value instanceof Block ? change(value) : { name: asText(value) ?? "", by: undefined };
    const name = what && (temporary ? scratch(what.name) : ownVariable(what.name, this.tag));
    if (!name) return;
    const from = this.from.get(name) ?? new Set();
    this.from.set(name, from);
    for (const edge of [what.by, ...(value instanceof Block ? [value.get("min"), value.get("max")] : [])]) for (const other of this.namesIn(edge)) from.add(other);
  }

  private namesIn(value: Value | undefined): string[] {
    if (value instanceof Block) return [...value.entries()].flatMap(([key, inner]) => [...(key === null ? [] : this.namesIn(key)), ...this.namesIn(inner)]);
    const word = (asText(value) ?? "").replace(/^[<>=!]+/, "");
    return [ownVariable(word, this.tag), scratch(word)].filter((name) => name !== null);
  }

  /** Those that `wanted` ones and the script's conditions hang on, and that
   * the script changes. */
  behind(wanted: Iterable<string>): Set<string> {
    const found = new Set([...wanted, ...this.asked]);
    for (const name of found) for (const other of this.from.get(name) ?? []) found.add(other);
    // Scratch numbers with nothing in them that earlier focuses could have changed are just numbers.
    const moving = new Set([...this.from.keys()].filter((name) => !name.startsWith("~")));
    for (let before = -1; before !== moving.size; ) {
      before = moving.size;
      for (const [name, others] of this.from) if ([...others].some((other) => moving.has(other))) moving.add(name);
    }
    return new Set([...found].filter((name) => moving.has(name)));
  }
}

/** Flags a mod puts up and takes down with every change of government, such as
 * "is socialist": flag → the ideologies it stands for. */
export async function loadGovernmentFlags(files: GameFiles, effects: ReadonlyMap<string, Block>): Promise<Map<string, string[]>> {
  const ideologies = (await files.parseFolder("common/ideologies")).flatMap((file) => file.blocks("ideologies")).flatMap((all) => all.keys.flatMap((key) => key ?? []));
  const taken = new Set<string>();
  /** Those that hang on something else as well. */
  const doubtful = new Set<string>();
  const isUnder = (limit: Block, ideology: string): boolean | null => {
    const parties = [...limit.entries()].map(([key, value]) => (key?.toLowerCase() === "has_government" ? asText(value) : null));
    return parties.length !== 1 || parties[0] === null ? null : parties[0] === ideology;
  };
  const follow = (block: Block, ideology: string, up: Set<string>, open: readonly Block[] = []): void => {
    if (open.includes(block)) return;
    /** Whether a branch of the present chain applied. */
    let before: boolean | null = false;
    for (const [key, value] of block.entries()) {
      const kind = key?.toLowerCase() ?? "";
      const flag = value instanceof Block ? value.text("flag") : asText(value);
      if (kind === "set_country_flag" && flag) (value instanceof Block ? doubtful : up).add(flag);
      else if (kind === "clr_country_flag" && flag) taken.add(flag);
      else if (/^(if|else_if|else)$/.test(kind) && value instanceof Block) {
        if (kind === "if") before = false;
        if (before === true) continue;
        const limit = value.block("limit");
        const applies = limit ? isUnder(limit, ideology) : true;
        if (applies === false) continue;
        const isSure: boolean = applies === true && before === false;
        follow(value, ideology, isSure ? up : doubtful, [...open, block]);
        before = isSure ? true : null;
      } else if (kind === "hidden_effect" && value instanceof Block) follow(value, ideology, up, [...open, block]);
      else if (!(value instanceof Block) && asText(value) === "yes" && effects.has(key ?? "")) follow(effects.get(key!)!, ideology, up, [...open, block]);
    }
  };
  const flags = new Map<string, string[]>();
  const hooks = (await files.parseFolder("common/on_actions")).flatMap((file) => file.blocks("on_actions")).flatMap((actions) =>
    [...actions.entries()].flatMap(([key, value]) => (value instanceof Block && /^on_ruling_party_change(_immediate)?$/i.test(key ?? "") ? value.blocks("effect") : [])));
  for (const ideology of ideologies) {
    const up = new Set<string>();
    for (const hook of hooks) follow(hook, ideology, up);
    for (const flag of up) flags.set(flag, [...(flags.get(flag) ?? []), ideology]);
  }
  return new Map([...flags].filter(([flag, parties]) => taken.has(flag) && !doubtful.has(flag) && parties.length < ideologies.length));
}

/** Variables a mod sets anew every day, week or month, whatever a focus did to
 * them. */
export async function loadRecalculated(files: GameFiles, effects: ReadonlyMap<string, Block>): Promise<Set<string>> {
  const names = new Set<string>();
  const opened = new Set<Block>();
  const walk = (block: Block) => {
    if (opened.has(block)) return;
    opened.add(block);
    for (const [key, value] of block.entries()) {
      const kind = key?.toLowerCase() ?? "";
      if (/^(set|multiply|divide)_variable(_to_random)?$/.test(kind)) {
        const name = value instanceof Block ? change(value)?.name : asText(value);
        if (name) names.add(bareName(name).replace(/^.*\./, ""));
      } else if (value instanceof Block) walk(value);
      else if (effects.has(key ?? "")) walk(effects.get(key!)!);
    }
  };
  for (const file of await files.parseFolder("common/on_actions")) {
    for (const actions of file.blocks("on_actions")) {
      for (const [key, value] of actions.entries()) if (value instanceof Block && /^on_(daily|weekly|monthly)(_\w+)?$/i.test(key ?? "")) walk(value);
    }
  }
  return names;
}
