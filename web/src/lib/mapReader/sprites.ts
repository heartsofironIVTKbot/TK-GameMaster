// Finding a mod's pictures by the names its files use: "GFX_goal_army" for an
// icon, "£stability_texticon" for a small picture inside a text.
import type { Definitions } from "./definitions.ts";

/** The first of these sprites the mod has a picture for. */
export function pictureOf(names: string[], defs: Definitions): string | null {
  const find = (sprites: ReadonlyMap<string, string>, spellings: string[]) => {
    for (const sprite of spellings) {
      const texture = sprites.get(sprite);
      const found = texture ? defs.files.findImage(texture) : null;
      if (found) return found;
    }
    return null;
  };
  for (const name of names) {
    const spellings = [name, `GFX_${name}`];
    const found = find(defs.sprites, spellings) ?? find(inSmall(defs), spellings.map((sprite) => sprite.toLowerCase()));
    if (found) return found;
  }
  return null;
}

/** The sprites by their names in small letters: the game finds them anyway. */
const smallNames = new WeakMap<Definitions, Map<string, string>>();
function inSmall(defs: Definitions): Map<string, string> {
  let known = smallNames.get(defs);
  if (!known) smallNames.set(defs, (known = new Map([...defs.sprites].map(([name, texture]) => [name.toLowerCase(), texture]))));
  return known;
}

/** An icon inside a finished text: "£{stability_texticon} Stability", or
 * "£{resources_strip|3}" for the third of the pictures in one strip. The
 * brackets tell it from what the game's files write, "£stability_texticon". */
export const TEXT_ICON = /£\{(\w+)(?:\|(\d+))?\}/g;

/** Without its icons, and without the space that kept them apart. */
export const withoutIcons = (text: string): string =>
  text.includes("£{") ? text.replace(/ ?\((?:£\{[^}]*\})+\)|£\{[^}]*\}/g, "").replace(/ {2,}/g, " ").replace(/^ +/gm, "") : text;

/** The icons a text begins with, and the spaces behind them. */
export const iconsInFront = (text: string): string => /^(?:£\{[^}]*\}\s*)*/.exec(text)![0];

/** Whether the mod has a picture for `£name`. */
const textIcons = new WeakMap<Definitions, Map<string, boolean>>();

/** `stability_texticon`, `GFX_pol_power` or `resources_strip|3`, as written
 * after the £ → the icon as it stands in a finished text. Empty when there is
 * no such picture. */
export function textIcon(written: string, defs: Definitions): string {
  const [, name, strip, frame] = /^(?:GFX_)?(\w+?)(\|(\d*)\w*)?$/i.exec(written) ?? [];
  // A strip without a number: which of its pictures is meant isn't known.
  if (!name || (strip !== undefined && !Number(frame))) return "";
  let known = textIcons.get(defs);
  if (!known) textIcons.set(defs, (known = new Map()));
  let has = known.get(name);
  if (has === undefined) known.set(name, (has = pictureOf([`GFX_${name}`], defs) !== null));
  return has ? `£{${name}${frame ? `|${Number(frame)}` : ""}}` : "";
}
