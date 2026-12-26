import { customScenario } from "@/data/scenarioData";
import { SCHEDULE_MODES, modeOption, type ScheduleModeOption } from "@/lib/scheduleOptions";
import type { ModMode } from "./modMode.ts";

/** The mode with its map, for the pages that offer or show one. */
const optionOf = ({ value, label, category, map }: ModMode): ScheduleModeOption => ({ value, label, category, scenarioId: customScenario(map) });

/** GameMaster's own modes, then those that came with a mod. */
export const allModes = (own: readonly ModMode[]): ScheduleModeOption[] => [...SCHEDULE_MODES, ...own.map(optionOf)];

export function modeAmong(value: string | null | undefined, own: readonly ModMode[]): ScheduleModeOption | null {
  const found = own.find((mode) => mode.value === value);
  return found ? optionOf(found) : modeOption(value);
}
