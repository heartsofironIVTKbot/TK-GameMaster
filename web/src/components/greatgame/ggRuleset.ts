/**
 * The Great Game 2026 ruleset, word for word from the official Google Doc (host
 * and referees Tommy and Niko), as it was on 27 December 2026. Shown on the
 * front page (/greatgame#ruleset) in six parts that fold. `**word**` is bold.
 * The rules are numbered straight through, in the document's own order: keep
 * that order, so "rule 41" means the same here and there. The draft locks are
 * enforced by the draft itself (lib/greatGame R56_DRAFT_LOCKS).
 */

export const GG_RULESET_DOC = "https://docs.google.com/document/d/1B991FGXLUIKpWgUjODq_OD3hT2ON_i7hcwBpCDApMiM/edit?usp=sharing";

export const GG_RULESET_HOSTS = "Tommy & Niko";

export interface GGRule {
  text: string;
  sub?: string[];
}

/** One heading of the document. It holds one of: numbered rules, plain points, the factory boosts or the war dates. */
export interface GGRuleGroup {
  title: string;
  /** Rules for one nation: its flag's tag. */
  flag?: string;
  rules?: GGRule[];
  points?: string[];
  boosts?: { flag: string; nation: string; start: string; boost: string | null; total: string }[];
  dates?: { date: string; points: string[] }[];
}

export interface GGRulePart {
  id: string;
  title: string;
  about: string;
  groups: GGRuleGroup[];
}

