/**
 * The Great Game 2026 ruleset, as written in the official Google Doc (host and
 * referees Tommy and Niko). Shown in full on the front page (/greatgame#ruleset);
 * the rules to discuss before the draft also show in the draft room's Rules
 * panel. The draft locks are enforced by the draft itself (lib/greatGame R56_DRAFT_LOCKS).
 */

export const GG_RULESET_DOC = "https://docs.google.com/document/d/1B991FGXLUIKpWgUjODq_OD3hT2ON_i7hcwBpCDApMiM/edit?usp=sharing";

export const GG_RULESET_HOSTS = "Tommy & Niko";

/** The short sections at the top: win conditions and the minor nation draft. */
export const GG_RULESET_INTRO: { title: string; items: string[] }[] = [
  {
    title: "Win conditions",
    items: [
      "The game will run for a maximum of 6-8 hours (give or take)",
      "Game will start at approximately 17:00 CET (Central European Time)",
      "At approximately 23:00 CET, Tommy and the community will decide which team has won",
      "Tommy and his chat will decide who is the champion.",
      "Sudden death will start if no winning team can be decided on by these win conditions, where all teams would fight until there is a clear winner (Tommy decides when or if at all sudden death is started)",
    ],
  },
  {
    title: "Minor nation draft",
    items: [
      "Austria can only be chosen by Germany",
      "Manchuria can only be chosen by Japan",
      "Yugoslavia can only be chosen by Italy",
      "Game-start puppets which are picked (or banned) are made independent, if their overlord picks them then they can choose to maintain the puppet",
      "Players can elect to have either the vanilla or rt56 focus tree if the option exists",
      "Japan will have the option of annexing Manchukuo and Mengkukuo day 1 with 50% compliance",
    ],
  },
];

/** `phoneHide`: columns (by index) left out on a phone, where the rest still say it. */
export const GG_FACTORY_BOOSTS: { head: string[]; rows: string[][]; phoneHide?: number[] } = {
  head: ["Nation", "Starting factories", "Suggested boost", "Total factories"],
  phoneHide: [1],
  rows: [
    ["Italy", "22 civs – 19 mils", "7 civs 4 mils", "29 civs – 23 mils"],
    ["UK", "29 civs – 14 mils", "4 civs 5 mils", "33 civs – 19 mils"],
    ["Japan", "26 civs – 19 mils", "4 civs 3 mils", "30 civs – 22 mils"],
    ["France", "34 civs – 12 mils", "5 mils", "34 civs – 17 mils"],
    ["Germany", "34 civs – 28 mils", "None", "34 civs – 28 mils"],
    ["USA", "128 civs – 12 mils", "None", "128 civs – 12 mils"],
    ["Soviet Union", "46 civs – 33 mils", "None", "46 civs – 33 mils"],
  ],
};

export const GG_WAR_TIMELINE: { head: string[]; rows: string[][] } = {
  head: ["Date", "Key unlocks & restrictions"],
  rows: [
    ["July 1st, 1937", "Minor players can go to war with TWO AI-countries; Italy allowed to declare on Yugo if it is AI; Japan allowed to declare on China if it is AI."],
    [
      "July 1st, 1939",
      "No PvP wars before this date; Major players can justify and join/declare wars; Focuses/decisions/events that will/might lead to war with a player allowed.",
    ],
  ],
};

/** A rule; `discuss`: to be highlighted and discussed before the draft with Tommy and the team captains. */
export interface GGRule {
  text: string;
  sub?: string[];
  discuss?: boolean;
}

