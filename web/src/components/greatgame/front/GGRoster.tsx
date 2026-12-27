"use client";

import { useState } from "react";
import { shownAccount } from "@/lib/greatGame/accounts";
import type { GGPublic, GGPublicPerson, GGPublicProfile, GGPublicTeam } from "@/lib/greatGame/public";
import PlayerProfilePopover, { type ProfileBadge } from "../../PlayerProfilePopover";
import { Flag } from "../ggUi";

/**
 * The front page's roster: the seven captains, the seven content-creator
 * vice-captains and the fourteen recruits, each on a Discord-style card (their
 * banner, or their accent colour, and their picture). A card opens the same
 * Discord profile card as the live maps (names, roles, Open in Discord);
 * creators' channels are one click away. Once the draft has dealt the teams,
 * each card says which one its player is on.
 */

const GROUPS: { role: GGPublicPerson["role"]; title: string; text: string; badge: ProfileBadge }[] = [
  {
    role: "captain",
    title: "Captains",
    text: "Seasoned players. Each leads a team, plays its major and makes the picks.",
    badge: { label: "Captain", className: "border-pink-400/50 bg-pink-400/15 text-pink-300" },
  },
  {
    role: "vice",
    title: "Vice-captains",
    text: "Content creators, one per team. Their channels are a click away.",
    badge: { label: "Vice-captain", className: "border-cyan-400/50 bg-cyan-400/15 text-cyan-300" },
  },
  {
    role: "recruit",
    title: "Recruits",
    text: "Fourteen players, two to a team, dealt on face-down cards.",
    badge: { label: "Recruit", className: "border-violet-400/50 bg-violet-400/15 text-violet-300" },
  },
];

/** "https://www.youtube.com/@Name" → "@Name"; "https://www.twitch.tv/name" → "name". */
export function channelLabel(channel: string): string {
  const handle = channel.match(/@[\w.-]+/);
  if (handle) return handle[0].replace(/\.$/, "");
  return channel.replace(/^https?:\/\/(www\.)?/, "").replace(/^twitch\.tv\//, "").replace(/\/$/, "");
}

export function platformOf(channel: string): "youtube" | "twitch" | "link" {
  if (/youtube\.com|youtu\.be/i.test(channel)) return "youtube";
  if (/twitch\.tv/i.test(channel)) return "twitch";
  return "link";
}

export function PlatformIcon({ platform }: { platform: ReturnType<typeof platformOf> }) {
  if (platform === "youtube") {
    return (
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
        <rect x="1.5" y="4.5" width="21" height="15" rx="4.5" fill="#ff0033" />
        <path d="M10 8.6v6.8l5.8-3.4z" fill="#fff" />
      </svg>
    );
  }
  if (platform === "twitch") {
    return (
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
        <path d="M4.3 2 3 5.4v14h4.6V22h2.6l2.5-2.6h3.8L21 14.9V2zm15 12.1-2.9 2.9h-4.6l-2.5 2.5V17H5.4V3.7h13.9z" fill="#a970ff" />
        <path d="M15.6 7h1.7v5h-1.7zm-4.6 0h1.7v5H11z" fill="#a970ff" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden>
      <path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export function initialsOf(name: string): string {
  const words = name.split(/\s+/).filter(Boolean);
  return (words.length > 1 ? words.slice(0, 2).map((word) => word[0]) : [name.slice(0, 2)]).join("").toUpperCase();
}

function PersonCard({ person, profile, badge, team }: { person: GGPublicPerson; profile: GGPublicProfile | undefined; badge: ProfileBadge; team: GGPublicTeam | null }) {
  const [open, setOpen] = useState(false);
  const banner = profile?.banner ?? null;
  const accent = profile?.accent ?? null;
  const avatar = profile?.avatar ?? null;
  const platform = person.channel ? platformOf(person.channel) : null;
  const bannerStyle = banner
    ? { backgroundImage: `url("${banner}")` }
    : accent
      ? { backgroundImage: `linear-gradient(135deg, ${accent}, color-mix(in srgb, ${accent} 45%, #120726) 70%)` }
      : undefined;
  return (
    <li className={`ggf-pc is-${person.role} ${person.id ? "" : "is-tba"} ${open ? "is-open" : ""}`}>
      {person.id && (
        <button type="button" className="ggf-pc-hit" onClick={() => setOpen(true)} aria-label={`Discord profile of ${person.name}`} aria-expanded={open} />
      )}
      <div className={`ggf-pc-banner ${banner ? "is-image" : accent ? "is-accent" : ""}`} style={bannerStyle} aria-hidden />
      <div className="ggf-pc-avatar" aria-hidden>
        {avatar ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={avatar} alt="" loading="lazy" />
        ) : (
          <span>{person.id ? initialsOf(person.name) : "?"}</span>
        )}
      </div>
      <div className="ggf-pc-body">
        <h4 title={person.name}>{person.name}</h4>
        {profile?.username && <small className="ggf-pc-handle">@{profile.username}</small>}
        {team && (
          <span className="ggf-pc-team" style={{ ["--team" as string]: team.color }}>
            {team.major && <Flag tag={team.major} w={18} h={12} />}
            {team.name}
          </span>
        )}
        {person.note && <p>{person.note}</p>}
        {!person.id && <p>Named before the draft</p>}
      </div>
      {person.channel && platform && (
        <a className={`ggf-pc-channel is-${platform}`} href={person.channel} target="_blank" rel="noreferrer" title={`${person.name}'s channel`}>
          <PlatformIcon platform={platform} />
          <span>{channelLabel(person.channel)}</span>
        </a>
      )}
      {open && person.id && (
        <PlayerProfilePopover
          userId={shownAccount(person.id)}
          username={profile?.username ?? null}
          ingameNickname={person.name}
          avatarUrl={avatar}
          bannerUrl={banner}
          accentColor={accent ? parseInt(accent.slice(1), 16) : null}
          badges={[badge, ...(person.channel ? [{ label: "Content creator", className: "border-rose-400/50 bg-rose-400/15 text-rose-300" }] : [])]}
          onClose={() => setOpen(false)}
        />
      )}
    </li>
  );
}

export default function GGRoster({ event }: { event: GGPublic }) {
  return (
    <div className="ggf-roster">
      {GROUPS.map((group) => {
        const people = event.roster.filter((person) => person.role === group.role);
        if (!people.length) return null;
        return (
          <section key={group.role} className={`ggf-roster-group is-${group.role}`} aria-label={group.title}>
            <header className="ggf-roster-head">
              <h3>
                {group.title} <b>{people.length}</b>
              </h3>
              <p>{group.text}</p>
            </header>
            <ul className="ggf-roster-grid">
              {people.map((person, i) => (
                <PersonCard key={person.id ?? `tba-${i}`} person={person} profile={person.id ? event.profiles[person.id] : undefined} badge={group.badge} team={(person.id && event.teams?.find((team) => team.players.some((player) => player.id === person.id))) || null} />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
