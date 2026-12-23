// Combines a save with the mod files into the nation cards the live map shows.
import { asText, Block } from "./block.ts";
import type { Definitions } from "./definitions.ts";
import { effectValues, visibleEffects, type Effect } from "./effects.ts";
import type { SaveCountry, SaveData, SaveParty } from "./saveData.ts";
import { finishText } from "./scriptedText.ts";

export interface SpiritTrait {
  id: string;
  name: string;
  effects: Effect[];
}

export interface NationSpirit {
  id: string;
  name: string;
  description: string;
  /** Texture path inside the game files. */
  icon: string | null;
  effects: Effect[];
  traits: SpiritTrait[];
}

export interface Nation {
  tag: string;
  name: string;
  /** Texture paths inside the game files; null when nothing was found. */
  flag: string | null;
  portrait: string | null;
  leaderName: string;
  ideology: { key: string; name: string; share: number; breakdown: Record<string, number> };
  stability: number;
  warSupport: number;
  spirits: NationSpirit[];
  industry: { civilianFactories: number; militaryFactories: number; navalDockyards: number };
  /** Resource → how much; every resource of the map is listed. */
  resources: Record<string, number>;
  armedForces: { divisions: number; fieldManpower: number; totalWarships: number; totalAircraft: number };
  capital: number | null;
  overlord: string | null;
}

/** Something a host should look at before publishing. */
export interface Doubt {
  /** The nation it is about, or null for the whole map. */
  tag: string | null;
  field: "name" | "leader" | "portrait" | "flag" | "color" | "ideology" | "stability" | "spirits" | "resources" | "states" | "mods";
  message: string;
}

const PLACEHOLDER = /placeholder/i;
type NameEnding = "" | "_ADJ" | "_DEF";

export class NationBuilder {
  readonly doubts: Doubt[] = [];
  private readonly save: SaveData;
  private readonly defs: Definitions;
  /** Spirits nearly every nation has; not worth listing. */
  private readonly everywhere = new Set<string>();
  /** Landmark buildings by the country holding them. */
  private readonly landmarks: ReadonlyMap<string, readonly string[]>;

  constructor(save: SaveData, defs: Definitions, landmarks: ReadonlyMap<string, readonly string[]>) {
    this.save = save;
    this.defs = defs;
    this.landmarks = landmarks;
    // A "spirit" nearly every nation has is a mod's bookkeeping (a rank, an
    // army cap), not something that tells nations apart.
    const holders = new Map<string, number>();
    for (const country of save.countries.values()) {
      const own = [...country.ideas, ...country.dynamicModifiers.map((modifier) => modifier.key)];
      for (const id of new Set(own)) holders.set(id, (holders.get(id) ?? 0) + 1);
    }
    for (const [id, count] of holders) {
      if (save.countries.size >= 15 && count > save.countries.size * 0.6) this.everywhere.add(id);
    }
    const hidden = [...this.everywhere].filter(
      (id) => defs.spiritCategories.has(defs.ideas.get(id)?.category ?? "") || defs.dynamicModifiers.get(id)?.text("icon"),
    );
    if (hidden.length > 0) {
      const titles = hidden.map((id) => defs.loc.get(id) || id).join(", ");
      this.doubts.push({ tag: null, field: "spirits", message: `Left out because nearly every nation has it: ${titles}.` });
    }
  }

  build(country: SaveCountry): Nation {
    const { tag } = country;
    const ruling = country.parties.find((party) => party.key === country.rulingParty);
    const flag = this.flag(country);
    if (!flag) this.doubt(tag, "flag", "No flag found in the mod files.");
    const spirits = this.spirits(country);
    const { stability, warSupport } = this.morale(country, ruling);
    const industry = { civilianFactories: 0, militaryFactories: 0, navalDockyards: 0 };
    for (const state of this.save.states) {
      if (state.owner !== tag) continue;
      industry.civilianFactories += state.buildings.industrial_complex ?? 0;
      industry.militaryFactories += state.buildings.arms_factory ?? 0;
      industry.navalDockyards += state.buildings.dockyard ?? 0;
    }
    const resources = Object.fromEntries(
      [...this.defs.resources.keys()].map((key) => [key, Math.round(country.resources[key] ?? country.resources[key === "aluminum" ? "aluminium" : key] ?? 0)]),
    );
    return {
      tag,
      name: this.name(country),
      flag,
      ...this.leader(country, ruling),
      ideology: this.ideology(country, ruling),
      stability,
      warSupport,
      spirits,
      industry,
      resources,
      armedForces: {
        divisions: country.divisions,
        fieldManpower: country.manpower,
        totalWarships: country.warships,
        totalAircraft: country.aircraft,
      },
      capital: country.capital,
      overlord: country.overlord,
    };
  }

