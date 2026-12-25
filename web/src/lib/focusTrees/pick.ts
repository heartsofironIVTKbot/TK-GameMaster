// Which focuses belong together: what one needs, what rules another out, and
// what is left of a path once its own choices are made.
import type { FocusEntry } from "./types.ts";

/** Two or more focuses of which a nation can only do one. */
export interface Fork {
  chosen: string;
  instead: string[];
}

export interface Picked {
  /** In the order of the tree. */
  focuses: string[];
  /** The choices that were made on the way. */
  forks: Fork[];
}

/** The tree with what only the conditions of a focus ask for. */
export function withMoreNeeds(tree: readonly FocusEntry[], more: Readonly<Record<string, string[][]>> = {}): readonly FocusEntry[] {
  return tree.map((focus) => (more[focus.id] ? { ...focus, needs: [...focus.needs, ...more[focus.id]] } : focus));
}

export class Picker {
  private readonly byId: ReadonlyMap<string, FocusEntry>;
  private readonly tree: readonly FocusEntry[];
  /** Both ways round: some mods write it on one side only. */
  private readonly rivals = new Map<string, Set<string>>();

  /** `also`: pairs that rule each other out though the tree doesn't say so.
   * `more`: what focuses need besides what the tree shows. */
  constructor(tree: readonly FocusEntry[], also: readonly (readonly [string, string])[] = [], more?: Readonly<Record<string, string[][]>>) {
    this.tree = withMoreNeeds(tree, more);
    this.byId = new Map(this.tree.map((focus) => [focus.id, focus]));
    for (const [id, other] of [...tree.flatMap(({ id: one, excludes }) => excludes.map((two) => [one, two] as const)), ...also]) {
      if (!this.byId.has(other) || other === id) continue;
      for (const [one, two] of [[id, other], [other, id]]) this.rivals.set(one, (this.rivals.get(one) ?? new Set()).add(two));
    }
  }

  get(id: string): FocusEntry | undefined {
    return this.byId.get(id);
  }

  rivalsOf(id: string): ReadonlySet<string> {
    return this.rivals.get(id) ?? NONE;
  }

  /** These with everything they need. Where one of several is enough, one that
   * is there already counts, or else the quickest. */
  withNeeds(ids: Iterable<string>): Set<string> {
    const all = new Set([...ids].filter((id) => this.byId.has(id)));
    const queue = [...all];
    while (queue.length > 0) {
      for (const id of this.missing(queue.pop()!, all)) {
        all.add(id);
        queue.push(id);
      }
    }
    return all;
  }

  /** What has to be added for this focus alone. */
  private missing(id: string, there: ReadonlySet<string>): string[] {
    return this.byId.get(id)!.needs.flatMap((group) => {
      const known = group.filter((need) => this.byId.has(need));
      if (known.length === 0 || known.some((need) => there.has(need))) return [];
      const free = known.filter((need) => ![...this.rivalsOf(need)].some((rival) => there.has(rival)));
      return [(free.length > 0 ? free : known).reduce((best, need) => (this.wayTo(need, there) < this.wayTo(best, there) ? need : best))];
    });
  }

  /** Days until this one is done, going by the shortest way. */
  private wayTo(id: string, there: ReadonlySet<string>, on: ReadonlySet<string> = NONE): number {
    const focus = this.byId.get(id);
    if (!focus || there.has(id) || on.has(id)) return 0;
    const further = new Set(on).add(id);
    if (further.size > MAX_WAY) return focus.days;
    return focus.days + Math.max(0, ...focus.needs.map((group) => Math.min(...group.map((need) => this.wayTo(need, there, further)))));
  }

