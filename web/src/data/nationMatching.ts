/**
 * Matching the map's nation names with the bot's: "German Reich" on the map
 * is the bot's "Germany".
 */
import tagToSlotJson from "../lib/tag_to_slot.json" with { type: "json" };

const tagToSlot = tagToSlotJson as Record<string, string>;

/** Loose canonical form of a country name for roster matching. */
export function canonicalName(name: string): string {
  const ascii = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  const bare = ascii.replace(/[^a-z0-9]/g, "");
  return NAME_ALIASES[bare] ?? bare;
}

/** Bot slot names vs in-game country display names that differ. */
const NAME_ALIASES: Record<string, string> = {
  germanreich: "germany",
  germanempire: "germany",
  japaneseempire: "japan",
  empireofjapan: "japan",
  secondbrazilianrepublic: "brazil",
  unitedstatesofbrazil: "brazil",
  brazilianempire: "brazil",
  usa: "unitedstates",
  unitedstatesofamerica: "unitedstates",
  uk: "unitedkingdom",
  greatbritain: "unitedkingdom",
  ussr: "sovietunion",
  unionofsovietsocialistrepublics: "sovietunion",
  britishraj: "raj",
  britishindia: "raj",
  saf: "southafrica",
  repspain: "spanishrepublic",
  republicanspain: "spanishrepublic",
  manchuria: "manchukuo",
  manchoukuo: "manchukuo",
  chinesesoviet: "chinesesovietrepublic",
  mongol: "mongolia",
  mongolianpeoplesrepublic: "mongolia",
  siam: "thailand",
  kingdomofitaly: "italy",
  thirdfrenchrepublic: "france",
  frenchrepublic: "france",
  kingdomofhungary: "hungary",
  tsardomofbulgaria: "bulgaria",
  kingdomofbulgaria: "bulgaria",
  kingdomofromania: "romania",
  republicoffinland: "finland",
  kingdomofyugoslavia: "yugoslavia",
  kingdomofnorway: "norway",
  secondpolishrepublic: "poland",
  holland: "netherlands",
  slovakrepublic: "slovakia",
  independentstateofcroatia: "croatia",
  nationalistspain: "spain",
  spanishstate: "spain",
  republicofchina: "china",
  nationalistchina: "china",
  // The modern map's names for the bot's Czechia, the two Koreas and TFR's China, and KR's Australasia.
  czechrepublic: "czechia",
  peoplesrepublicofchina: "china",
  korea: "southkorea",
  koreadpr: "northkorea",
  commonwealthofaustralasia: "australasia",
};

/** All canonical keys a map nation answers to: its tag's bot slot name, its
 * map slot key and its display name. */
export function nationMatchKeys(tag: string, slotKey: string, name: string): Set<string> {
  const keys = new Set<string>([
    canonicalName(slotKey || name),
    canonicalName(name),
  ]);
  const slot = tagToSlot[tag];
  if (slot) keys.add(canonicalName(slot));
  return keys;
}
