// The game's own rule numbers. Mods change them in their "defines" files,
// so they are read from there; the values below are the base game's.
import type { GameFiles } from "./gameFiles.ts";

export interface GameRules {
  partyStability: number;
  warStability: number;
  offensiveWarSupport: number;
  defensiveWarSupport: number;
  tensionWarSupport: number;
  prideOfTheFleetWarSupport: number;
  infrastructureResources: number;
  defaultStability: number;
  defaultWarSupport: number;
  /** Days one point of a national focus's cost stands for. */
  focusPointDays: number;
}

const DEFINES: Record<string, keyof GameRules> = {
  BASE_STABILITY_PARTY_POPULARITY_FACTOR: "partyStability",
  BASE_STABILITY_WAR_FACTOR: "warStability",
  // The game's own spelling.
  WAR_SUPPORT_OFFNSIVE_WAR: "offensiveWarSupport",
  WAR_SUPPORT_DEFENSIVE_WAR: "defensiveWarSupport",
  WAR_SUPPORT_TENSION_IMPACT: "tensionWarSupport",
  INFRASTRUCTURE_RESOURCE_BONUS: "infrastructureResources",
  DEFAULT_STABILITY: "defaultStability",
  DEFAULT_WAR_SUPPORT: "defaultWarSupport",
  FOCUS_POINT_DAYS: "focusPointDays",
};

export async function loadRules(files: GameFiles): Promise<GameRules> {
  const rules: GameRules = {
    partyStability: 0.15,
    warStability: -0.2,
    offensiveWarSupport: -0.2,
    defensiveWarSupport: 0.2,
    tensionWarSupport: 0.4,
    prideOfTheFleetWarSupport: 0.05,
    infrastructureResources: 0.15,
    defaultStability: 0.5,
    defaultWarSupport: 0.5,
    focusPointDays: 7,
  };
  const pattern = new RegExp(`\\b(${Object.keys(DEFINES).join("|")})\\s*=\\s*(-?\\d*\\.?\\d+)`, "g");
  const decoder = new TextDecoder();
  for (const bytes of await files.readAll(files.inLoadOrder(files.list("common/defines", ".lua")))) {
    const text = decoder.decode(bytes).replace(/--.*$/gm, "");
    for (const [, name, value] of text.matchAll(pattern)) rules[DEFINES[name]] = Number(value);
  }
  for (const file of await files.parseFolder("common/modifiers", { pride_of_the_fleet_country: true })) {
    const bonus = file.block("pride_of_the_fleet_country")?.number("war_support_factor");
    if (bonus !== undefined) rules.prideOfTheFleetWarSupport = bonus;
  }
  return rules;
}