  private doubt(tag: string, field: Doubt["field"], message: string): void {
    this.doubts.push({ tag, field, message });
  }

  /** Names are looked up from the most specific key to the plainest one. */
  private nameKeys(country: SaveCountry, ending: NameEnding): string[] {
    const { overlord, autonomy, rulingParty } = country;
    const keys: string[] = [];
    const master = overlord ? this.save.countries.get(overlord) : undefined;
    const bases = [country.cosmeticTag, country.tag, country.originalTag];
    for (const base of new Set(bases.filter((tag) => tag !== null))) {
      if (overlord && autonomy) {
        for (const tag of new Set([overlord, master?.originalTag ?? overlord])) {
          for (const party of new Set([master?.rulingParty, rulingParty])) {
            if (party) keys.push(`${base}_${tag}_${party}_${autonomy}`);
          }
          keys.push(`${base}_${tag}_${autonomy}`);
          for (const party of new Set([master?.rulingParty, rulingParty])) if (party) keys.push(`${base}_${tag}_${party}`);
          keys.push(`${base}_${tag}`);
        }
        if (rulingParty) keys.push(`${base}_${rulingParty}_${autonomy}`);
        keys.push(`${base}_${autonomy}`);
        if (this.defs.puppetTypes.get(autonomy)?.isPuppet) {
          if (rulingParty) keys.push(`${base}_${rulingParty}_subject`);
          keys.push(`${base}_subject`);
        }
      }
      if (rulingParty) keys.push(`${base}_${rulingParty}`);
      keys.push(base);
    }
    return keys.map((key) => key + ending);
  }

  private lookUpName(country: SaveCountry, ending: NameEnding): string | undefined {
    for (const key of this.nameKeys(country, ending)) {
      const line = this.defs.loc.get(key);
      if (!line) continue;
      const master = country.overlord ? this.save.countries.get(country.overlord) : undefined;
      const adjective = master ? this.lookUpName(master, "_ADJ") : undefined;
      const plain = this.lookUpPlain(country);
      return line
        .replace(/\$OVERLORDADJ\$/g, adjective ?? "")
        .replace(/\$NONIDEOLOGY\$/g, plain ?? "")
        .replace(/\$[A-Z]+\$/g, "")
        .trim();
    }
    return undefined;
  }

  private lookUpPlain(country: SaveCountry): string | undefined {
    return this.defs.loc.get(country.cosmeticTag) || this.defs.loc.get(country.tag) || this.defs.loc.get(country.originalTag);
  }

  /** "definite": the way it reads inside a sentence, "the German Reich". */
  readonly nameOf = (tag: string, form: "name" | "adjective" | "definite"): string | undefined => {
    const ending = form === "adjective" ? "_ADJ" : form === "definite" ? "_DEF" : "";
    const country = this.save.countries.get(tag);
    return (country && this.lookUpName(country, ending)) || this.defs.loc.get(tag + ending) || this.defs.loc.get(tag);
  };

  private finish(line: string, country: SaveCountry): { text: string; sure: boolean } {
    return line.includes("[") ? finishText(line, country, this.save, this.defs, this.nameOf) : { text: line, sure: true };
  }

  private name(country: SaveCountry): string {
    const found = this.lookUpName(country, "");
    if (!found) {
      this.doubt(country.tag, "name", "No name found in the mod files, so its three-letter code is shown.");
      return country.tag;
    }
    const { text, sure } = this.finish(found, country);
    if (!sure) this.doubt(country.tag, "name", "The mod builds this name during the game; check it.");
    return text || country.tag;
  }

  private leader(country: SaveCountry, ruling: SaveParty | undefined): { leaderName: string; portrait: string | null } {
    const leader = ruling?.leader;
    if (!leader) {
      this.doubt(country.tag, "leader", "No leader is set for the ruling party, so the game picks one at random.");
      return { leaderName: "", portrait: null };
    }
    const { text, sure } = this.finish(this.defs.loc.get(leader.name) ?? leader.name, country);
    if (!sure || /^[A-Z]{3}_\w+$/.test(text)) {
      this.doubt(country.tag, "leader", "The leader's name could not be read properly.");
    }
    const portrait = this.picture(leader.portrait, country.originalTag);
    if (!portrait) {
      this.doubt(
        country.tag,
        "portrait",
        leader.portrait ? "The leader's portrait is missing from the mod files." : "The game has no portrait for this leader.",
      );
    }
    return { leaderName: text, portrait };
  }

