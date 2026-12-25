// Effects that lead into another country, state or group of them, and what
// stands above the lines of what happens there.
import { asText, Block } from "./block.ts";
import { readable } from "./conditionScopes.ts";
import { asTitle, nameOf } from "./effectParts.ts";
import { samePlace } from "./focusMemory.ts";
import { paint, type Scope } from "./tooltip.ts";
import type { Here, Step, Words } from "./words.ts";

/** Keys of such a block that steer it and are not effects. */
const STEERING: ReadonlySet<string> = new Set([
  "limit", "tooltip", "random_select_amount", "display_individual_scopes", "include_invisible", "prioritize", "original_tag_to_check",
  "ignore_tooltip", "ai_will_do", "country_score", "break", "array", "value", "index",
]);

const COUNTRY: Scope = { kind: "country", tag: null };
const STATE: Scope = { kind: "state", id: null };
const PERSON: Scope = { kind: "character", name: null };
const OTHER: Scope = { kind: "other" };

/** What `every_x` and `random_x` go through, and what to call one of them. */
const GROUPS: Record<string, [Scope, string]> = {
  state: [STATE, "state"],
  owned_state: [STATE, "owned state"],
  controlled_state: [STATE, "controlled state"],
  owned_controlled_state: [STATE, "owned and controlled state"],
  core_state: [STATE, "core state"],
  claimed_state: [STATE, "claimed state"],
  neighbor_state: [STATE, "neighbor state"],
  country: [COUNTRY, "country"],
  other_country: [COUNTRY, "other country"],
  possible_country: [COUNTRY, "country, existing or not,"],
  neighbor_country: [COUNTRY, "neighbor country"],
  home_area_neighbor_country: [COUNTRY, "neighbor country in the home area"],
  enemy_country: [COUNTRY, "enemy country"],
  allied_country: [COUNTRY, "allied country"],
  occupied_country: [COUNTRY, "occupied country"],
  subject_country: [COUNTRY, "subject country"],
  faction_member: [COUNTRY, "faction member"],
  guaranteed_country: [COUNTRY, "guaranteed country"],
  country_with_original_tag: [COUNTRY, "country with the same original tag"],
  country_with_core: [COUNTRY, "country with a core here"],
  claimant: [COUNTRY, "country with a claim here"],
  character: [PERSON, "character"],
  unit_leader: [PERSON, "unit leader"],
  army_leader: [PERSON, "army leader"],
  navy_leader: [PERSON, "navy leader"],
  operative: [PERSON, "operative"],
  scientist: [PERSON, "scientist"],
  active_scientist: [PERSON, "active scientist"],
  military_industrial_organization: [OTHER, "military industrial organization"],
  purchase_contract: [OTHER, "purchase contract"],
  unit: [OTHER, "division"],
  country_division: [OTHER, "division"],
  country_army: [OTHER, "division"],
  state_division: [OTHER, "division in the state"],
  state_army: [OTHER, "division in the state"],
};

/** Never the country itself. */
const OTHERS = /^(other|(home_area_)?neighbor|enemy|allied|occupied|subject|guaranteed)_country$/;

/** Scopes whose name leaves out what they are, for a title of their own. */
const MADE_UP = /^(event_target|var|mio|sp):/i;

/** How many a script's "several, picked at random" are. */
const SEVERAL = (name: string) => `${name.replace(/y$/, "ie").replace(/,$/, "")}s`;

function groupTitle(all: boolean, group: string, block: Block, here: Here, words: Words): string {
  const { tip } = words;
  const count = words.memory.number(block.get("random_select_amount"), here.scope, here.prev);
  const [, name] = GROUPS[group];
  if (group === "country_with_original_tag") {
    const original = tip.scopeName(words.scopeOf(block.text("original_tag_to_check") ?? "ROOT", here));
    const line = all && original ? tip.line("EFFECT_EVERY_COUNTRY_WITH_ORIGINAL_TAG", { COUNTRY: original }) : undefined;
    if (line) return line.text;
  }
  if (count !== undefined) return `Up to ${paint(String(count), "Y")} ${SEVERAL(name)}, picked at random`;
  if (!all) return `A random ${name}`;
  return tip.line(`EFFECT_EVERY_${group.toUpperCase()}_STARTS`)?.text ?? `Every ${name}`;
}

