import { nameOf, strengthOrder } from "./engine";
import { PHASES, type GGPhase, type GGState } from "./model";
import { GG_ROSTER_NOTES } from "./rosterNotes";

/**
 * What the public front page (/greatgame) may show about an event. The draft
 * room is private (the roster watches it there, everyone else on the
 * streams). From the start: the step it's on, the majors, the roster as
 * announced, the fairness fingerprint. Once the recruits step is over (never
 * during it: a card may still be turning): each team's name, colour, major and
 * four players. Only once the teams are locked: the minors and who plays what.
 * Bans are never sent.
 */

/** One player on the front page's roster (no team: that stays in the room until the lock). */
export interface GGPublicPerson {
  /** Discord id; null for a stand-in not yet named. */
  id: string | null;
  name: string;
  role: "captain" | "vice" | "recruit";
  /** Content-creator channel. */
  channel: string | null;
  /** The roster document's line about them. */
  note: string | null;
}

/** A player's Discord look (the bot's member mirror; see avatars.ts). */
export interface GGPublicProfile {
  avatar: string | null;
  banner: string | null;
  /** Discord accent colour as #rrggbb: the banner's fallback. */
  accent: string | null;
  username: string | null;
}

export interface GGPublicPlayer {
  /** Discord id; null for an empty slot or a stand-in not yet named. */
  id: string | null;
  name: string;
  role: "Captain" | "Vice-captain" | "Recruit";
  /** Only once the teams are locked. */
  nation: string | null;
}

export interface GGPublicTeam {
  name: string;
  color: string;
  major: string | null;
  /** The major; the minors join it once the teams are locked. */
  nations: string[];
  players: GGPublicPlayer[];
}

export interface GGPublic {
  slug: string;
  title: string;
  phase: GGPhase;
  phaseDone: boolean;
  paused: boolean;
  /** Whether anything has happened yet. */
  started: boolean;
  /** The majors, strongest first, with their display names. */
  majors: { tag: string; name: string }[];
  names: Record<string, string>;
  counts: { teams: number; captains: number; vices: number; recruits: number; casters: number; minors: number };
  fairness: { commit: string; seed: string | null };
  /** The draft's clocks (seconds) and what happens when one runs out. */
  timers: GGState["config"]["timers"];
  onTimeout: GGState["config"]["on_timeout"];
  /** Captains, vice-captains and recruits, in the roster's order. */
  roster: GGPublicPerson[];
  /** Discord pictures and banners by id (filled in by the route). */
  profiles: Record<string, GGPublicProfile>;
  /** Strongest major first. Only once the recruits step is over. */
  teams: GGPublicTeam[] | null;
}

export function publicView(state: GGState): GGPublic {
  const { config } = state;
  const count = (role: string) => config.people.filter((person) => person.role === role).length;
  const personOf = (id: string | null) => config.people.find((person) => person.id === id && !person.filler) ?? null;
  const locked = state.phase === "locked";
  const names: Record<string, string> = {};
  for (const tag of config.majors) names[tag] = nameOf(config, tag);
  const drawn = PHASES.indexOf(state.phase) > PHASES.indexOf("recruits");
  const teams = drawn
    ? strengthOrder(state.teams, config.majors).map((team): GGPublicTeam => {
        const nations = [team.major, ...(locked ? team.picks : [])].filter((tag): tag is string => Boolean(tag));
        for (const tag of nations) names[tag] = nameOf(config, tag);
        const roles: GGPublicPlayer["role"][] = ["Captain", "Vice-captain", "Recruit", "Recruit"];
        return {
          name: team.name,
          color: team.color,
          major: team.major,
          nations,
          players: [team.captain, team.vice, ...team.recruits].map((id, i) => {
            const person = personOf(id);
            return { id: person?.id ?? null, name: person?.name ?? "To be announced", role: roles[i], nation: locked && id ? (team.assign[id] ?? null) : null };
          }),
        };
      })
    : null;
  return {
    slug: state.slug,
    title: config.title,
    phase: state.phase,
    phaseDone: state.phase_done,
    paused: state.paused,
    started: state.log.length > 0,
    majors: config.majors.map((tag) => ({ tag, name: nameOf(config, tag) })),
    names,
    counts: {
      teams: state.teams.length,
      captains: count("captain"),
      vices: count("vice"),
      recruits: count("recruit"),
      casters: count("caster"),
      minors: config.pool.length,
    },
    fairness: state.fairness,
    timers: config.timers,
    onTimeout: config.on_timeout,
    roster: config.people
      .filter((person): person is typeof person & { role: GGPublicPerson["role"] } => ["captain", "vice", "recruit"].includes(person.role))
      .map((person) => {
        const known = person.filler ? undefined : GG_ROSTER_NOTES[person.id];
        return {
          id: person.filler ? null : person.id,
          name: person.filler ? "To be announced" : person.name,
          role: person.role,
          channel: person.filler ? null : (person.channel ?? known?.channel ?? null),
          note: known?.note ?? null,
        };
      }),
    profiles: {},
    teams,
  };
}
