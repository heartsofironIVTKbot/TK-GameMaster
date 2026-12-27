"use client";

import { Ban } from "lucide-react";
import { strengthOrder } from "@/lib/greatGame/engine";
import type { GGState } from "@/lib/greatGame/model";
import { Avatar, Flag, nationName, person, SLOT_ROLE, teamMembers } from "./ggUi";

/**
 * The left drawer once the teams are locked: a lit card per team with its four
 * players and their nations, and the nation it banned. Everything in it opens:
 * a player shows their nation on the map (zoomed in, with its drawer) and
 * their Discord card, a team's name its major, the ban the banned nation.
 */

/** Show a nation: select it and zoom in, with the Discord card of whoever plays it. */
export type ShowNation = (tag: string, personId: string | null) => void;

export default function GGFinalLobby({ state, selected, onShow }: { state: GGState; selected: string | null; onShow: ShowNation }) {
  return (
    <div className="gg-fl">
      {strengthOrder(state.teams, state.config.majors).map((team) => {
        const major = team.major;
        const ban = team.ban;
        const leader = major ? (Object.entries(team.assign).find(([, tag]) => tag === major)?.[0] ?? null) : null;
        return (
          <section key={team.id} className="gg-fl-team" style={{ ["--team" as string]: team.color }} aria-label={team.name}>
            <header>
              <button type="button" className="gg-fl-name" disabled={!major} onClick={() => major && onShow(major, leader)} title={major ? `Show ${nationName(state, major)} on the map` : undefined}>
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
                    <button type="button" className="gg-fl-row" disabled={!tag} aria-pressed={Boolean(tag) && selected === tag} onClick={() => tag && onShow(tag, id)} title={tag && who ? `${who.name} plays ${nationName(state, tag)}: show it on the map` : undefined}>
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
          </section>
        );
      })}
    </div>
  );
}
