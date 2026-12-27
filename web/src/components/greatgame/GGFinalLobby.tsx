"use client";

import { Ban } from "lucide-react";
import { strengthOrder } from "@/lib/greatGame/engine";
import type { GGState } from "@/lib/greatGame/model";
import { PUPPETS, puppetsOf, puppetTeam } from "@/lib/greatGame/puppets";
import { Avatar, clickedAt, Flag, nationName, person, SLOT_ROLE, teamMembers, theNation, type ClickedAt } from "./ggUi";

/**
 * The left drawer once the teams are locked: a lit card per team with its four
 * players and their nations, the nation it banned, and its major's puppets.
 * Everything in it opens: a player shows their nation on the map (zoomed in,
 * with its drawer) and their Discord card beside the row, a team's name lights
 * up all four of its nations, a flag shows that nation.
 */

/** Show a nation: select it and zoom in, with the Discord card of whoever plays it, beside what was clicked. */
export type ShowNation = (tag: string, personId: string | null, at?: ClickedAt | null) => void;

export default function GGFinalLobby({
  state,
  selected,
  lit,
  onShow,
  onTeam,
}: {
  state: GGState;
  selected: string | null;
  /** The team whose nations all glow on the map (its id). */
  lit: string | null;
  onShow: ShowNation;
  /** Light up a whole team. */
  onTeam: (teamId: string) => void;
}) {
  return (
    <div className="gg-fl">
      {strengthOrder(state.teams, state.config.majors).map((team) => {
        const major = team.major;
        const ban = team.ban;
        const puppets = puppetsOf(major).filter((tag) => puppetTeam(state, tag) === team);
        const all = lit === team.id;
        return (
          <section key={team.id} className={`gg-fl-team ${all ? "is-lit" : ""}`} style={{ ["--team" as string]: team.color }} aria-label={team.name}>
            <header>
              <button type="button" className="gg-fl-name" disabled={!major} aria-pressed={all} onClick={() => onTeam(team.id)} title={major ? `Show all of ${team.name} on the map` : undefined}>
                <Flag tag={major} w={36} h={23} title="" />
                <span>{team.name}</span>
              </button>
              {ban && (
                <button type="button" className="gg-fl-ban" aria-pressed={selected === ban} onClick={() => onShow(ban, null)} title={`${team.name} banned ${nationName(state, ban)}`} aria-label={`Banned ${nationName(state, ban)}: show it on the map`}>
                  <Ban size={12} aria-hidden />
                  <Flag tag={ban} w={21} h={14} title="" />
                </button>
              )}
            </header>
            <ul>
              {teamMembers(team).map((id, slot) => {
                const who = person(state, id);
                const tag = id ? (team.assign[id] ?? null) : null;
                return (
                  <li key={id ?? slot}>
                    <button type="button" className="gg-fl-row" disabled={!tag} aria-pressed={Boolean(tag) && (all || selected === tag)} onClick={(event) => tag && onShow(tag, id, clickedAt(event.currentTarget))} title={tag && who ? `${who.name} plays ${nationName(state, tag)}: show it on the map` : undefined}>
                      <Avatar id={id} name={who?.name ?? "?"} color="var(--team-ink)" size={24} />
                      <span className="gg-fl-who">
                        <b>{who?.name ?? "—"}</b>
                        <small>{SLOT_ROLE[slot]}</small>
                      </span>
                      <span className="gg-fl-nation">
                        <span>{nationName(state, tag) || "—"}</span>
                        <Flag tag={tag} w={26} h={17} title="" />
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            {[
              { label: "Puppets", war: false, tags: puppets.filter((tag) => !PUPPETS[tag].war) },
              { label: "At war with", war: true, tags: puppets.filter((tag) => PUPPETS[tag].war) },
            ].map(({ label, war, tags }) => tags.length > 0 && (
              <div key={label} className={`gg-fl-puppets ${war ? "is-war" : ""}`}>
                <span>{tags.length === 1 && !war ? "Puppet" : label}</span>
                {tags.map((tag) => (
                  <button key={tag} type="button" aria-pressed={selected === tag} onClick={() => onShow(tag, null)} title={`${nationName(state, tag)}, ${war ? "at war with" : "puppet of"} ${theNation(state, major)}: show it on the map`} aria-label={`${nationName(state, tag)}: show it on the map`}>
                    <Flag tag={tag} w={30} h={20} title="" />
                  </button>
                ))}
              </div>
            ))}
          </section>
        );
      })}
    </div>
  );
}
