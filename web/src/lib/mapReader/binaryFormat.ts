// Reads HOI4's normal (binary) save games. Field names are stored as 16-bit
// numbers; a list of codes, kept outside this project, turns them into words.
import { Block, wanted, type Value, type Want } from "./block.ts";

const EQUALS = 0x0001;
const OPEN = 0x0003;
const CLOSE = 0x0004;
const I32 = 0x000c;
const FIXED = 0x000d;
const BOOL = 0x000e;
const QUOTED = 0x000f;
const U32 = 0x0014;
const UNQUOTED = 0x0017;
const FIXED_64 = 0x0167;
const U64 = 0x029c;
const I64 = 0x0317;

const decoder = new TextDecoder("utf-8");

/** Field number → word. */
export type SaveCodes = Readonly<Record<string, string>>;

export class SaveFormatError extends Error {}
export const CUT_OFF = "This save is incomplete: the file stops before its end. Copy it again, or save again in the game.";

function readString(bytes: Uint8Array, start: number, end: number): string {
  let text = "";
  for (let i = start; i < end; i++) {
    const code = bytes[i];
    if (code > 127) return decoder.decode(bytes.subarray(start, end));
    text += String.fromCharCode(code);
  }
  return text;
}

/** Parse binary save bytes from `start`, keeping only what `want` asks for.
 * `names` maps a field number to its word; unknown ones become "#1234". */
export function parseBinary(
  bytes: Uint8Array,
  names: SaveCodes,
  want: Want = true,
  start = 0,
): Block {
  const root = new Block();
  const blocks: (Block | null)[] = [root];
  const wants: (Want | null)[] = [want];
  let block: Block | null = root;
  let blockWant: Want | null = want;
  const length = bytes.length;
  let i = start;

  let waiting = false;
  let value: Value = 0;
  let hasKey = false;
  let key = "";

  const flush = () => {
    if (!waiting) return;
    waiting = false;
    if (block !== null && blockWant !== null) {
      const itemKey = hasKey ? key : null;
      if (wanted(blockWant, itemKey) !== undefined) block.push(itemKey, value);
    }
    hasKey = false;
  };
  const u32 = (at: number) =>
    (bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16) | (bytes[at + 3] << 24)) >>> 0;
  const i64 = (at: number) => (u32(at + 4) | 0) * 4294967296 + u32(at);

  while (i + 1 < length) {
    const token = bytes[i] | (bytes[i + 1] << 8);
    i += 2;
    if (token === EQUALS) {
      if (waiting) {
        key = String(value);
        hasKey = true;
        waiting = false;
      }
      continue;
    }
    if (token === OPEN) {
      if (waiting && !hasKey) flush();
      waiting = false;
      const itemKey = hasKey ? key : null;
      let child: Block | null = null;
      let childWant: Want | null = null;
      if (block !== null && blockWant !== null) {
        const kept = wanted(blockWant, itemKey);
        if (kept !== undefined) {
          child = new Block();
          childWant = kept;
          block.push(itemKey, child);
        }
      }
      blocks.push(child);
      wants.push(childWant);
      block = child;
      blockWant = childWant;
      hasKey = false;
      continue;
    }
    if (token === CLOSE) {
      flush();
      hasKey = false;
      if (blocks.length === 1) {
        throw new SaveFormatError(`The save has one closing bracket too many (at byte ${i}).`);
      }
      blocks.pop();
      wants.pop();
      block = blocks[blocks.length - 1];
      blockWant = wants[wants.length - 1];
      continue;
    }
    flush();
    waiting = true;
    const storing = block !== null;
    switch (token) {
      case I32:
        if (storing) value = u32(i) | 0;
        i += 4;
        break;
      case U32:
        if (storing) value = u32(i);
        i += 4;
        break;
      case BOOL:
        if (storing) value = bytes[i] !== 0;
        i += 1;
        break;
      case QUOTED:
      case UNQUOTED: {
        const size = bytes[i] | (bytes[i + 1] << 8);
        i += 2;
        if (storing) value = readString(bytes, i, i + size);
        i += size;
        break;
      }
      case FIXED:
      case FIXED_64:
        if (storing) value = i64(i) / 100000;
        i += 8;
        break;
      case U64:
      case I64:
        if (storing) value = i64(i);
        i += 8;
        break;
      default:
        if (storing) value = names[token] ?? `#${token}`;
    }
    if (i > length) throw new SaveFormatError(CUT_OFF);
  }
  flush();
  if (blocks.length !== 1) throw new SaveFormatError(CUT_OFF);
  return root;
}
