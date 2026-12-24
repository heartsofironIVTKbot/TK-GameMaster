// Everything the mod files say about countries: spirits, traits, ideologies,
// puppet types, landmarks, pictures and colors.
import { USUAL_RESOURCES } from "../../data/resources.ts";
import { asText, Block } from "./block.ts";
import { loadColors, readColor, toHex, type CountryColors } from "./colors.ts";
import { cleanPath, parseGameFile, type GameFiles } from "./gameFiles.ts";
import { Localisation } from "./localisation.ts";
import { loadRules, type GameRules } from "./rules.ts";

export interface IdeaDefinition {
  id: string;
  /** country, hidden_ideas, economy, political_advisor, … */
  category: string;
  block: Block;
}

export interface PuppetType {
  /** The game paints this kind of subject in its overlord's color. */
  usesOverlordColor: boolean;
  /** Real puppets get "British Malaya" style names; dominions keep their own. */
  isPuppet: boolean;
  modifier: Block | null;
}

export interface Landmark {
  /** Only these countries get the bonus; empty means whoever holds it. */
  countries: Set<string>;
  modifiers: Block;
}

export interface Ideology {
  name: string;
  color: string;
  family: "democratic" | "fascism" | "communism" | "nonAligned";
}

export interface ScriptedText {
  key: string;
  trigger: Block | null;
}

export interface Definitions {
  files: GameFiles;
  loc: Localisation;
  ideas: Map<string, IdeaDefinition>;
  /** Idea categories shown in the national spirits row. */
  spiritCategories: Set<string>;
  /** Idea categories that are laws, where a country always has one. */
  lawCategories: Set<string>;
  dynamicModifiers: Map<string, Block>;
  traits: Map<string, Block>;
  ideologies: Map<string, Ideology>;
  puppetTypes: Map<string, PuppetType>;
  landmarks: Map<string, Landmark>;
  /** Resource → what players call it, in the game's order. */
  resources: Map<string, string>;
  /** Sprite name → texture path. */
  sprites: Map<string, string>;
  scriptedText: Map<string, ScriptedText[]>;
  scriptedTriggers: Map<string, Block>;
  /** Game rule → the option used when nobody changed it. */
  defaultRules: Map<string, string>;
  colors: CountryColors;
  rules: GameRules;
}

/** Mods add their own ideologies. The site groups them into four families;
 * a sub-ideology the base game also uses decides, then the name does. */
const FAMILY_BY_NAME: Record<string, Ideology["family"]> = {
  democratic: "democratic", fascism: "fascism", communism: "communism", neutrality: "nonAligned",
  social_democrat: "democratic", social_liberal: "democratic", market_liberal: "democratic",
  social_conservative: "democratic", authoritarian_democrat: "nonAligned", paternal_autocrat: "nonAligned",
  national_populist: "fascism", syndicalist: "communism", radical_socialist: "communism", totalist: "communism",
  totalitarian_socialist: "communism", communist: "communism", libertarian_socialist: "communism",
  conservative: "democratic", nationalist: "fascism", fascist: "fascism", national_socialist: "fascism",
};

function guessFamily(key: string, block: Block): Ideology["family"] {
  const known = FAMILY_BY_NAME[key];
  if (known) return known;
  const words = [key, ...(block.block("types")?.keys ?? [])].join(" ").toLowerCase();
  if (/commun|social(?!_(dem|lib|con))|marx|lenin|stalin|anarch|syndic|left/.test(words)) return "communism";
  if (/fasc|nazi|national(ist|_pop)|ultra|falang/.test(words)) return "fascism";
  if (/democra|liberal|conserv|republic/.test(words)) return "democratic";
  return "nonAligned";
}

function* children(blocks: readonly Block[], section: string): IterableIterator<[string, Block]> {
  for (const file of blocks) {
    for (const group of file.blocks(section)) {
      for (const [key, value] of group.entries()) if (key !== null && value instanceof Block) yield [key, value];
    }
  }
}

function* topLevel(blocks: readonly Block[]): IterableIterator<[string, Block]> {
  for (const file of blocks) {
    for (const [key, value] of file.entries()) if (key !== null && value instanceof Block) yield [key, value];
  }
}

export interface Sprites {
  /** Sprite name → texture path. */
  textures: Map<string, string>;
  /** Texture path → pictures side by side in it. Only animated ones. */
  frames: Map<string, number>;
}

export async function loadSprites(files: GameFiles): Promise<Sprites> {
  const textures = new Map<string, string>();
  const exists = (texture: string | undefined) => texture !== undefined && files.findImage(texture) !== null;
  const frames = new Map<string, number>();
  const paths = files.inLoadOrder(files.list("interface", ".gfx", true));
  for (const bytes of await files.readAll(paths)) {
    for (const [key, group] of parseGameFile(bytes).entries()) {
      if (key?.toLowerCase() !== "spritetypes" || !(group instanceof Block)) continue;
      for (const sprite of group.values) {
        if (!(sprite instanceof Block)) continue;
        let name: string | undefined;
        let texture: string | undefined;
        let count = 1;
        for (const [field, value] of sprite.entries()) {
          const lower = field?.toLowerCase();
          if (lower === "name") name ??= asText(value);
          else if (lower === "texturefile") texture ??= asText(value);
          else if (lower === "noofframes") count = Number(asText(value));
        }
        // The last one counts, unless its picture was never made.
        if (name && texture && (!textures.has(name) || exists(texture) || !exists(textures.get(name)))) textures.set(name, texture);
        if (texture && Number.isInteger(count) && count > 1) frames.set(cleanPath(texture), count);
      }
    }
  }
  return { textures, frames };
}