export const GG_RULESET: GGRulePart[] = [
  {
    id: "winning",
    title: "Winning and refereeing",
    about: "Win conditions, referees, general rules and banned actions",
    groups: [
      {
        title: "Win conditions",
        points: [
          "The game will run for a maximum of **6-8 hours** (give or take).",
          "The game will start at approximately **16:00 CET** (Central European Time).",
          "At approximately **23:00 CET**, Tommy and the community will decide which team has won.",
          "Tommy and his chat will decide who is the champion.",
          "**Sudden death** will start if no winning team can be decided on by these win conditions, where all teams would fight until there is a clear winner (Tommy decides when or if at all sudden death is started).",
        ],
      },
      {
        title: "Host-related and refereeing",
        rules: [
          { text: "Tommy’s decision is **final** and he reserves the right to overrule any rule at any time during the game." },
          { text: "The game will run at speed 4 up until player wars begin, at which point it will generally run at speed 3 (or even 2 speed). There will be intermittent 5-minute breaks throughout the game." },
          { text: "The game can be paused at any time by game organizers/Tommy at any time with valid reason." },
          {
            text: "Proven unsportsmanlike behaviour, e.g. exploiting, intentional rule-breaking, meming, bullying, etc., determined by the referees - Tommy and Niko - will result in receiving a violation point.",
            sub: [
              "Players may receive up to 3 violation points. Upon receiving 3rd one, player will be permanently kicked from the game and will be replaced by a player from reserves.",
              "Players may receive 1, 2 or 3 violation points all at once depending on severity of the breach.",
              "Examples of exploits which may result in an instant ban (**but are not limited to**): silent naval invasions; cancelling force attack/last stand; continuous focus production buffs; printing manpower; coastal designer 1 module refit; planning bonus on naval invasions; air volunteers cancelling naval combat; renaming templates to civil war/focus templates; teleporting or other.",
            ],
          },
          { text: "A violation point will be given for continuously lagging or desyncing. You will only have 1 chance to fix this before being kicked from the game and a stand-in player taking over." },
          { text: "All game-start guarantees will be removed." },
          { text: "AI will follow their historical paths." },
        ],
      },
      {
        title: "General",
        rules: [
          { text: "Keep all text/voice clean, the game is being streamed." },
          { text: "Teams can ask for a time-out and must give their reason to Tommy in VC, who then decides what to do." },
          { text: "You can pause the game, but you must tell the host why, e.g. you experience a game-ruining bug. **ONLY** the host can unpause unless you have permission to (if at war, all players need to be ready for unpause)." },
          { text: "No manually releasing countries (no puppet spamming for factories)." },
          { text: "Players that are annexed/puppeted will be removed from the game." },
        ],
      },
      {
        title: "Banned actions",
        rules: [
          { text: "No exploits (Silent Naval Invasions, using ghost ships in naval battle, printing tanks, assigning mutually exclusive traits/advisors, permanently licensing equipment with temporary buffs attached, preemptively changing designs/templates for spawned-in units etc.)." },
          { text: "No \"no garrison\" occupation law or boosting of resistance by intentional unequipping garrisons." },
          { text: "No using the international market." },
          { text: "Airframe exploit is not allowed under any case." },
        ],
      },
    ],
  },
  {
    id: "draft",
    title: "Draft and factory boost",
    about: "Who can pick which minor, and the extra factories each major gets",
    groups: [
      {
        title: "Minor nation draft",
        points: [
          "Austria can only be chosen by **Germany**.",
          "Manchuria can only be chosen by **Japan**.",
          "Yugoslavia can only be chosen by **Italy**.",
          "Game-start puppets which are picked (or banned) are made independent, if their overlord picks them then they can choose to maintain the puppet.",
          "Players can elect to have either the **vanilla** or **rt56** focus tree if the option exists.",
          "Japan will have the option of annexing Manchukuo and Mengkukuo day 1 with **50% compliance**.",
        ],
      },
      {
        title: "Balancing factory boost",
        boosts: [
          { flag: "ITA", nation: "Italy", start: "22 civs – 19 mils", boost: "7 civs 4 mils", total: "29 civs – 23 mils" },
          { flag: "ENG", nation: "UK", start: "29 civs – 14 mils", boost: "4 civs 5 mils", total: "33 civs – 19 mils" },
          { flag: "JAP", nation: "Japan", start: "26 civs – 19 mils", boost: "4 civs 3 mils", total: "30 civs – 22 mils" },
          { flag: "FRA", nation: "France", start: "34 civs – 12 mils", boost: "5 mils", total: "34 civs – 17 mils" },
          { flag: "GER", nation: "Germany", start: "34 civs – 28 mils", boost: null, total: "34 civs – 28 mils" },
          { flag: "USA", nation: "USA", start: "128 civs – 12 mils", boost: null, total: "128 civs – 12 mils" },
          { flag: "SOV", nation: "Soviet Union", start: "46 civs – 33 mils", boost: null, total: "46 civs – 33 mils" },
        ],
      },
    ],
  },
  {
    id: "diplomacy",
    title: "Alliances, trade and spies",
    about: "Factions, trade and industry, focuses and events, spies",
    groups: [
      {
        title: "Alliances",
        rules: [
          { text: "Each team has its own faction. If they do not immediately start in the same faction, players must join their team’s faction by January 1st 1939." },
          { text: "AI can only join a faction before January 1st 1939 through focuses, events or decisions, un-puppeted AI must be kicked before any player war." },
          { text: "Each player may create a faction only once per game. Repeatedly creating and disbanding factions to exploit national goals and farm Army XP is prohibited." },
        ],
      },
      {
        title: "Diplo, trade and industry",
        rules: [
          { text: "No guaranteeing before January 1st 1939." },
          { text: "Lend-leasing is only allowed between players in the same team." },
          { text: "No deleting civilian or military factories." },
          { text: "Can only buy as many resources as needed. i.e. no deliberate boosting (trade backs are allowed)." },
          { text: "Cannot send ‘money’ to other players." },
          { text: "Cannot use state transfer tool to transfer starting cored land to other players." },
          { text: "Cannot transfer land between factions (I.e **Germany** to **Soviets** or etc)." },
          { text: "Constant equipment conversion is banned (Cannot produce equipment that is currently being converted, i.e. producing base while converting to a final design)." },
          { text: "Airbase access is banned." },
          { text: "No wars between members of the same team." },
          { text: "No white peace or offers to capitulate." },
          { text: "No embargoing, no imposing naval blockade." },
        ],
      },
      {
        title: "Focus, decision and event",
        rules: [
          { text: "Focuses/decisions/events that will/might lead to war with a player are not allowed before July 1st 1939, except for the Japan-China war, or the Italy-Yugo war (if applicable)." },
          { text: "Focuses/decisions/events that annex or puppet a player are not allowed." },
        ],
      },
      {
        title: "Spies",
        rules: [
          { text: "No coups, propaganda, or boosting ideology in players without permission from that player." },
          { text: "You can create collaboration governments on AI AND players." },
          { text: "No tech stealing." },
        ],
      },
    ],
  },
  {
    id: "war",
    title: "War and peace",
    about: "Who can go to war and when, peace deals and volunteers",
    groups: [
      {
        title: "War timeline",
        dates: [
          {
            date: "July 1st, 1937",
            points: [
              "Minor players can go to war with **TWO AI-countries**",
              "Italy allowed to declare on Yugo if it is AI",
              "Japan allowed to declare on China if it is AI",
            ],
          },
          {
            date: "July 1st, 1939",
            points: [
              "**No PvP wars** before this date",
              "Major players can justify and join/declare wars",
              "Focuses/decisions/events that will/might lead to war with a player allowed",
            ],
          },
        ],
      },
      {
        title: "War",
        rules: [
          { text: "No military access or docking rights to any country not in your faction." },
          { text: "No PvP wars before July 1st 1939." },
          { text: "Major players can join/declare wars after July 1st 1939 (justifications are allowed before said date)." },
          { text: "Third-party nations may not join the war against the defender for 6 months or declare war on the attacker for 3 months following the initial declaration of war." },
          { text: "Minor players can go to war or annex **TWO AI-COUNTRIES** after July 1st 1937 and are allowed to go to war with anything they want after 1st of July, 1939. Puppeting does not count towards this limit." },
          { text: "On 1st of July 1939, all nations and factions may declare war from Day 1, unless two factions are justifying against the same nation, in which case the faction with the weakest Major receives priority to declare war first." },
          { text: "All faction members must join a PvP war within 10 days (this includes any AI or puppets in the faction)." },
          { text: "You must actively try to take encircled capitals." },
        ],
      },
      {
        title: "Peace",
        rules: [
          { text: "Only puppet 1 country per peace deal (no puppet spamming)." },
          { text: "During peace deals, your faction can only take states if they occupy them." },
          { text: "Do not annex any minor players **that were not occupied** (+AI if applicable) so their team can continue the fight." },
        ],
      },
      {
        title: "Volunteers",
        rules: [
          { text: "Volunteers cannot be sent to AI nations fighting a player but there is no restriction on the type of volunteer division sent." },
        ],
      },
    ],
  },
  {
    id: "forces",
    title: "Army, navy and air",
    about: "Divisions, naval invasions, fleets and air wings",
    groups: [
      {
        title: "Army",
        rules: [
          { text: "Paradropping is banned." },
          { text: "Special forces are limited to 32 divisions with Elite Doctrine and 48 divisions with Expanded Doctrine." },
          { text: "No Space Marines: (i.e. having both tank/spg/td/spaa battalions and infantry battalions in the same division). Support companies are exempt." },
          { text: "Regimental TDs or SPAA cannot be used in the same division as any infantry type battalions." },
          { text: "No naval invasions from neutral ports or by volunteers." },
          { text: "No deleting divisions that are on the frontline or changing encircled division's template." },
          { text: "May not naval invade with divisions with all infantry equipment turned off." },
          { text: "Minimum combat division width is 15 (after modifiers) for player wars." },
          { text: "Cannot attack with increased planning by expeditionary to a country with different doctrine. Cannot defend with increased percentage entrenchment by expeditionary to a country with different doctrine." },
          { text: "Stacking last stand/force attack is not allowed." },
          { text: "Maximum of 4-line aa battalions/SPAA per division." },
          { text: "Cannot transfer control of a state that is currently being naval invaded." },
          { text: "No entrenched tank on coast: No tank battalion may be in combat in a coastal tile while having more than 25% entrenchment bonus. (unless the tile is on a frontline)." },
          { text: "No removing license penalty." },
          { text: "Atomic bombs can only be dropped after Jan 1, 1943." },
        ],
      },
      {
        title: "Navy",
        rules: [
          { text: "\"Do not Engage\" is only allowed on patrol, \"Always Engage\" is banned for Submarines." },
          { text: "Naval invasion support can be used only while performing naval invasions." },
          { text: "Task forces containing submarines must be larger than 5 to conduct a convoy raid." },
          { text: "Cannot convoy raid using range from neutral ports or military access." },
          { text: "Mine laying is banned." },
        ],
      },
      {
        title: "Air",
        rules: [
          { text: "Each player can have 1 deployed Strategic Bomber to only be used for nukes." },
          { text: "Flicker air or bombing is banned. I.e. air wings cannot change mission airzone or stop mission for 10 days." },
          { text: "No \"day only\" or \"night only\" missions." },
          { text: "Logistics strike is banned." },
          { text: "Strategic bombing is banned." },
        ],
      },
    ],
  },
  {
    id: "nations",
    title: "Rules for single nations",
    about: "Germany, Italy, Turkey, Bulgaria, Hungary, USA, Japan and China",
    groups: [
      {
        title: "Germany",
        flag: "GER",
        rules: [
          { text: "Must be allowed to remilitarize the Rhineland." },
          { text: "Sudetenland and annexation of **Czechoslovakia** must be allowed by the **UK** and **FRANCE**." },
        ],
      },
      {
        title: "Italy",
        flag: "ITA",
        rules: [
          { text: "Allowed to declare on **Yugo** after July 1937 if it is AI." },
          { text: "Nobody is allowed to accept **Ethiopian** Exile." },
        ],
      },
      {
        title: "Turkey",
        flag: "TUR",
        rules: [
          { text: "Must be allowed to remilitarize the Bosporus." },
        ],
      },
      {
        title: "Bulgaria",
        flag: "BUL",
        rules: [
          { text: "Must be allowed to rearm." },
        ],
      },
      {
        title: "Hungary",
        flag: "HUN",
        rules: [
          { text: "Must be allowed to rearm." },
        ],
      },
      {
        title: "USA",
        flag: "USA",
        rules: [
          { text: "‘The Giant Wakes’ or ‘The US War Economy’ focus is not allowed before January 1st 1938. **However**, the US is allowed to switch off undisturbed isolation economy law on July 1st 1937." },
        ],
      },
      {
        title: "Japan",
        flag: "JAP",
        rules: [
          { text: "Allowed to declare on China after July 1937 if it is AI." },
        ],
      },
      {
        title: "China",
        flag: "CHI",
        rules: [
          { text: "Allowed to form the United Front before joining their team faction (so they can unify)." },
        ],
      },
    ],
  },
];
