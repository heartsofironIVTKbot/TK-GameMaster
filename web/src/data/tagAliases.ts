// Modern-day maps share one drawing, whose tags aren't always the mod's own.
// Map tag -> the mod's tag; also read by scripts/builtInMaps.mjs.

/**
 * Map-tag remaps for the modern variants (see ``ScenarioDefinition.tagAliases``).
 *
 * The canonical modern map is Millennium Dawn's. Novum Vexillum renames many
 * tags for the same real-world territory (INS for Indonesia, NGA for Nigeria,
 * PRC for mainland China while its CHI is Taiwan/ROC), so clicking those
 * nations must resolve to the NV entry. The Fire Rises shares most of those
 * renames but diverges elsewhere (alternate-history factions), so only the
 * confident same-territory mappings are listed; unmapped tags render the
 * deterministic fallback card instead of wrong country data.
 */
export const NV_TAG_ALIASES: Record<string, string> = {
  // China split: map CHI = mainland, map TAI = Taiwan/ROC.
  CHI: "PRC",
  TAI: "CHI",
  // NV reuses several MD tags for DIFFERENT territories — these redirect the
  // map tag to NV's tag for the same real-world territory.
  AFG: "TAL", // Afghanistan (NV's AFG is the Northern Alliance faction)
  BAR: "BRB", // Barbados (NV's BAR is Bahrain)
  CAM: "CMR", // Cameroon (NV's CAM is Cambodia)
  MAL: "MLI", // Mali (NV's MAL is Malaysia)
  MAU: "MRT", // Mauritania (NV's MAU is Mauritius)
  MRT: "MAU", // Mauritius (swap with above)
  MAC: "MCU", // Macau (NV's MAC is Macedonia)
  SHA: "WES", // Sahrawi (NV's SHA is Shanghai)
  SMA: "SAN", // San Marino (NV's SMA is Samogitia)
  JUB: "JVA", // Allied Somali Forces (NV's JUB is Jubaland)
  // Same territory, different tag spelling.
  IND: "INS", // Indonesia
  NIG: "NGA", // Nigeria
  NRY: "NOR", // Norway
  MAY: "MAL", // Malaysia
  TNZ: "TZN", // Tanzania
  MOZ: "MZB", // Mozambique
  TRK: "TMS", // Turkmenistan
  AZE: "AZR", // Azerbaijan
  FAO: "FAI", // Faroe Islands
  SWA: "SWZ", // Swaziland
  STK: "SKN", // Saint Kitts and Nevis
  TUL: "TUV", // Tuvalu
  GRA: "GND", // Grenada
  ANT: "BAS", // Antigua and Barbuda
  BFA: "VOL", // Burkina Faso
  CDI: "IVO", // Côte d'Ivoire
  VIE: "VIN", // Vietnam
  CNG: "RCG", // Republic of the Congo
  DRC: "COG", // DR Congo
  NKO: "PRK", // North Korea
  AGL: "ANG", // Angola
  ADO: "AND", // Andorra
  BEN: "DAH", // Benin
  BHR: "BAR", // Bahrain
  BUR: "BRD", // Burundi
  CBD: "CAM", // Cambodia
  DMI: "DMN", // Dominica
  EGU: "EQG", // Equatorial Guinea
  FYR: "MAC", // North Macedonia
  GAH: "GHA", // Ghana
  GUB: "GNB", // Guinea-Bissau
  GUI: "GNA", // Guinea
  GUY: "GYA", // Guyana
  HKG: "HKN", // Hong Kong
  KAR: "KRN", // Karen State
  MIC: "FSM", // Micronesia
  MLV: "MOL", // Moldova
  MNC: "MOC", // Monaco
  NAM: "NMB", // Namibia
  NKR: "NGK", // Artsakh
  NPM: "NEP", // Nepal (map tag is the Maoist faction; NV has unified Nepal)
  PAP: "PNG", // Papua New Guinea
  PAU: "PLU", // Palau
  SIN: "SIG", // Singapore
  SRI: "SRL", // Sri Lanka
  VER: "CAB", // Cabo Verde
  WAA: "WAS", // Wa State
};

export const TFR_TAG_ALIASES: Record<string, string> = {
  // China split: map CHI = mainland, map TAI = Taiwan/ROC.
  CHI: "PRC",
  TAI: "CHI",
  // TFR repurposes many MD tags (alternate-history factions): redirect the
  // map tag to TFR's tag for the same territory where one exists.
  ABK: "KKP", // Abkhazia (TFR's ABK is the Sadrist Movement)
  CAM: "CMR", // Cameroon (TFR's CAM is Cambodia)
  MAL: "MLI", // Mali (TFR's MAL is Malaysia)
  MAU: "MRT", // Mauritania (TFR's MAU is Mauritius)
  MRT: "MAU", // Mauritius (swap with above)
  SHA: "WES", // Sahrawi (TFR's SHA is the Chinese Red Army)
  VER: "CAB", // Cabo Verde (TFR's VER is a US military command)
  GRA: "GND", // Grenada (TFR's GRA is Georgia)
  KAR: "KNU", // Karen State (TFR's KAR is Galicia)
  IND: "INS", // Indonesia
  NIG: "NGA", // Nigeria
  NRY: "NOR", // Norway
  MAY: "MAL", // Malaysia
  AZE: "AZR", // Azerbaijan
  TRK: "TMS", // Turkmenistan
  MOZ: "MZB", // Mozambique
  NAM: "NMB", // Namibia
  MLV: "MOL", // Moldova
  BFA: "VOL", // Burkina Faso
  BEN: "DAH", // Benin
  BUR: "BRD", // Burundi
  CBD: "CAM", // Cambodia
  EGU: "EQG", // Equatorial Guinea
  GUB: "GNB", // Guinea-Bissau
  GUI: "GNA", // Guinea
  GUY: "GYA", // Guyana
  NKR: "NGK", // Artsakh
  MIC: "FSM", // Micronesia
  TNZ: "TZN", // Tanzania
  VIE: "VIN", // Vietnam
  SRI: "SRL", // Sri Lanka
  HKG: "HKN", // Hong Kong
  FYR: "MAC", // North Macedonia
  SIN: "SIG", // Singapore
  PAP: "PNG", // Papua New Guinea
  WAA: "WAT", // Wa State
  NKO: "PRK", // North Korea
  NPM: "NEP", // Nepal
  CNG: "RCG", // Republic of the Congo
  DRC: "COG", // DR Congo
  GAH: "GHA", // Ghana
  POL: "PLD", // Poland (TFR's POL has no land)
};