async function loadScriptedText(files: GameFiles): Promise<Map<string, ScriptedText[]>> {
  const texts = new Map<string, ScriptedText[]>();
  const blocks = await files.parseFolder("common/scripted_localisation", { defined_text: true });
  for (const file of blocks) {
    for (const defined of file.blocks("defined_text")) {
      const name = defined.text("name");
      if (!name) continue;
      const options: ScriptedText[] = [];
      for (const option of defined.blocks("text")) {
        const key = option.text("localization_key") ?? option.text("localisation_key");
        if (key !== undefined) options.push({ key, trigger: option.block("trigger") ?? null });
      }
      if (options.length > 0) texts.set(name, options);
    }
  }
  return texts;
}

/** For things a mod gives no name: west_coast → West coast. */
export function plainName(key: string): string {
  const words = key.replace(/[_\s]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export async function loadDefinitions(files: GameFiles): Promise<Definitions> {
  const [
    loc, { textures: sprites }, scriptedText, colors, rules, tagFiles, ideaFiles, dynamicFiles, traitFiles, ideologyFiles, puppetFiles,
    buildingFiles, ruleFiles, triggerFiles, resourceFiles,
  ] = await Promise.all([
    Localisation.load(files),
    loadSprites(files),
    loadScriptedText(files),
    loadColors(files),
    loadRules(files),
    files.parseFolder("common/idea_tags"),
    files.parseFolder("common/ideas"),
    files.parseFolder("common/dynamic_modifiers"),
    files.parseFolder("common/country_leader"),
    files.parseFolder("common/ideologies"),
    files.parseFolder("common/autonomous_states"),
    files.parseFolder("common/buildings", { buildings: { "*": { country_modifiers: true } } }),
    files.parseFolder("common/game_rules", { "*": { default: { name: true } } }),
    files.parseFolder("common/scripted_triggers"),
    files.parseFolder("common/resources"),
  ]);

  const spiritCategories = new Set<string>();
  const lawCategories = new Set<string>();
  for (const [name, category] of children(tagFiles, "idea_categories")) {
    if (category.text("type") === "national_spirit" && category.text("hidden") !== "yes") spiritCategories.add(name);
  }
  if (spiritCategories.size === 0) spiritCategories.add("country");

  const ideas = new Map<string, IdeaDefinition>();
  for (const [category, group] of children(ideaFiles, "ideas")) {
    if (group.text("law") === "yes") lawCategories.add(category);
    for (const [id, block] of group.entries()) {
      if (id !== null && block instanceof Block) ideas.set(id, { id, category, block });
    }
  }

  const ideologies = new Map<string, Ideology>();
  for (const [key, block] of children(ideologyFiles, "ideologies")) {
    const color = readColor(block.get("color"));
    ideologies.set(key, {
      name: loc.get(key) || key,
      color: color ? toHex(color) : "#888888",
      family: guessFamily(key, block),
    });
  }

  const puppetTypes = new Map<string, PuppetType>();
  for (const file of puppetFiles) {
    for (const block of file.blocks("autonomy_state")) {
      const id = block.text("id");
      if (!id) continue;
      puppetTypes.set(id, {
        usesOverlordColor: block.text("use_overlord_color") === "yes",
        isPuppet: block.text("is_puppet") === "yes",
        modifier: block.block("modifier") ?? null,
      });
    }
  }

  const landmarks = new Map<string, Landmark>();
  for (const [key, block] of children(buildingFiles, "buildings")) {
    const bonus = block.block("country_modifiers");
    const modifiers = bonus?.block("modifiers");
    if (!bonus || !modifiers) continue;
    const countries = bonus.block("enable_for_controllers")?.items().map((tag) => asText(tag) ?? "") ?? [];
    landmarks.set(key, { countries: new Set(countries.filter(Boolean)), modifiers });
  }

  const resources = new Map<string, string>();
  for (const [key] of children(resourceFiles, "resources")) {
    // The game writes it aluminium, the site aluminum.
    const known = key === "aluminium" ? "aluminum" : key;
    resources.set(known, loc.get(`PRODUCTION_MATERIALS_${key.toUpperCase()}`) || loc.get(`country_resource_${key}`) || plainName(key));
  }
  if (resources.size === 0) for (const [key, { name }] of Object.entries(USUAL_RESOURCES)) resources.set(key, name);

  const defaultRules = new Map<string, string>();
  for (const [rule, block] of topLevel(ruleFiles)) {
    const option = block.block("default")?.text("name");
    if (option) defaultRules.set(rule, option);
  }

  return {
    files,
    loc,
    ideas,
    spiritCategories,
    lawCategories,
    dynamicModifiers: new Map(topLevel(dynamicFiles)),
    traits: new Map(children(traitFiles, "leader_traits")),
    ideologies,
    puppetTypes,
    landmarks,
    resources,
    sprites,
    scriptedText,
    scriptedTriggers: new Map(topLevel(triggerFiles)),
    defaultRules,
    colors,
    rules,
  };
}
