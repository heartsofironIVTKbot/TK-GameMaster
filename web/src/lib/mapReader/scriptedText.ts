// Some names and descriptions pick their wording with conditions, e.g. a
// spirit called one thing for Germany and another for everyone else. This
// works out which wording a player sees.
import { holds } from "./conditions.ts";
import type { Definitions } from "./definitions.ts";
import type { SaveCountry, SaveData } from "./saveData.ts";

const COMMAND = /\[([^\[\]]*)\]/g;

/** Fill in every `[…]` command in a line of text. Returns the finished text
 * and whether anything had to be guessed or dropped. */
export function finishText(
  line: string,
  country: SaveCountry,
  save: SaveData,
  defs: Definitions,
  nameOf: (tag: string, form: "name" | "adjective") => string | undefined,
  depth = 0,
): { text: string; sure: boolean } {
  let sure = true;
  const text = line.replace(COMMAND, (_whole, command: string) => {
    const bare = command.trim().replace(/^\?/, "");
    const parts = bare.split(".");
    const last = parts[parts.length - 1];
    let subject = country;
    if (/^[A-Z][A-Z0-9]{2}$/.test(parts[0]) && parts.length > 1) {
      const named = save.countries.get(parts[0]);
      if (!named) {
        const name = nameOf(parts[0], /adjective/i.test(last) ? "adjective" : "name");
        if (/^Get(Name|Adjective)/i.test(last) && name) return name;
      } else subject = named;
    } else if (/^overlord$/i.test(parts[0]) && country.overlord) {
      subject = save.countries.get(country.overlord) ?? country;
    }
    if (/^getadjective/i.test(last)) return nameOf(subject.tag, "adjective") ?? "";
    if (/^getname/i.test(last)) return nameOf(subject.tag, "name") ?? "";
    if (/^getleader$/i.test(last)) {
      const leader = subject.parties.find((party) => party.key === subject.rulingParty)?.leader;
      if (leader) return defs.loc.get(leader.name) ?? leader.name;
    }
    const options = defs.scriptedText.get(last) ?? defs.scriptedText.get(bare);
    if (options && depth < 4) {
      let unknown = false;
      for (const option of options) {
        const answer = option.trigger ? holds(option.trigger, subject, { save, defs }) : true;
        if (answer === null) unknown = true;
        if (answer !== true) continue;
        if (unknown) sure = false;
        const inner = finishText(defs.loc.get(option.key) ?? option.key, subject, save, defs, nameOf, depth + 1);
        sure &&= inner.sure;
        return inner.text;
      }
    }
    sure = false;
    return "";
  });
  return { text: text.replace(/\s{2,}/g, " ").trim(), sure };
}
