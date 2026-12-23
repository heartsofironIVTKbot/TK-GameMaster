// The tree both readers produce: HOI4's own files (text) and its save games
// (text or binary) are nested `key = value` lists, where the same key can
// appear many times and list items have no key at all.

export type Value = string | number | boolean | Block;

export class Block {
  readonly keys: (string | null)[] = [];
  readonly values: Value[] = [];

  push(key: string | null, value: Value): void {
    this.keys.push(key);
    this.values.push(value);
  }

  get size(): number {
    return this.keys.length;
  }

  /** The first value stored under `key`. */
  get(key: string): Value | undefined {
    const index = this.keys.indexOf(key);
    return index < 0 ? undefined : this.values[index];
  }

  /** The first value under `key` when it is a nested block. */
  block(key: string): Block | undefined {
    const value = this.get(key);
    return value instanceof Block ? value : undefined;
  }

  /** The first value under `key` as text (numbers and yes/no included). */
  text(key: string): string | undefined {
    return asText(this.get(key));
  }

  /** The first value under `key` as a number. */
  number(key: string): number | undefined {
    return asNumber(this.get(key));
  }

  /** Every value stored under `key`, in file order. */
  all(key: string): Value[] {
    const found: Value[] = [];
    for (let i = 0; i < this.keys.length; i++) {
      if (this.keys[i] === key) found.push(this.values[i]);
    }
    return found;
  }

  /** Every nested block stored under `key`, in file order. */
  blocks(key: string): Block[] {
    return this.all(key).filter((value) => value instanceof Block);
  }

  /** Items that have no key: `{ GER SOV ENG }`. */
  items(): Value[] {
    const found: Value[] = [];
    for (let i = 0; i < this.keys.length; i++) {
      if (this.keys[i] === null) found.push(this.values[i]);
    }
    return found;
  }

  *entries(): IterableIterator<[string | null, Value]> {
    for (let i = 0; i < this.keys.length; i++) yield [this.keys[i], this.values[i]];
  }
}

export function asText(value: Value | undefined): string | undefined {
  if (value === undefined || value instanceof Block) return undefined;
  if (typeof value === "boolean") return value ? "yes" : "no";
  return String(value);
}

const NUMBER = /^[-+]?(\d+\.?\d*|\.\d+)$/;

export function asNumber(value: Value | undefined): number | undefined {
  if (typeof value === "number") return value;
  if (typeof value === "string" && NUMBER.test(value)) return Number(value);
  return undefined;
}

/** What to keep of a file. `true` keeps everything below; an object keeps only
 * the keys it lists, with "*" standing for any other key. Anything not wanted
 * is stepped over without being stored, so a 100 MB save stays small. */
export type Want = true | { readonly [key: string]: Want };

export function wanted(want: Want, key: string | null): Want | undefined {
  if (want === true) return true;
  if (key !== null && Object.prototype.hasOwnProperty.call(want, key)) return want[key];
  return want["*"];
}
