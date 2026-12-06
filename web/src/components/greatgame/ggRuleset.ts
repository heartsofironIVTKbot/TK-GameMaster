/**
 * The Great Game 2026 ruleset: the official match rulebook for game day
 * (host and lead referee Tommy, co-referee Niko), as written in the official
 * Google Doc. Shown in full on the front page (/greatgame#ruleset) and, for
 * the pre-draft checks, in the draft room's Rules panel. The draft locks in
 * section 3 are also enforced by the draft itself (lib/greatGame R56_DRAFT_LOCKS).
 */

export const GG_RULESET_DOC = "https://docs.google.com/document/d/1B991FGXLUIKpWgUjODq_OD3hT2ON_i7hcwBpCDApMiM/edit?usp=sharing";

/** A rule: "Lead: text" shows the lead in bold. `check`: to be confirmed with Tommy and the captains before the draft. */
export type GGRule = string | { text: string; sub?: string[]; check?: boolean };

export interface GGRuleGroup {
  title?: string;
  intro?: string;
  rules?: GGRule[];
  numbered?: boolean;
  /** `phoneHide`: columns (by index) left out on a phone, where the rest still say it. */
  table?: { head: string[]; rows: string[][]; phoneHide?: number[] };
}

export interface GGRuleSection {
  id: string;
  icon: string;
  title: string;
  groups: GGRuleGroup[];
}

export const GG_RULESET_FACTS: { icon: string; label: string; value: string; note: string }[] = [
  { icon: "⏰", label: "Start time", value: "~17:00 CET", note: "Central European Time" },
  { icon: "⏳", label: "Match duration", value: "6–8 hours max", note: "Approximate" },
  { icon: "⚖️", label: "Decision time", value: "~23:00 CET", note: "Tommy & community" },
  { icon: "📡", label: "Broadcast", value: "Live streamed", note: "Keep voice & text clean" },
];

/** The three rules to review and finalize with Tommy and every captain before the minor draft. */
export const GG_PREDRAFT_CHECKS: { icon: string; title: string; text: string }[] = [
  { icon: "🤖", title: "AI behavior", text: "AI nations will follow their historical paths." },
  {
    icon: "⚔️",
    title: "Minor AI wars",
    text: "Minor players may declare war on up to TWO (2) AI nations after July 1, 1937, and may declare war on any eligible target after January 1, 1939.",
  },
  { icon: "☢️", title: "Nuclear weapons", text: "Atomic bombs may only be dropped on or after January 1, 1943." },
];