  /** A sprite name, a texture path or a bare file name → the texture. */
  private picture(reference: string | null, tag: string): string | null {
    if (!reference) return null;
    const { files, sprites } = this.defs;
    const path = sprites.get(reference) ?? (reference.startsWith("GFX_") ? undefined : reference);
    if (path === undefined) return null;
    if (path.includes("/") || path.includes("\\")) return files.findImage(path);
    return files.findImageByName("portraits", path, tag) ?? files.findImageByName("gfx/leaders", path, tag);
  }

  private flag(country: SaveCountry): string | null {
    const party = country.rulingParty;
    const names = [country.cosmeticTag, country.tag, country.originalTag].filter((tag) => tag !== null);
    for (const folder of ["gfx/flags", "gfx/flags/medium", "gfx/flags/small"]) {
      for (const name of new Set(names)) {
        const found =
          (party && this.defs.files.findImage(`${folder}/${name}_${party}.tga`)) ||
          this.defs.files.findImage(`${folder}/${name}.tga`);
        if (found) return found;
      }
    }
    return null;
  }

  private ideology(country: SaveCountry, ruling: SaveParty | undefined): Nation["ideology"] {
    const key = country.rulingParty ?? "";
    const known = this.defs.ideologies.get(key);
    if (!known) this.doubt(country.tag, "ideology", `The mod files do not describe the ideology "${key}".`);
    return {
      key,
      name: known?.name ?? key,
      share: Math.round(ruling?.popularity ?? 0),
      breakdown: Object.fromEntries(country.parties.map((party) => [party.key, Math.round(party.popularity)])),
    };
  }

  private spirits(country: SaveCountry): NationSpirit[] {
    const { defs } = this;
    const spirits: NationSpirit[] = [];
    const unsure: string[] = [];
    const nameless: string[] = [];
    const add = (id: string, block: Block, values: [string, number][]) => {
      const nameKey = block.text("name");
      const written = defs.loc.get(nameKey) ?? defs.loc.get(id);
      if (written === undefined) nameless.push(id);
      const title = this.finish(written ?? this.nameFromId(id), country);
      const about = this.finish(defs.loc.get(nameKey ? `${nameKey}_desc` : "") ?? defs.loc.get(`${id}_desc`) ?? "", country);
      if (!title.sure || !title.text) unsure.push(id);
      spirits.push({
        id,
        name: title.text || id,
        description: about.text,
        icon: this.spiritIcon(id, block),
        effects: visibleEffects(values, defs.loc),
        traits: (block.block("traits")?.items() ?? []).map((item) => this.trait(asText(item) ?? "", country)),
      });
    };
    for (const id of country.ideas) {
      const idea = defs.ideas.get(id);
      if (idea && defs.spiritCategories.has(idea.category) && !this.everywhere.has(id)) add(id, idea.block, effectValues(idea.block, country.variables));
    }
    for (const modifier of country.dynamicModifiers) {
      const block = defs.dynamicModifiers.get(modifier.key);
      // Without an icon the game keeps a dynamic modifier out of sight.
      if (block && modifier.enabled && block.get("icon") !== undefined && !this.everywhere.has(modifier.key)) {
        add(modifier.key, block, effectValues(block, country.variables, modifier.values));
      }
    }
    if (unsure.length > 0) {
      this.doubt(country.tag, "spirits", `${unsure.length} spirit name(s) are chosen by the mod during the game: ${unsure.join(", ")}.`);
    }
    if (nameless.length > 0) {
      this.doubt(country.tag, "spirits", `The mod gives no name for: ${nameless.join(", ")}. A readable one was made up.`);
    }
    return spirits;
  }

  /** Mods sometimes copy a spirit under a new id and forget to name it. The
   * original's name is then the best one; otherwise the id is made readable. */
  private nameFromId(id: string): string {
    const parts = id.split("_");
    for (let keep = parts.length - 1; keep >= Math.max(2, parts.length - 3); keep--) {
      const original = this.defs.loc.get(parts.slice(0, keep).join("_"));
      if (original) return original;
    }
    const words = (/^[A-Z][A-Z0-9]{2}$/.test(parts[0]) ? parts.slice(1) : parts).join(" ").trim();
    return words.charAt(0).toUpperCase() + words.slice(1);
  }

