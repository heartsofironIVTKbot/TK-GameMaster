"use client";

import { Factory, ScrollText } from "lucide-react";
import { useMemo } from "react";
import type { GGState } from "@/lib/greatGame/model";
import { channelLabel, PlatformIcon, platformOf } from "./front/GGRoster";
import { pieces } from "./front/rulesetSearch";
import { boostText, factories, nationRules } from "./nationRules";
import { Avatar, person, SLOT_ROLE, teamMembers } from "./ggUi";

/**
 * The Great Game's own part of the nation drawer, above the usual facts: who
 * plays the nation (their picture opens their Discord card), its factory
 * boost and the ruleset's special rules for it.
 */

function Text({ text }: { text: string }) {
  return pieces(text, []).map((piece, i) => (piece.bold ? <b key={i}>{piece.text}</b> : piece.text));
}

export default function GGNationInfo({ state, tag, onPlayer }: { state: GGState; tag: string; onPlayer: (id: string) => void }) {
  const { boost, rules } = useMemo(() => nationRules(tag), [tag]);
  const team = state.teams.find((entry) => Object.values(entry.assign).includes(tag)) ?? null;
  const id = team ? (Object.entries(team.assign).find(([, nation]) => nation === tag)?.[0] ?? null) : null;
  const who = person(state, id);
  const slot = team && id ? teamMembers(team).indexOf(id) : -1;
  return (
    <div className="gg-info" style={team ? { ["--team" as string]: team.color } : undefined}>
      {who && team && (
        <div className="gg-info-player">
          <button type="button" onClick={() => onPlayer(who.id)} title={`${who.name}'s Discord profile`}>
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
      {!boost && rules.length === 0 && <p className="gg-info-plain">No factory boost and no special rules for this nation.</p>}
    </div>
  );
}