/** The numbered rules (1 to 79, numbered straight through the groups). */
export const GG_RULES: { title: string; rules: GGRule[] }[] = [
  {
    title: "Host-related and refereeing",
    rules: [
      { text: "Tommy’s decision is final and he reserves the right to overrule any rule at any time during the game" },
      { text: "The game will run at speed 4 up until player wars begin, at which point it will generally run at speed 3 (or even 2 speed). There will be intermittent 5-minute breaks throughout the game" },
      { text: "The game can be paused at any time by game organizers/Tommy at any time with valid reason." },
      {
        text: "Proven unsportsmanlike behaviour, e.g. exploiting, intentional rule-breaking, meming, bullying, etc., determined by the referees - Tommy and Niko - will result in receiving a violation point.",
        sub: [
          "Players may receive up to 3 violation points. Upon receiving 3rd one, player will be permanently kicked from the game and will be replaced by a player from reserves.",
          "Players may receive 1, 2 or 3 violation points all at once depending on severity of the breach.",
          "Examples of exploits which may result in an instant ban (but are not limited to): silent naval invasions; cancelling force attack/last stand; continuous focus production buffs; printing manpower; coastal designer 1 module refit; planning bonus on naval invasions; air volunteers cancelling naval combat; renaming templates to civil war/focus templates; teleporting.",
        ],
      },
      { text: "A violation point will be given for continuously lagging or desyncing. You will only have 1 chance to fix this before being kicked from the game and a stand-in player taking over" },
      { text: "All game-start guarantees will be removed" },
      { text: "AI will follow their historical paths", discuss: true },
    ],
  },
  {
    title: "General",
    rules: [
      { text: "Keep all text/voice clean, the game is being streamed" },
      { text: "Teams can ask for a time-out and must give their reason to Tommy in VC, who then decides what to do" },
      { text: "You can pause the game, but you must tell the host why, e.g. you experience a game-ruining bug. ONLY the host can unpause unless you have permission to (if at war, all players need to be ready for unpause)" },
      { text: "No manually releasing countries (no puppet spamming for factories)" },
      { text: "Players that are annexed/puppeted will be removed from the game" },
    ],
  },
  {
    title: "Banned actions",
    rules: [
      {
        text: "No exploits (Silent Naval Invasions, using ghost ships in naval battle, printing tanks, assigning mutually exclusive traits/advisors, permanently licensing equipment with temporary buffs attached, preemptively changing designs/templates for spawned-in units etc.).",
      },
      { text: "No \"no garrison\" occupation law or boosting of resistance by intentional unequipping garrisons." },
      { text: "No using the international market." },
      { text: "Airframe exploit is not allowed under any case." },
    ],
  },
  {
    title: "Alliances",
    rules: [
      { text: "Each team has its own faction. If they do not immediately start in the same faction, players must join their team’s faction by January 1st 1939." },
      { text: "AI can only join a faction before January 1st 1939 through focuses, events or decisions, un-puppeted ai must be kicked before any player war." },
    ],
  },
  {
    title: "Diplo/Trade/Industry",
    rules: [
      { text: "No guaranteeing before January 1st 1939." },
      { text: "Lend-leasing is only allowed between players in the same team." },
      { text: "No deleting civilian or military factories." },
      { text: "Can only buy as many resources as needed. i.e. no deliberate boosting (trade backs are allowed)." },
      { text: "Cannot send ‘money’ to other players." },
      { text: "Cannot use state transfer tool to transfer starting cored land to other players." },
      { text: "Constant equipment conversion is banned (Cannot produce equipment that is currently being converted, i.e. producing base while converting to a final design)." },
      { text: "Airbase access is banned." },
      { text: "No wars between members of the same team." },
      { text: "No white peace or offers to capitulate." },
      { text: "No embargoing, no imposing naval blockade." },
    ],
  },
  {
    title: "Focus/Decision/Event",
    rules: [
      { text: "Focuses/decisions/events that will/might lead to war with a player are not allowed before July 1st 1939, except for the Japan-China war, or the Italy-Yugo war (if applicable)" },
      { text: "Focuses/decisions/events that annex or puppet a player are not allowed" },
    ],
  },
  {
    title: "Spies",
    rules: [
      { text: "No coups, propaganda, or boosting ideology in players without permission from that player" },
      { text: "You can create collaboration governments on AI AND players." },
      { text: "No tech stealing" },
    ],
  },
  {
    title: "War",
    rules: [
      { text: "No military access or docking rights to any country not in your faction" },
      { text: "No PvP wars before July 1st 1939" },
      { text: "Major players can justify and join/declare wars after July 1st 1939" },
      { text: "Dogpile rule – once a war is declared, other teams cannot declare war on the defender for 6 months, or on the attacker for 3 months." },
      {
        text: "Minor players can go to war with TWO AI-COUNTRIES after July 1st 1937 and are allowed to go to war with anything they want after 1st January 1939",
        discuss: true,
      },
      { text: "All faction members must join a PvP war within 10 days (this includes any AI or puppets in the faction)" },
      { text: "You must actively try to take encircled capitals" },
    ],
  },
  {
    title: "Peace",
    rules: [
      { text: "Only puppet 1 country per peace deal (no puppet spamming)" },
      { text: "During peace deals, your faction can only take states if they occupy them." },
      { text: "Do not annex any minor players that were not occupied (+AI if applicable) so their team can continue the fight" },
    ],
  },
  {
    title: "Volunteers",
    rules: [{ text: "Volunteers cannot be sent to AI nations fighting a player but there is no restriction on the type of volunteer division sent." }],
  },
  {
    title: "Army",
    rules: [
      { text: "Paradropping is banned" },
      { text: "Special forces are limited to 32 divisions with Elite Doctrine and 48 divisions with Expanded Doctrine." },
      { text: "No Space Marines: (i.e. having both tank/spg/td/spaa battalions and infantry battalions in the same division). Support companies are exempt." },
      { text: "Regimental TDs or SPAA cannot be used in the same division as any infantry type battalions." },
      { text: "No naval invasions from neutral ports or by volunteers." },
      { text: "No deleting divisions that are on the frontline or changing encircled division's template." },
      { text: "May not naval invade with divisions with all infantry equipment turned off." },
      { text: "Minimum combat division width is 15 (after modifiers) for player wars." },
      {
        text: "Cannot attack with increased planning by expeditionary to a country with different doctrine. Cannot defend with increased percentage entrenchment by expeditionary to a country with different doctrine.",
      },
      { text: "Stacking last stand/force attack is not allowed." },
      { text: "Maximum of 4-line aa battalions/SPAA per division" },
      { text: "Cannot transfer control of a state that is currently being naval invaded." },
      { text: "No entrenched tank on coast: No tank battalion may be in combat in a coastal tile while having more than 25% entrenchment bonus. (unless the tile is on a frontline)." },
      { text: "No removing license penalty" },
      { text: "Atomic bombs can only be dropped after Jan 1, 1943", discuss: true },
    ],
  },
  {
    title: "Navy",
    rules: [
      { text: "\"Do not Engage\" is only allowed on patrol, \"Always Engage\" is banned for Submarines." },
      { text: "Naval invasion support can be used only while performing naval invasions." },
      { text: "Task forces containing submarines must be larger than 5 to conduct a convoy raid." },
      { text: "Cannot convoy raid using range from neutral ports or military access" },
      { text: "Mine laying is banned" },
    ],
  },
  {
    title: "Air",
    rules: [
      { text: "Each player can have 1 deployed Strategic Bomber to only be used for nukes" },
      { text: "Flicker air or bombing is banned. I.e. air wings cannot change mission airzone or stop mission for 10 days" },
      { text: "No \"day only\" or \"night only\" missions" },
      { text: "Logistics strike is banned." },
      { text: "Strategic bombing is banned" },
    ],
  },
  {
    title: "Country-specific",
    rules: [
      { text: "[GERMANY] Must be allowed to remilitarize the Rhineland" },
      { text: "[GERMANY] Sudetenland and annexation of Czechoslovakia must be allowed by the UK and FRANCE" },
      { text: "[ITALY] Allowed to declare on Yugo after July 1937 if it is AI." },
      { text: "[TURKEY] Must be allowed to remilitarize the Bosporus" },
      { text: "[BULGARIA] Must be allowed to rearm" },
      { text: "[HUNGARY] Must be allowed to rearm" },
      {
        text: "[USA] ‘The Giant Wakes’ or ‘The US War Economy’ focus is not allowed before January 1st 1938, similarly, the US cannot switch off undisturbed isolation economy law until this date either.",
      },
      { text: "[JAPAN] Allowed to declare on China after July 1937 if it is AI." },
      { text: "[CHINA] Allowed to form the United Front before joining their team faction (so they can unify)" },
    ],
  },
];

/** Every rule with its number (1 to 79), group by group. */
export function numberedRules(): { title: string; start: number; rules: (GGRule & { n: number })[] }[] {
  let n = 0;
  return GG_RULES.map((group) => ({ title: group.title, start: n + 1, rules: group.rules.map((rule) => ({ ...rule, n: ++n })) }));
}

/** The rules to highlight and discuss with Tommy and the team captains before the draft. */
export const GG_PREDRAFT_RULES = numberedRules().flatMap((group) => group.rules.filter((rule) => rule.discuss));