  private trait(id: string, country: SaveCountry): SpiritTrait {
    const block = this.defs.traits.get(id);
    return {
      id,
      name: this.finish(this.defs.loc.get(id) ?? id, country).text || id,
      effects: block ? visibleEffects(effectValues(block, country.variables), this.defs.loc) : [],
    };
  }

  private spiritIcon(id: string, block: Block): string | null {
    const { files, sprites } = this.defs;
    for (const field of ["icon", "picture"]) {
      const icon = block.text(field);
      if (!icon || PLACEHOLDER.test(icon)) continue;
      for (const sprite of [icon, `GFX_idea_${icon}`, `GFX_${icon}`]) {
        const texture = sprites.get(sprite);
        const found = texture ? files.findImage(texture) : null;
        if (found) return found;
      }
      const direct = icon.includes("/") ? files.findImage(icon) : null;
      if (direct) return direct;
    }
    const own = sprites.get(`GFX_idea_${id}`);
    return (
      (own ? files.findImage(own) : null) ??
      files.findImage(`gfx/interface/ideas/idea_${id}.dds`) ??
      files.findImage(`gfx/interface/ideas/${id}.dds`)
    );
  }

  /** Stability and war support are not in the save as shown on screen, only
   * their base values. The rest is added up the way the game does it. */
  private morale(country: SaveCountry, ruling: SaveParty | undefined): { stability: number; warSupport: number } {
    const { defs } = this;
    const { rules } = defs;
    let stability = country.stability;
    let warSupport = country.warSupport;
    let popularityFactor = 1;
    let warPenalty = rules.warStability;
    const apply = (values: readonly [string, number][]) => {
      for (const [key, value] of values) {
        if (key === "stability_factor") stability += value;
        else if (key === "war_support_factor") warSupport += value;
        else if (key === "party_popularity_stability_factor") popularityFactor += value;
        else if (key === "war_stability_factor") warPenalty += value;
        else if (key === "offensive_war_stability_factor" && country.attacking) stability += value;
        else if (key === "defensive_war_stability_factor" && country.defending) stability += value;
      }
    };
    const applyTrait = (id: string) => {
      const block = defs.traits.get(id);
      if (block) apply(effectValues(block, country.variables));
    };

    for (const id of country.ideas) {
      const idea = defs.ideas.get(id);
      if (idea) {
        apply(effectValues(idea.block, country.variables));
        for (const trait of idea.block.block("traits")?.items() ?? []) applyTrait(asText(trait) ?? "");
      }
    }
    for (const advisor of country.advisors) advisor.traits.forEach(applyTrait);
    for (const modifier of country.dynamicModifiers) {
      const block = defs.dynamicModifiers.get(modifier.key);
      if (block && modifier.enabled) apply(effectValues(block, country.variables, modifier.values));
    }
    for (const trait of ruling?.leader?.traits ?? []) applyTrait(trait);
    const puppet = country.autonomy ? defs.puppetTypes.get(country.autonomy)?.modifier : null;
    if (puppet && country.overlord) apply(effectValues(puppet, country.variables));
    for (const building of this.landmarks.get(country.tag) ?? []) {
      const landmark = defs.landmarks.get(building);
      if (landmark && (landmark.countries.size === 0 || landmark.countries.has(country.tag))) {
        apply(effectValues(landmark.modifiers, country.variables));
      }
    }
    stability += ((ruling?.popularity ?? 0) / 100) * rules.partyStability * Math.max(0, popularityFactor);
    if (country.prideOfTheFleet) warSupport += rules.prideOfTheFleetWarSupport;
    warSupport += this.save.tension * rules.tensionWarSupport;
    if (country.attacking || country.defending) {
      stability += Math.min(0, warPenalty);
      warSupport += country.defending ? rules.defensiveWarSupport : rules.offensiveWarSupport;
      this.doubt(country.tag, "stability", "At war: losses and bombing also move stability and war support, so these may be a few points off.");
    }
    // The game cuts off decimals; the small nudge keeps 0.7 × 100 from
    // becoming 69.
    const percent = (value: number) => Math.max(0, Math.min(100, Math.floor(value * 100 + 1e-6)));
    return { stability: percent(stability), warSupport: percent(warSupport) };
  }
}
