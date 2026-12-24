// The game's coloured texts: "£{stability_texticon} Stability: §G+5%§!" →
// parts with a colour each, and the icons between them.
import { TEXT_ICON, withoutIcons } from "../mapReader/sprites.ts";

export interface TextPart {
  text: string;
  /** CSS colour; not given: the colour around it. */
  color?: string;
  /** A picture instead of text: its name in the tree's `textIcons`. */
  icon?: string;
}

/** interface/core.gfx, with the few that can't be read on a dark window (pure
 * blue, black and dark green) made lighter. */
const COLORS: Record<string, string> = {
  C: "#23ceff", L: "#c3b091", W: "#ffffff", B: "#6f8cff", G: "#33c43a", R: "#ff5a5a", b: "#a3a3a3", g: "#b0b0b0",
  Y: "#ffbd00", H: "#ffbd00", T: "#ffffff", O: "#ff7019", t: "#ff6b6c",
  "0": "#df5cdf", "1": "#8f87dc", "2": "#6f8cff", "3": "#518fdc", "4": "#5abee7", "5": "#3fb5c2", "6": "#77ccba", "7": "#99d199", "8": "#cca333", "9": "#fca97d",
};

const CODES = new RegExp(`${TEXT_ICON.source}|§([^])`, "gu");

export function textParts(text: string): TextPart[] {
  const parts: TextPart[] = [];
  // §! ends the last colour and goes back to the one before it.
  const colors: (string | undefined)[] = [];
  const add = (piece: string) => {
    if (!piece) return;
    const color = colors.at(-1);
    const last = parts.at(-1);
    if (last && !last.icon && last.color === color) last.text += piece;
    else parts.push({ text: piece, ...(color && { color }) });
  };
  let from = 0;
  for (const match of text.matchAll(CODES)) {
    add(text.slice(from, match.index));
    from = match.index + match[0].length;
    const [, icon, frame, letter] = match;
    if (icon) parts.push({ text: "", icon: frame ? `${icon}|${frame}` : icon });
    else if (letter === "!") colors.pop();
    else colors.push(COLORS[letter] ?? colors.at(-1));
  }
  add(text.slice(from));
  return parts;
}

/** Icons a sentence can't do without: "It will cost 30 [political power]."
 * The resources by their place in the game's strip. */
const ICON_WORDS: Readonly<Record<string, string>> = {
  trigger_yes: "Yes", trigger_no: "No",
  "resources_strip|1": "Oil", "resources_strip|2": "Aluminum", "resources_strip|3": "Rubber", "resources_strip|4": "Tungsten",
  "resources_strip|5": "Steel", "resources_strip|6": "Chromium", "resources_strip|7": "Coal",
  pol_power: "political power", political_power_texticon: "political power",
  command_power: "command power", command_power_texticon: "command power",
  victory_points: "victory points", influence_texticon: "influence", manpower_texticon: "manpower",
};

const FILE_WORDS = /_?(modifiericons|texticon|text_icon|icon_small|icon|strip)\b/g;

/** What a screen reader says for the icon at `index`. Null: nothing, it only
 * decorates the words behind it. */
export function spokenIcon(parts: readonly TextPart[], index: number): string | null {
  const name = parts[index].icon ?? "";
  const known = Object.hasOwn(ICON_WORDS, name) ? ICON_WORDS[name] : null;
  // The rule behind it reads the same, allowed or forbidden.
  if (/^trigger_(yes|no)$/.test(name)) return known;
  const behind = parts.slice(index + 1).map(({ text }) => text).join("").trim();
  if (index === 0 && /\p{L}/u.test(behind)) return null;
  if (known) return behind.toLowerCase().startsWith(known.toLowerCase()) ? null : known;
  if (/[\p{L}\d]/u.test(behind) || name.includes("|")) return null;
  // With no words behind it, the name of its file is better than silence.
  return name.replace(FILE_WORDS, "").replace(/_+/g, " ").trim() || null;
}

export const plainText = (text: string) => withoutIcons(text.replace(/§[^]/gu, ""));
