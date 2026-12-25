// Sums with the variables of a script. The reader does those it can when it
// makes the files, the browser the rest once it knows which focuses are picked.

/** A number, the variable that holds it ("~x": a scratch one of the script),
 * a word that is no number ("=GER"), or null: nobody can say. */
export type Amount = number | string | null;

/** Add and set have steps of their own. `least` and `most` are the edges of a
 * clamp. */
export type Working = "minus" | "times" | "over" | "rest" | "least" | "most" | "round";

export type Compare = "=" | "!=" | "<" | ">" | "<=" | ">=";

export const isName = (amount: Amount): amount is string => typeof amount === "string" && !amount.startsWith("=");

/** One step of a sum. */
export function workOut(how: "plus" | Working, old: Amount, by: Amount): Amount {
  if (typeof old !== "number" || typeof by !== "number") return null;
  switch (how) {
    case "plus": return old + by;
    case "minus": return old - by;
    case "times": return old * by;
    case "over": return by === 0 ? 0 : old / by;
    case "rest": return by === 0 ? 0 : old % by;
    case "least": return Math.max(old, by);
    case "most": return Math.min(old, by);
    case "round": return Math.round(old);
  }
}

/** Null: nobody can say. */
export function holds(one: Amount, is: Compare, other: Amount): boolean | null {
  if (one === null || other === null) return null;
  const same = typeof one === "number" && typeof other === "number" ? Math.abs(one - other) < 1e-6 : one === other;
  switch (is) {
    case "=": return same;
    case "!=": return !same;
    case "<": return !same && one < other;
    case ">": return !same && one > other;
    case "<=": return same || one < other;
    case ">=": return same || one > other;
  }
}