export const GG_RULESET: GGRuleSection[] = [
  {
    id: "win",
    icon: "🏆",
    title: "Win conditions & schedule",
    groups: [
      {
        rules: [
          "Total Runtime: The match will run for a maximum of 6 to 8 hours (give or take).",
          "Kickoff Time: The game begins at approximately 17:00 CET (Central European Time).",
          "Victory Evaluation: At approximately 23:00 CET, Tommy and the community will evaluate the game state to decide which team has won.",
          "Crowning the Champion: Tommy and his chat hold final authority to decide the overall champion.",
          "🔥 Sudden Death Protocol: If no clear winning team can be determined under the standard win conditions, Sudden Death may be triggered, requiring all teams to fight until an undisputed winner emerges. Tommy decides if—and when—Sudden Death begins.",
        ],
      },
    ],
  },
  {
    id: "timeline",
    icon: "📅",
    title: "Key tournament timeline",
    groups: [
      {
        intro: "When the major diplomatic, economic and military restrictions unlock.",
        table: {
          head: ["In-game date", "Unlocks & mandatory deadlines"],
          rows: [
            ["Day 1 (1936)", "All game-start guarantees removed. Japan may annex Manchuria with 50% compliance. Picked/banned game-start puppets become independent (unless kept by overlord)."],
            ["July 1, 1937", "Minor players may declare war on up to 2 AI nations (pre-draft check). Italy may declare on AI Yugoslavia; Japan may declare on AI China."],
            ["January 1, 1938", "USA unlocked to take The Giant Wakes / The US War Economy focuses and exit Undisturbed Isolation."],
            [
              "January 1, 1939",
              "All players must join their team's faction. Guarantees unlocked. Minor nations may declare war freely (pre-draft check). AI faction joins no longer restricted to focus/event/decision only (though un-puppeted AI must still be kicked before PvP).",
            ],
            ["July 1, 1939", "PvP unlocks: majors may justify, join, and declare wars. Player-war focuses/decisions/events unlocked."],
            ["January 1, 1943", "Atomic bombs unlocked for deployment (pre-draft check)."],
          ],
        },
      },
    ],
  },
  {
    id: "draft",
    icon: "🌍",
    title: "Minor nation draft",
    groups: [
      {
        title: "🔒 Exclusive draft locks",
        intro: "Enforced in the draft room: only that major's team can pick the nation (any team may still ban it).",
        table: {
          head: ["Minor nation", "Exclusive draft eligibility"],
          rows: [
            ["Austria", "Can only be chosen by Germany"],
            ["Manchuria (Manchukuo)", "Can only be chosen by Japan"],
            ["Yugoslavia", "Can only be chosen by Italy"],
          ],
        },
      },
      {
        title: "⚙️ Draft mechanics & setup options",
        rules: [
          "Starting Puppets: Any game-start puppet that is picked (or banned) during the draft is automatically made independent. However, if their starting overlord drafts them, the overlord may choose to maintain the puppet relationship.",
          "Focus Tree Selection: Players may elect to use either the Vanilla or Road to 56 (RT56) focus tree whenever both options exist.",
          "Japan Day-1 Annexation Option: Japan has the option to annex both Manchukuo and Mengkukuo on Day 1 with 50% compliance.",
        ],
      },
    ],
  },
  {
    id: "factories",
    icon: "🏭",
    title: "Balancing factory boosts",
    groups: [
      {
        intro: "To keep early-game industry even among the major powers, these starting factory boosts apply.",
        table: {
          head: ["Major", "Base civs", "Base mils", "Boost", "After the boost"],
          phoneHide: [1, 2],
          rows: [
            ["Italy", "22", "19", "+7 civs, +4 mils", "29 civs / 23 mils"],
            ["United Kingdom", "29", "14", "+4 civs, +5 mils", "33 civs / 19 mils"],
            ["Japan", "26", "19", "+4 civs, +3 mils", "30 civs / 22 mils"],
            ["France", "34", "12", "+5 mils", "34 civs / 17 mils"],
            ["Germany", "34", "28", "None", "34 civs / 28 mils"],
            ["USA", "128", "12", "None", "128 civs / 12 mils"],
            ["Soviet Union", "46", "33", "None", "46 civs / 33 mils"],
          ],
        },
      },
    ],
  },
  {
    id: "host",
    icon: "⚖️",
    title: "Host rules & refereeing",
    groups: [
      {
        numbered: true,
        rules: [
          "Supreme Host Authority: Tommy's decision is final. He reserves the right to overrule, amend, or interpret any rule at any point during the match.",
          "Game Speed & Scheduled Breaks: The game will run at Speed 4 until player wars begin, at which point it will drop to Speed 3 (or Speed 2 as needed). Intermittent 5-minute breaks will be scheduled throughout the session.",
          "Organizer Pauses: Tommy and the event organizers may pause the game at any time with a valid reason.",
          {
            text: "Violation Point System (3-Strike Policy): Proven unsportsmanlike behavior—including exploiting, intentional rule-breaking, meming, or bullying—as judged by referees Tommy and Niko, will incur Violation Points:",
            sub: [
              "Elimination Threshold: Players may accumulate up to 3 Violation Points. Upon receiving a 3rd point, the player is permanently kicked from the match and replaced by a reserve player.",
              "Severity Scaling: Depending on the gravity of the infraction, referees may award 1, 2, or all 3 Violation Points immediately.",
              "🚫 Instant-Ban Exploit Examples (Non-Exhaustive): Silent naval invasions; cancelling Force Attack or Last Stand; continuous focus production buffs; printing manpower; coastal designer 1-module refits; planning bonuses on naval invasions; air volunteers cancelling naval combat; renaming templates to match civil war/focus templates; unit teleporting.",
            ],
          },
          "Connection & Desync Policy: A Violation Point will be issued for continuous lagging or desyncing. Players are granted one (1) opportunity to resolve technical issues before being removed and replaced by a stand-in player.",
          {
            text: "Global Game Rules Setup:",
            sub: ["All game-start guarantees will be removed prior to kickoff.", "AI nations will follow their historical focus paths (pre-draft check)."],
          },
        ],
      },
    ],
  },
  {
    id: "conduct",
    icon: "📜",
    title: "General conduct & banned actions",
    groups: [
      {
        title: "🎙️ General conduct",
        numbered: true,
        rules: [
          "Stream-Safe Communications: Keep all in-game text and voice communications clean at all times—the tournament is broadcast live.",
          "Team Time-Outs: Teams may request a time-out by presenting their reason to Tommy in Voice Chat (VC), who will decide whether to grant it.",
          "Player Pauses: You may pause the game only for serious issues (e.g., a game-ruining bug) and must immediately state the reason to the host. ONLY the host may unpause unless explicit permission is granted. If players are at war, all involved players must confirm readiness before unpausing.",
          "No Releasing Countries: Manually releasing nations is prohibited (prevents puppet-spamming for extra factories).",
          "Player Elimination: Any player whose nation is annexed or puppeted is eliminated and removed from the match.",
        ],
      },
      {
        title: "🚫 Strictly banned actions & exploits",
        numbered: true,
        rules: [
          "Zero Exploits: Strictly banned exploits include (but are not limited to): Silent Naval Invasions, using ghost ships in naval combat, printing tanks, assigning mutually exclusive traits/advisors, permanently licensing equipment with temporary buffs attached, and preemptively altering designs/templates for spawned-in event units.",
          'No Resistance Manipulation: Using the "No Garrison" occupation law or intentionally unequipping garrisons to boost resistance is forbidden.',
          "International Market Ban: Using the International Market is completely prohibited.",
          "Airframe Exploit Ban: The airframe exploit is strictly banned under all circumstances.",
        ],
      },
    ],
  },
  {
    id: "diplomacy",
    icon: "🤝",
    title: "Alliances, diplomacy, industry & espionage",
    groups: [
      {
        title: "🛡️ Alliances & factions",
        numbered: true,
        rules: [
          "Team Faction Deadline: Each team operates within its own dedicated faction. Players who do not begin the game in their team's faction must join it no later than January 1, 1939.",
          "AI Faction Members: Prior to January 1, 1939, AI nations may only join a faction via focuses, events, or decisions. All un-puppeted AI nations must be kicked from the faction before any player war begins.",
        ],
      },
      {
        title: "💼 Diplomacy, trade & industry",
        numbered: true,
        rules: [
          "Guarantees: No guaranteeing independence before January 1, 1939.",
          "Lend-Lease: Allowed exclusively between players on the same team.",
          "Factory Preservation: Deleting civilian or military factories is banned.",
          "Fair Resource Trading: Players may only purchase the resources they genuinely require—deliberate factory boosting is banned (standard trade-backs are permitted).",
          'Currency Transfers: Sending "money" to other players is prohibited.',
          "State Transfer Tool: Cannot be used to transfer starting cored land to other players.",
          "Equipment Conversion Limit: Constant equipment conversion is banned (you may not produce a base equipment variant simultaneously while converting it into a final design).",
          "Airbase Access: Granting or requesting airbase access is banned.",
          "No Team Infighting: Wars between members of the same team are prohibited.",
          "No Early Surrenders: White peace offers and offers to capitulate are banned.",
          "Economic Warfare Ban: Embargoes and imposing naval blockades are prohibited.",
        ],
      },
      {
        title: "📜 Focuses, decisions & events",
        numbered: true,
        rules: [
          "Pre-1939 War Triggers: Focuses, decisions, or events that will or might trigger war with another player are prohibited before July 1, 1939. Exceptions: The Japan–China war and the Italy–Yugoslavia war (where applicable).",
          "No Scripted Elimination: Focuses, decisions, or events that directly annex or puppet another player are strictly forbidden.",
        ],
      },
      {
        title: "🕵️ Espionage & spies",
        numbered: true,
        rules: [
          "No Unauthorized Subversion: Coups, propaganda, and ideology boosting against player nations are forbidden without that player's explicit permission.",
          "Collaboration Governments: Allowed on both AI nations and player nations.",
          "No Tech Stealing: Stealing technology via espionage is strictly banned.",
        ],
      },
    ],
  },
  {
    id: "warfare",
    icon: "⚔️",
    title: "Warfare, peace deals & volunteers",
    groups: [
      {
        title: "🔥 War declarations & engagement",
        numbered: true,
        rules: [
          "Strict Access Rights: No military access or docking rights may be granted to any nation outside your faction.",
          "PvP Lockout: No Player-vs-Player (PvP) wars may begin before July 1, 1939.",
          "Major Power Wars: Major players may justify, join, and declare wars starting July 1, 1939.",
          "Anti-Dogpile Protection Rule: Once a war is declared between two sides, third-party teams are barred from intervening immediately: third parties cannot declare war on the defending side for 6 months after the initial declaration, and cannot declare war on the attacking side for 3 months after the initial declaration.",
          {
            text: "Minor Nation AI Wars: Minor players may declare war on up to TWO (2) AI countries after July 1, 1937, and are permitted to declare war on any eligible target starting January 1, 1939.",
            check: true,
          },
          "Mandatory Faction Call-to-Arms: All faction members—including AI allies and puppets—must join an active PvP war within 10 in-game days.",
          "No Capital Farming: Players must actively attempt to capture encircled enemy capitals.",
        ],
      },
      {
        title: "🕊️ Peace conferences",
        numbered: true,
        rules: [
          "Single Puppet Cap: You may puppet a maximum of 1 country per peace conference (no puppet spamming).",
          "Occupation Requirement: Factions may only claim states in a peace deal that they actively occupy.",
          "Unoccupied Minors Protected: Do not annex minor player nations (or applicable AI) that were not occupied during the war, allowing their team to remain in the fight.",
        ],
      },
      {
        title: "🎖️ Volunteer forces",
        numbered: true,
        rules: [
          "Target Restriction: Volunteers cannot be sent to AI nations currently fighting against a player. Where volunteers are legally permitted, there are no restrictions on the type of volunteer division sent.",
        ],
      },
    ],
  },
  {
    id: "military",
    icon: "🪖",
    title: "Military branch regulations",
    groups: [
      {
        title: "🪖 Army & ground combat",
        numbered: true,
        rules: [
          "Paratroopers Banned: Paradropping is strictly prohibited.",
          "Division Cap: No more than 500 divisions on the field.",
          "Special Forces Cap: Limited to 32 divisions with Elite Doctrine, or 48 divisions with Expanded Doctrine.",
          "No Space Marines: Combining tank, SPG, TD, or SPAA battalions with infantry battalions in the same division is banned. (Support companies are exempt.)",
          "Regimental TD/SPAA Restriction: Regimental Tank Destroyers (TD) or Self-Propelled Anti-Air (SPAA) cannot be combined with any infantry-type battalions in the same division.",
          "Naval Invasion Launch Rules: No naval invasions launched from neutral ports or executed by volunteer units.",
          "No Frontline Deletion / Template Swapping: Deleting divisions on the frontline or changing the template of encircled divisions is banned.",
          "Equipped Invasions Only: Naval invading with divisions that have all infantry equipment toggled off is prohibited.",
          "Minimum Combat Width: Divisions used in player wars must have a minimum combat width of 15 (after all modifiers).",
          "No Cross-Doctrine Expeditionary Exploits: You may not attack with boosted planning bonuses—or defend with boosted entrenchment percentages—by using expeditionary forces sent to a nation running a different land doctrine.",
          "No Command Power Stacking: Stacking Last Stand and/or Force Attack orders is prohibited.",
          "Anti-Air Cap: Maximum of 4 line AA or SPAA battalions per division.",
          "No State Transfer Under Invasion: You cannot transfer control of a state while it is actively being naval invaded.",
          "No Entrenched Coastal Tanks: No tank battalion may fight on a coastal tile while possessing greater than a 25% entrenchment bonus (unless that tile is part of an active frontline).",
          "Production License Integrity: Removing or circumventing the license production penalty is banned.",
          { text: "Nuclear Weapons: Atomic bombs may only be dropped on or after January 1, 1943.", check: true },
        ],
      },
      {
        title: "⚓ Navy & maritime warfare",
        numbered: true,
        rules: [
          'Engagement Stances: "Do Not Engage" is permitted only on Patrol missions. "Always Engage" is strictly banned for Submarines.',
          "Naval Invasion Support: May only be used while actively executing a naval invasion.",
          "Submarine Task Force Size: Any task force containing submarines must consist of more than 5 ships (minimum 6) to conduct Convoy Raiding.",
          "No Neutral Raiding Range: Convoy raiding using naval range derived from neutral ports or military access is prohibited.",
          "Naval Mines Banned: Mine laying is prohibited.",
        ],
      },
      {
        title: "✈️ Air force & aerial warfare",
        numbered: true,
        rules: [
          "Strategic Bomber Cap: Each player may deploy at most 1 Strategic Bomber, restricted solely to delivering nuclear weapons.",
          "No Air Flickering: Flicker air and flicker bombing are banned—once assigned, air wings cannot change mission air zones or stop their mission for 10 in-game days.",
          '24-Hour Air Operations Only: "Day Only" and "Night Only" mission toggles are banned.',
          "Logistics Strike Banned: Logistics strike missions are prohibited.",
          "Strategic Bombing Banned: Standard strategic bombing missions are prohibited.",
        ],
      },
    ],
  },
  {
    id: "countries",
    icon: "🗺️",
    title: "Country-specific rules",
    groups: [
      {
        intro: "These nation-specific permissions and mandatory concessions apply throughout the match.",
        table: {
          head: ["Nation", "Mandatory rule / special permission"],
          rows: [
            ["Germany", "1. Must be allowed to remilitarize the Rhineland. 2. Sudetenland and the annexation of Czechoslovakia must be permitted by the UK and France."],
            ["Italy", "Allowed to declare war on Yugoslavia after July 1937 if Yugoslavia is AI-controlled."],
            ["Turkey", "Must be allowed to remilitarize the Bosporus."],
            ["Bulgaria", "Must be allowed to rearm."],
            ["Hungary", "Must be allowed to rearm."],
            ["USA", "Cannot complete The Giant Wakes or The US War Economy focuses before January 1, 1938, and cannot switch off the Undisturbed Isolation economy law before that date."],
            ["Japan", "Allowed to declare war on China after July 1937 if China is AI-controlled."],
            ["China", "Allowed to form the Chinese United Front before joining their team's faction (to allow unification)."],
          ],
        },
      },
    ],
  },
];

/** "Lead: text" → the bold lead and the rest (a lead is short and comes first). */
export function splitLead(text: string): { lead: string | null; rest: string } {
  const at = text.indexOf(": ");
  if (at > 0 && at <= 48) return { lead: text.slice(0, at), rest: text.slice(at + 2) };
  return { lead: null, rest: text };
}
