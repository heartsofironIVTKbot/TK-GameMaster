"use client";

import { Crown, Factory, Network, ScrollText, Swords } from "lucide-react";
import { useMemo } from "react";
import type { GGState } from "@/lib/greatGame/model";
import { PUPPETS, puppetsOf, puppetTeam } from "@/lib/greatGame/puppets";
import { channelLabel, PlatformIcon, platformOf } from "./front/GGRoster";
import { pieces } from "./front/rulesetSearch";
import { boostText, factories, genericTree, nationRules } from "./nationRules";
import { Avatar, clickedAt, Flag, nationName, person, SLOT_ROLE, teamMembers, type ClickedAt } from "./ggUi";

/**
 * The Great Game's own part of the nation drawer, above the usual facts: who
 * plays the nation (their picture opens their Discord card), whose puppet it
 * is (or who it is at war with) or which puppets it has, its factory boost, its focus tree when that isn't
 * the usual one, and the ruleset's special rules for it.
 */

function Text({ text }: { text: string }) {
  return pieces(text, []).map((piece, i) => (piece.bold ? <b key={i}>{piece.text}</b> : piece.text));
}

export default function GGNationInfo({
  state,
  tag,
  onPlayer,
  onNation,
}: {
  state: GGState;
  tag: string;
  onPlayer: (id: string, at: ClickedAt) => void;
  /** Go to another nation (a puppet, or the one it belongs to). */
  onNation: (tag: string) => void;
}) {
  const { boost, rules } = useMemo(() => nationRules(tag), [tag]);
  const team = state.teams.find((entry) => Object.values(entry.assign).includes(tag)) ?? null;
  const id = team ? (Object.entries(team.assign).find(([, nation]) => nation === tag)?.[0] ?? null) : null;
  const who = person(state, id);
  const master = puppetTeam(state, tag);
  const puppets = puppetsOf(tag).filter((puppet) => puppetTeam(state, puppet));
  const generic = genericTree(tag);
  const slot = team && id ? teamMembers(team).indexOf(id) : -1;
  return (
    <div className="gg-info" style={(team ?? master) ? { ["--team" as string]: (team ?? master)!.color } : undefined}>
      {who && team && (
        <div className="gg-info-player">
          <button type="button" onClick={(event) => onPlayer(who.id, clickedAt(event.currentTarget))} title={`${who.name}'s Discord profile`}>
            <Avatar id={who.id} name={who.name} color="var(--team-ink)" size={38} />
            <span className="min-w-0">
              <small>Played by</small>
              <b>{who.name}</b>
              <span>
                {SLOT_ROLE[slot] ?? "Player"}, {team.name}
              </span>
            </span>
          </button>
          {who.channel && (
            <a href={who.channel} target="_blank" rel="noreferrer" title={channelLabel(who.channel)} aria-label={`${who.name}'s channel: ${channelLabel(who.channel)}`}>
              <PlatformIcon platform={platformOf(who.channel)} />
            </a>
          )}
        </div>
      )}
      {master?.major && (
        <button type="button" className={`gg-info-master ${PUPPETS[tag].war ? "is-war" : ""}`} onClick={() => onNation(master.major!)} title={`Show ${nationName(state, master.major)}`}>
          <Flag tag={master.major} w={39} h={26} title="" />
          <span className="min-w-0">
            <small>{PUPPETS[tag].war ? "Starts at war with" : "Puppet of"}</small>
            <b>{nationName(state, master.major)}</b>
          </span>
        </button>
      )}
      {[
        { war: false, tags: puppets.filter((puppet) => !PUPPETS[puppet].war) },
        { war: true, tags: puppets.filter((puppet) => PUPPETS[puppet].war) },
      ].map(({ war, tags }) => tags.length > 0 && (
        <section key={String(war)} className={`gg-info-puppets ${war ? "is-war" : ""}`}>
          <h3>
            {war ? <Swords size={15} aria-hidden /> : <Crown size={15} aria-hidden />} {war ? "Starts at war with" : tags.length === 1 ? "Puppet" : "Puppets"}
          </h3>
          <div>
            {tags.map((puppet) => (
              <button key={puppet} type="button" onClick={() => onNation(puppet)} title={`Show ${nationName(state, puppet)}`}>
                <Flag tag={puppet} w={27} h={18} title="" />
                <span>{nationName(state, puppet)}</span>
              </button>
            ))}
          </div>
        </section>
      ))}
      {boost && (
        <div className={`gg-info-boost ${boost.boost ? "" : "is-none"}`}>
          <Factory size={20} aria-hidden />
          <span>
            <small>Factory boost</small>
            <b>{boost.boost ? boostText(boost.boost) : "No boost"}</b>
            <span>{boost.boost ? `Starts with ${factories(boost.total)} instead of ${factories(boost.start)}` : `Starts with ${factories(boost.start)}`}</span>
          </span>
        </div>
      )}
      {generic && (
        <div className="gg-info-tree">
          <Network size={20} aria-hidden />
          <span>
            <small>Focus tree</small>
            <b>Generic tree</b>
            <span>The one Road to 56 gives small nations, instead of its own</span>
          </span>
        </div>
      )}
      {rules.length > 0 && (
        <section className="gg-info-rules">
          <h3>
            <ScrollText size={15} aria-hidden /> Special rules
          </h3>
          <ul>
            {rules.map((rule) => (
              <li key={`${rule.n}:${rule.text}`}>
                <em>{rule.n === null ? "Draft" : `Rule ${rule.n}`}</em>
                <span>
                  <Text text={rule.text} />
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {!boost && !generic && !master && rules.length === 0 && <p className="gg-info-plain">No factory boost and no special rules for this nation.</p>}
    </div>
  );
}