/** `prioritize = { 1 2 }`: one of these when it can be. */
function preferred(block: Block, here: Here, words: Words): string {
  const names = (block.block("prioritize")?.items() ?? []).map((item) => words.tip.scopeName(words.scopeOf(asText(item) ?? "", here)));
  return names.length > 0 && names.every(Boolean) ? ` (${names.join(", ")} if possible)` : "";
}

function group(kind: string, block: Block, here: Here, words: Words): Step | null {
  const [, how, name] = /^(every|random|all)_(.+)$/.exec(kind) ?? [];
  if (!name || !Object.hasOwn(GROUPS, name)) return null;
  const own = words.tip.bound(block.get("tooltip"), here.scope, here.prev);
  const scope: Scope = { ...GROUPS[name][0] };
  if (scope.kind === "country" && OTHERS.test(name)) scope.besides = here.scope;
  const title = own?.text ?? groupTitle(how !== "random", name, block, here, words) + preferred(block, here, words);
  return {
    scope,
    title: asTitle(title),
    skip: STEERING,
    // The mod's own title already says who is meant.
    limit: own ? undefined : block.block("limit"),
  };
}


/** `create_dynamic_country = { original_tag = X … }`: what is inside happens
 * to the country that comes into being. */
function newCountry(block: Block, here: Here, words: Words): Step {
  const model = words.scopeOf(block.text("copy_tag") ?? block.text("original_tag") ?? "", here);
  const name = model.kind === "country" ? words.tip.scopeName(model) : null;
  return {
    scope: { kind: "country", tag: null, label: "the new country" },
    title: `A new country comes into being${name ? `, after the model of ${paint(name, "Y")}` : ""}:`,
    skip: NEW_COUNTRY_WORDS,
  };
}
const NEW_COUNTRY_WORDS: ReadonlySet<string> = new Set(["original_tag", "copy_tag", "reserve_dynamic_country"]);

export function effectScope(key: string, block: Block, here: Here, words: Words): Step | null {
  if (/^create_dynamic_country$/i.test(key)) return newCountry(block, here, words);
  const many = group(key.toLowerCase(), block, here, words);
  if (many) return many;
  const scope = words.scopeOf(key, here);
  const name = words.tip.scopeName(scope);
  if (scope.kind === "other") {
    if (!MADE_UP.test(key)) return null;
    // Designers and special projects always go by the same id.
    if (/^(mio|sp):/i.test(key)) return { scope: OTHER, title: `${paint(nameOf(key, here, words) ?? "", "Y")}:`, skip: STEERING };
    const [who, known] = [guess(block), readable(key.replace(/^.*[.:]/, ""))];
    const title = known === null ? `A ${who.kind} chosen during the game:` : `${paint(known, "Y")} (chosen during the game):`;
    return { scope: who, title, skip: STEERING };
  }
  // `ROOT = { … }` where ROOT is spoken of already.
  if (/^this$/i.test(key) || samePlace(scope, here.scope) === true) return { scope, title: null, skip: STEERING };
  const title = name ?? `that ${scope.kind === "character" ? "person" : scope.kind}`;
  return { scope, title: `${paint(title.charAt(0).toUpperCase() + title.slice(1), "Y")}:`, skip: STEERING };
}

/** Of a saved target nobody knows, its effects tell whether it is a state. */
function guess(block: Block): Scope {
  const about = /state|building|resource|core_of|claim_by|compliance|resistance|infrastructure/;
  // These are done by a country, or lead from one to its states.
  const byCountry = /^(transfer_state|(add|remove)_state_(core|claim)|set_state_(owner|controller)|add_offsite_building|(give|remove)_resource_rights|(every|random|all)_(?!neighbor).*state|capital_scope)$/i;
  return block.keys.some((key) => key !== null && about.test(key.toLowerCase()) && !byCountry.test(key)) ? STATE : COUNTRY;
}
