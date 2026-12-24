// English display text from every localisation file in the stack.
import type { GameFiles } from "./gameFiles.ts";

const decoder = new TextDecoder("utf-8");
const LINE = /^[ \t]*([^\s:#"]+):\d*[ \t]*"(.*)"[ \t]*(?:#.*)?\r?$/gm;
const REFERENCE = /\$([A-Za-z0-9_.\-]+)(?:\|[^$]*)?\$/g;
const COLOR = /§./g;
/** £icon, or £icon£ when nothing follows straight after. */
const ICON = /£[A-Za-z0-9_|]+(?:£(?![A-Za-z0-9_]))?/g;

export class Localisation {
  private readonly lines = new Map<string, string>();

  static async load(files: GameFiles): Promise<Localisation> {
    const loc = new Localisation();
    const paths = files.list("localisation", ".yml", true).filter((path) => path.includes("l_english"));
    // Mods come after the game they change, and files in a `replace` folder
    // exist to overrule everything else.
    const order = (path: string) => files.layerOf(path) + (path.includes("/replace/") ? 1000 : 0);
    const ordered = paths.sort((a, b) => order(a) - order(b) || (a < b ? -1 : 1));
    const contents = await files.readAll(ordered);
    for (const bytes of contents) loc.add(decoder.decode(bytes));
    return loc;
  }

  add(text: string): void {
    for (const match of text.matchAll(LINE)) this.lines.set(match[1], match[2]);
  }

  has(key: string): boolean {
    return this.lines.has(key);
  }

  /** Every line exactly as written. */
  entries(): IterableIterator<[string, string]> {
    return this.lines.entries();
  }

  /** The line exactly as written in the file. */
  raw(key: string): string | undefined {
    return this.lines.get(key);
  }

  /** The line as players read it: references filled in, codes removed.
   * Square-bracket commands stay; scriptedText.ts deals with those. */
  get(key: string | null | undefined): string | undefined {
    if (!key) return undefined;
    const line = this.lines.get(key);
    if (line === undefined) return undefined;
    return this.fill(line, 0).replace(/\\n/g, " ").replace(/\\"/g, '"').replace(COLOR, "").replace(ICON, "").trim();
  }

  private fill(text: string, depth: number): string {
    if (depth >= 6 || !text.includes("$")) return text;
    return text.replace(REFERENCE, (whole, key: string) => {
      const inner = this.lines.get(key);
      return inner === undefined ? whole : this.fill(inner, depth + 1);
    });
  }
}
