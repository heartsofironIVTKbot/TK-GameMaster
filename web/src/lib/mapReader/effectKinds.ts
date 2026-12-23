// The sentence for each kind of effect, in the game's own words where it has
// them (localisation/english/effects_l_english.yml). Each table has a file of
// its own; effectScopes.ts steps into other countries, states and people.
import { LAND_EFFECTS } from "./effectsOnLand.ts";
import { NATION_EFFECTS } from "./effectsOnNations.ts";
import { FORCE_EFFECTS } from "./effectsOnForces.ts";
import { IDEA_EFFECTS } from "./effectsOnIdeas.ts";
import { SCRIPT_EFFECTS } from "./effectsInScript.ts";
import type { Kind } from "./words.ts";

export { effectScope } from "./effectScopes.ts";

/** The game itself shows nothing for these. */
export const SILENT_EFFECTS: ReadonlySet<string> = new Set([
  "limit", "log", "ai_chance", "add_ai_strategy", "force_update_dynamic_modifier", "play_song", "scoped_play_song", "sound_effect",
  "set_country_flag", "clr_country_flag", "modify_country_flag", "set_global_flag", "clr_global_flag", "modify_global_flag",
  "clr_state_flag", "modify_state_flag", "set_character_flag", "clr_character_flag", "modify_character_flag",
  "set_unit_leader_flag", "clr_unit_leader_flag", "modify_unit_leader_flag", "set_mio_flag", "clr_mio_flag", "set_project_flag",
  "clear_global_event_target", "clear_global_event_targets", "print_variables", "randomize_variable", "randomize_weather",
  "activate_shine_on_focus", "force_update_map_mode", "deactivate_shine_on_focus", "mark_focus_tree_layout_dirty", "mark_technology_tree_layout_dirty",
  "goto_province", "goto_state", "set_entity_movement", "set_entity_scale", "set_entity_rotation", "set_entity_animation", "set_entity_position",
  "create_entity", "destroy_entity", "remove_entity", "recalculate_unlocked_decisions",
]);

export const EFFECT_KINDS: Readonly<Record<string, Kind>> = {
  ...SCRIPT_EFFECTS, ...IDEA_EFFECTS, ...NATION_EFFECTS, ...LAND_EFFECTS, ...FORCE_EFFECTS,
};
