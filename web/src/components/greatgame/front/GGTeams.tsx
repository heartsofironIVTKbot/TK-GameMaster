"use client";

import { useState } from "react";
import { shownAccount } from "@/lib/greatGame/accounts";
import type { GGPublic, GGPublicPlayer, GGPublicTeam } from "@/lib/greatGame/public";
import PlayerProfilePopover from "../../PlayerProfilePopover";
import { displayName, Flag } from "../ggUi";
import { channelLabel, initialsOf, PlatformIcon, platformOf } from "./GGRoster";

/**
 * The front page's teams: who the draft put where, and who plays what. Each
 * player opens their Discord card; a creator's channel is one click away. The
 * nations are there only once the teams are locked (lib/greatGame/public.ts).
 */

function Player({ event, team, player }: { event: GGPublic; team: GGPublicTeam; player: GGPublicPlayer }) {
  const [open, setOpen] = useState(false);
  const profile = player.id ? event.profiles[player.id] : undefined;
  const channel = event.roster.find((person) => person.id !== null && person.id === player.id)?.channel ?? null;
  return (
    <li>
      <button type="button" className="ggf-tp" disabled={!player.id} onClick={() => setOpen(true)} aria-haspopup="dialog" aria-expanded={open} title={player.id ? `${player.name}'s Discord profile` : undefined}>
        <span className="ggf-tp-avatar" aria-hidden>
          {profile?.avatar ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={profile.avatar} alt="" loading="lazy" />
          ) : (
            <span>{player.id ? initialsOf(player.name) : "?"}</span>
          )}
        </span>
        <span className="ggf-tp-name">
          <b>{player.name}</b>
          <small>{player.role}</small>
        </span>
      </button>
      {channel && (
        <a className="ggf-tp-channel" href={channel} target="_blank" rel="noreferrer" title={channelLabel(channel)} aria-label={`${player.name}'s channel: ${channelLabel(channel)}`}>
          <PlatformIcon platform={platformOf(channel)} />
        </a>
      )}
      {player.nation && (
        <span className="ggf-team-nation">
          <Flag tag={player.nation} w={30} h={20} title="" />
          {displayName(event.names[player.nation] ?? player.nation)}
        </span>
      )}
      {open && player.id && (
        <PlayerProfilePopover
          userId={shownAccount(player.id)}
          username={profile?.username ?? null}
          ingameNickname={player.name}
          avatarUrl={profile?.avatar ?? null}
          bannerUrl={profile?.banner ?? null}
          accentColor={profile?.accent ? parseInt(profile.accent.slice(1), 16) : null}
          badges={[
            { label: team.name, className: "border-pink-400/50 bg-pink-400/15 text-pink-300" },
            { label: player.role, className: "border-cyan-400/50 bg-cyan-400/15 text-cyan-300" },
          ]}
          onClose={() => setOpen(false)}
        />
      )}
    </li>
  );
}

export default function GGTeams({ event, teams }: { event: GGPublic; teams: GGPublicTeam[] }) {
  return (
    <div className="ggf-teams">
      {teams.map((team) => (
        <article key={team.name} className="ggf-team" style={{ ["--team" as string]: team.color }}>
          <header>
            <h3>{team.name}</h3>
            {team.major && <Flag tag={team.major} w={45} h={30} title={displayName(event.names[team.major] ?? team.major)} />}
          </header>
          <ul>
            {team.players.map((player, i) => (
              <Player key={player.id ?? `tba-${i}`} event={event} team={team} player={player} />
            ))}
          </ul>
        </article>
      ))}
    </div>
  );
}