  /** As many of these as one nation can do. Of those that rule each other out
   * one of `preferred` stays, or else the one that most of the others hang on.
   * `fixed` stay whatever they are. */
  possible(ids: ReadonlySet<string>, preferred: ReadonlySet<string> = NONE, fixed: ReadonlySet<string> = NONE): Picked {
    const picked = this.settle(ids, preferred, NONE, fixed);
    const lost = ({ focuses }: Picked) => [...preferred].filter((id) => ids.has(id) && !focuses.includes(id)).length;
    if (lost(picked) === 0) return picked;
    // An earlier choice took away what leads there: whoever wants a focus wants that too.
    const other = this.settle(ids, preferred, this.withNeeds(preferred), fixed);
    return lost(other) < lost(picked) ? other : picked;
  }

  private settle(ids: ReadonlySet<string>, preferred: ReadonlySet<string>, leading: ReadonlySet<string>, fixed: ReadonlySet<string>): Picked {
    // What the nation has done before the first day rules others out for good.
    const isOut = (id: string) => !fixed.has(id) && !this.byId.get(id)?.done && [...this.rivalsOf(id)].some((rival) => this.byId.get(rival)?.done);
    const left = new Set([...ids].filter((id) => !isOut(id)));
    const forks: Fork[] = [];
    const isTorn = ({ id }: FocusEntry) => left.has(id) && [...this.rivalsOf(id)].some((rival) => left.has(rival) && !(fixed.has(id) && fixed.has(rival)));
    for (;;) {
      this.dropCutOff(left, ids);
      // From the top of the tree down: an early choice settles later ones.
      const torn = this.tree.filter(isTorn);
      if (torn.length === 0) break;
      const first = torn.reduce((top, focus) => (focus.y < top.y ? focus : top));
      const group = [first.id, ...[...this.rivalsOf(first.id)].filter((rival) => left.has(rival))];
      const weight = (id: string) => (fixed.has(id) ? 1e9 : preferred.has(id) ? 1e7 : leading.has(id) ? 1e6 : 0) + this.hangingOn(id, left);
      const chosen = fixed.has(first.id) ? first.id : group.reduce((best, id) => (weight(id) > weight(best) ? id : best));
      const instead = group.filter((id) => id !== chosen && !fixed.has(id) && this.rivalsOf(chosen).has(id));
      for (const id of instead) left.delete(id);
      // It may have won against others before.
      const known = forks.find((fork) => fork.chosen === chosen);
      if (known) known.instead.push(...instead);
      else forks.push({ chosen, instead });
    }
    // One that a later choice took away was no choice in the end.
    return { focuses: this.tree.map(({ id }) => id).filter((id) => left.has(id)), forks: forks.filter(({ chosen }) => left.has(chosen)) };
  }

  /** Takes out what can't be reached any more. What was never among `ids` is
   * nobody's fault: a tree can hide what a focus needs. */
  private dropCutOff(left: Set<string>, ids: ReadonlySet<string>): void {
    for (let gone = true; gone; ) {
      gone = false;
      for (const id of left) {
        const cut = this.byId.get(id)!.needs.some((group) => group.some((need) => ids.has(need)) && !group.some((need) => left.has(need)));
        if (cut) {
          left.delete(id);
          gone = true;
        }
      }
    }
  }

  /** How many of these would go if this one did. */
  private hangingOn(id: string, among: ReadonlySet<string>): number {
    const left = new Set(among);
    left.delete(id);
    this.dropCutOff(left, among);
    return among.size - left.size;
  }

  /** A focus and all that hangs on it goes. */
  without(id: string, ids: ReadonlySet<string>): Set<string> {
    const left = new Set(ids);
    left.delete(id);
    this.dropCutOff(left, ids);
    return left;
  }

  /** Everything a nation can still do besides these. */
  everythingWith(ids: ReadonlySet<string>): Picked {
    const all = new Set(this.byId.keys());
    for (const id of ids) for (const rival of this.rivalsOf(id)) if (!ids.has(rival)) all.delete(rival);
    this.dropCutOff(all, new Set(this.byId.keys()));
    return this.possible(all, NONE, ids);
  }
}

const NONE: ReadonlySet<string> = new Set();
/** Longer ways than this are no shortcut. */
const MAX_WAY = 12;
