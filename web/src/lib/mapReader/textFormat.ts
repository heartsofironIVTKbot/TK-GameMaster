// Reads HOI4's text syntax: every game/mod .txt and .gfx file, and saves made
// with "save as text". Works straight on the bytes, so a 100 MB save is never
// turned into one giant string.
import { Block, wanted, type Value, type Want } from "./block.ts";

const decoder = new TextDecoder("utf-8");

const SPACE = 1;
const PUNCTUATION = 2;
const kind = new Uint8Array(256);
for (const code of [9, 10, 11, 12, 13, 32]) kind[code] = SPACE;
// Loose tokens end at these. `;` is junk the game ignores between entries.
for (const char of "{}=<>#\"") kind[char.charCodeAt(0)] = PUNCTUATION;

const OPEN = 123;
const CLOSE = 125;
const EQUALS = 61;
const LESS = 60;
const GREATER = 62;
const HASH = 35;
const QUOTE = 34;
const BACKSLASH = 92;
const NEWLINE = 10;

/** Words of the game that mods also write with a capital: `Promote_leader = yes`,
 * even the base game has a `Focus = x` in Hungary's tree. All in capitals is
 * something else: a name inside a text. */
const WITH_CAPITALS: ReadonlyMap<string, string> = new Map([
  ["LIMIT", "limit"],
  ...["always", "amount", "autonomous_state", "autonomy_state", "available", "character", "cost", "country_leader", "date", "days", "decision", "flag", "focus", "id", "idea", "ideology", "immediate", "instant_build", "level",
    "limit", "modifier", "option", "popularity", "promote_leader", "ruling_party", "size", "slot", "target", "trait", "traits", "trigger", "type", "value", "var"].map((word): [string, string] => [word[0].toUpperCase() + word.slice(1), word]),
]);

function sliceText(bytes: Uint8Array, start: number, end: number): string {
  if (end - start > 64) return decoder.decode(bytes.subarray(start, end));
  let text = "";
  for (let i = start; i < end; i++) {
    const code = bytes[i];
    if (code > 127) return decoder.decode(bytes.subarray(start, end));
    text += String.fromCharCode(code);
  }
  return text;
}

/** Parse text bytes from `start`, keeping only what `want` asks for. */
export function parseText(bytes: Uint8Array, want: Want = true, start = 0): Block {
  const root = new Block();
  const blocks: (Block | null)[] = [root];
  const wants: (Want | null)[] = [want];
  let block: Block | null = root;
  let blockWant: Want | null = want;
  const length = bytes.length;
  // Skip a UTF-8 byte order mark.
  let i = start === 0 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : start;

  // One finished token waits here until we know whether "=" follows it.
  let waiting = false;
  let waitStart = 0;
  let waitEnd = 0;
  let waitQuoted = false;
  // The key left of an "=" whose value has not come yet.
  let hasKey = false;
  let key = "";
  // `rgb { 1 2 3 }`: the word before a brace names the block's kind.
  let operator = "";

  const waitingText = (): string => {
    const text = sliceText(bytes, waitStart, waitEnd);
    return waitQuoted && text.includes("\\") ? text.replace(/\\([\s\S])/g, "$1") : text;
  };
  const store = (value: Value) => {
    if (block === null || blockWant === null) return;
    const itemKey = hasKey ? key : null;
    if (wanted(blockWant, itemKey) !== undefined) block.push(itemKey, value);
  };
  const flush = () => {
    if (!waiting) return;
    waiting = false;
    if (block !== null) store(operator === "" ? waitingText() : operator + waitingText());
    hasKey = false;
    operator = "";
  };

  while (i < length) {
    const code = bytes[i];
    const type = kind[code];
    if (type === SPACE) {
      i++;
      continue;
    }
    if (type === PUNCTUATION) {
      if (code === HASH) {
        while (i < length && bytes[i] !== NEWLINE) i++;
        continue;
      }
      if (code === EQUALS || code === LESS || code === GREATER) {
        let end = i + 1;
        while (end < length && (bytes[end] === EQUALS || bytes[end] === LESS || bytes[end] === GREATER)) end++;
        if (waiting) {
          // `a = b = c` never happens on purpose; the newest word is the key.
          key = block !== null ? waitingText() : "";
          if (bytes[waitStart] >= 65 && bytes[waitStart] <= 90 && !waitQuoted) key = WITH_CAPITALS.get(key) ?? key;
          hasKey = true;
          waiting = false;
        }
        const symbol = sliceText(bytes, i, end);
        operator = symbol === "=" ? "" : symbol;
        i = end;
        continue;
      }
      if (code === OPEN) {
        let tint: string | null = null;
        if (waiting) {
          if (hasKey) {
            // `color = rgb { … }`: keep the word as the block's first item.
            tint = block !== null ? waitingText() : "";
            waiting = false;
          } else {
            flush();
          }
        }
        const itemKey = hasKey ? key : null;
        let child: Block | null = null;
        let childWant: Want | null = null;
        if (block !== null && blockWant !== null) {
          const kept = wanted(blockWant, itemKey);
          if (kept !== undefined) {
            child = new Block();
            childWant = kept;
            block.push(itemKey, child);
            if (tint !== null) child.push(null, tint);
          }
        }
        blocks.push(child);
        wants.push(childWant);
        block = child;
        blockWant = childWant;
        hasKey = false;
        operator = "";
        i++;
        continue;
      }
      if (code === CLOSE) {
        flush();
        hasKey = false;
        operator = "";
        i++;
        // Mod files are full of stray closing braces; the game shrugs them off.
        if (blocks.length > 1) {
          blocks.pop();
          wants.pop();
          block = blocks[blocks.length - 1];
          blockWant = wants[wants.length - 1];
        }
        continue;
      }
      // A quoted string.
      flush();
      let end = i + 1;
      while (end < length && bytes[end] !== QUOTE) end += bytes[end] === BACKSLASH ? 2 : 1;
      waiting = true;
      waitStart = i + 1;
      waitEnd = Math.min(end, length);
      waitQuoted = true;
      i = end + 1;
      continue;
    }
    // A bare word.
    flush();
    const wordStart = i;
    while (i < length && kind[bytes[i]] === 0) i++;
    waiting = true;
    waitStart = wordStart;
    waitEnd = i;
    waitQuoted = false;
  }
  flush();
  return root;
}

/** Back to text that parseText reads the same way. */
export function writeText(block: Block): string {
  const quoted = (text: string) => `"${text.replace(/["\\]/g, "\\$&")}"`;
  return [...block.entries()]
    .map(([key, value]) => {
      const written = value instanceof Block ? `{ ${writeText(value)} }` : quoted(String(value));
      return key === null ? written : `${/^[\w.:@-]+$/.test(key) ? key : quoted(key)} = ${written}`;
    })
    .join("\n");
}

const encoder = new TextEncoder();

/** Convenience for tests and small snippets. */
export function parseTextString(text: string, want: Want = true): Block {
  return parseText(encoder.encode(text), want);
}
