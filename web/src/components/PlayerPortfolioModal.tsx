"use client";

import { Check, Clock, Medal, Star, TriangleAlert, X } from "lucide-react";
import ModeIcon from "@/components/schedule/ModeIcon";
import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import WantedPosterSlot from "@/components/wanted/WantedPosterSlot";
import type {
  BanRoad,
  DishonoredRestriction,
  GameBanInfo,
  ModerationEvent,
  ModeStanding,
  PlayerPortfolio,
  StandingStatus,
  TrustedRoad,
} from "@/lib/playerTypes";
import { VERIFIED_TRACKS } from "@/lib/memberRolesTypes";
import { formatRelative } from "@/lib/timeEngine";

/**
 * Host-only player portfolio: the bot's /report on the web, laid out as
 * progress "roads" — attendance, mode standings, Road to Trusted, Road to
 * Valor, Road to Ban — plus Dishonored / Game Banned details (only when
 * active) and the latest 20 games. Rendered into <body> so it covers the
 * whole page regardless of where the profile card sits.
 */

const STATUS_STYLE: Record<StandingStatus, { label: string; className: string }> = {
  clear: { label: "Clear", className: "text-emerald-300" },
  banned: { label: "Banned", className: "text-rose-300" },
};

function formatDate(epochSec: number): string {
  return new Date(epochSec * 1000).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function formatDateTime(epochSec: number): string {
  return new Date(epochSec * 1000).toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function percentTone(percent: number): string {
  if (percent >= 80) return "text-emerald-300";
  if (percent >= 50) return "text-brand-300";
  return "text-rose-300";
}

export default function PlayerPortfolioModal({
  userId,
  name,
  handle,
  avatarUrl,
  game = null,
  onClose,
}: {
  userId: string;
  name: string;
  handle: string | null;
  avatarUrl: string | null;
  /** The game it's opened from: that game's server's record (else the host pages' server). */
  game?: string | null;
  onClose: () => void;
}) {
  const [portfolio, setPortfolio] = useState<PlayerPortfolio | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/players/${userId}/portfolio${game ? `?game=${encodeURIComponent(game)}` : ""}`, { cache: "no-store" })
      .then(async (response) => {
        const body = (await response.json().catch(() => null)) as
          | { portfolio?: PlayerPortfolio; error?: string }
          | null;
        if (cancelled) return;
        if (!response.ok || !body?.portfolio) setError(body?.error ?? "Could not load the portfolio.");
        else setPortfolio(body.portfolio);
      })
      .catch(() => {
        if (!cancelled) setError("Network error — try again.");
      });
    return () => {
      cancelled = true;
    };
  }, [userId, game]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const anyBanned = (portfolio?.game_bans.length ?? 0) > 0;

  return createPortal(
    <div
      className="fixed inset-0 z-[2000] flex items-center justify-center bg-ink-950/70 p-4"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-label={`Portfolio of ${name}`}
        className={`gm-fade-up flex max-h-[min(90vh,880px)] w-full max-w-xl flex-col overflow-hidden gm-cut [--cut:12px] border bg-ink-900 shadow-2xl ${ anyBanned ? "border-rose-500/50" : "border-ink-700" }`}
      >
        <header className="flex items-center gap-3 border-b border-ink-800 px-5 py-4">
          <div className="h-12 w-12 shrink-0 overflow-hidden rounded-full bg-ink-800">
            {avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={avatarUrl} alt="" className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-lg font-bold text-ink-300">
                {name.charAt(0).toUpperCase()}
              </div>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-brand-300">Player career report</p>
            <p className="truncate text-lg font-bold text-ink-100">{name}</p>
            {handle && <p className="truncate text-xs text-ink-400">@{handle}</p>}
          </div>
          <a
            href={`/database?player=${userId}`}
            className="gm-cut [--cut:7px] border border-brand-400/40 bg-brand-400/10 px-2.5 py-1.5 text-xs font-bold text-brand-200 hover:bg-brand-400/20"
            title="Give or take commends, warnings, bans and Dishonored"
          >
            Moderate
          </a>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close portfolio"
            className="gm-cut [--cut:7px] px-2.5 py-1.5 text-sm text-ink-400 hover:bg-ink-800 hover:text-ink-100"
          >
            ✕
          </button>
        </header>

        <div className="roster-scroll flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {!portfolio && !error && <p className="text-sm text-ink-400">Loading report…</p>}
          {error && (
            <p className="gm-cut [--cut:7px] border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-100">{error}</p>
          )}
          {portfolio && <PortfolioBody portfolio={portfolio} game={game} />}
        </div>
      </div>
    </div>,
    document.body,
  );
}

/**
 * The portfolio content (also shown on the Database page's player record).
 * `playerView`: the player's own profile — staff names and the private
 * host-log links are left out ("By staff").
 */
export function PortfolioBody({
  portfolio,
  playerView = false,
  game = null,
}: {
  portfolio: PlayerPortfolio;
  playerView?: boolean;
  /** The game it's shown for (the map's player card): its server's Wanted poster. */
  game?: string | null;
}) {
  const attendancePercent =
    portfolio.attendance_tracked > 0 ? Math.round((portfolio.attended / portfolio.attendance_tracked) * 100) : null;

  return (
    <>
      {/* Their Wanted poster, once they've been in a Wanted game. */}
      <WantedPosterSlot playerId={portfolio.discord_id} gameId={game} />

      {/* Career summary */}
      <section className="grid grid-cols-2 gap-2">
        <Tile label="Total games">
          <p className="text-2xl font-bold text-ink-100">{portfolio.total_games}</p>
        </Tile>
        <Tile label="Games attended">
          <p className="text-2xl font-bold text-ink-100">{portfolio.attended}</p>
          <p className="pr-14 text-[10px] text-ink-500" title="Games whose attendance has been taken">
            of {portfolio.attendance_tracked} tracked
          </p>
          <span
            className={`absolute bottom-2 right-3 text-lg font-bold ${ attendancePercent === null ? "text-ink-500" : percentTone(attendancePercent) }`}
            title="Attendance rate"
          >
            {attendancePercent === null ? "—" : `${attendancePercent}%`}
          </span>
        </Tile>
      </section>

      {/* Mode standings */}
      <section>
        <SectionTitle>Mode standings</SectionTitle>
        <div className="overflow-hidden gm-cut [--cut:9px] border border-ink-800">
          {portfolio.standings.map((standing) => (
            <StandingRow key={standing.mode} standing={standing} />
          ))}
          <div className="flex items-center gap-3 bg-ink-950/40 px-3 py-2 text-sm">
            <span className="flex w-28 items-center gap-1.5 font-bold text-ink-100"><Medal aria-hidden className="h-4 w-4 text-yellow-300" />Merit</span>
            <span className="flex-1 text-xs text-ink-400">
              {portfolio.hearts_of_valor ? "Hearts of Valor earned" : "Shared across all modes"}
            </span>
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-ink-300" title="Merit points">
              <Medal aria-hidden className="h-3.5 w-3.5" />{portfolio.merit_points}
            </span>
          </div>
        </div>
      </section>

      {/* Road to Trusted */}
      <RoadCard title="Road to Trusted" hint={`${portfolio.trusted[0]?.required ?? 5} commends, the mode's Verified role, no game ban`}>
        {portfolio.trusted.map((road) => (
          <TrustedRow key={road.mode} road={road} />
        ))}
      </RoadCard>

      {/* Road to Valor */}
      <RoadCard
        title="Road to Valor"
        hint={`${portfolio.merit_rules.valor_merit} Merit + ${portfolio.merit_rules.valor_attended} attended games · no current warning`}
        badge={portfolio.hearts_of_valor ? "Earned" : null}
      >
        <ProgressRow
          label="Merit"
          value={portfolio.merit_points}
          goal={portfolio.merit_rules.valor_merit}
          barClass="bg-brand-400"
        />
        <ProgressRow
          label="Attended games"
          value={portfolio.attended}
          goal={portfolio.merit_rules.valor_attended}
          barClass="bg-sky-400"
        />
        {!portfolio.hearts_of_valor &&
          portfolio.merit_points >= portfolio.merit_rules.valor_merit &&
          portfolio.attended >= portfolio.merit_rules.valor_attended &&
          portfolio.standings.some((standing) => standing.warns > 0) && (
            <p className="mt-1 text-[10px] font-semibold text-brand-300">
              Requirements met — held back by a current warning (they were told to open a ticket).
            </p>
          )}
      </RoadCard>

      {/* Road to Ban */}
      <RoadCard title="Road to ban" hint={`${portfolio.bans[0]?.limit ?? 3} warnings in a mode = automatic game ban`}>
        {portfolio.bans.map((road) => (
          <BanRow key={road.mode} road={road} />
        ))}
      </RoadCard>

      {/* Only when active */}
      {portfolio.dishonored.length > 0 && (
        <section className="gm-cut [--cut:9px] border border-rose-500/40 bg-rose-500/10 px-3 py-2.5">
          <SectionTitle>Dishonored title, active</SectionTitle>
          <div className="space-y-2.5">
            {portfolio.dishonored.map((entry) => (
              <DishonoredDetails key={entry.category} entry={entry} />
            ))}
          </div>
        </section>
      )}
      {portfolio.game_bans.length > 0 && (
        <section className="gm-cut [--cut:9px] border border-rose-500/50 bg-rose-500/10 px-3 py-2.5">
          <SectionTitle>Game banned</SectionTitle>
          <div className="space-y-2.5">
            {portfolio.game_bans.map((ban) => (
              <GameBanDetails key={ban.mode} ban={ban} playerView={playerView} />
            ))}
          </div>
        </section>
      )}

      {/* Moderation log (moderation_events) */}
      {portfolio.events.length > 0 && (
        <section>
          <SectionTitle>Moderation history (latest 20)</SectionTitle>
          <ul className="overflow-hidden gm-cut [--cut:9px] border border-ink-800">
            {portfolio.events.map((event, index) => (
              <EventRow key={`${event.created_at}-${event.action}-${index}`} event={event} playerView={playerView} />
            ))}
          </ul>
        </section>
      )}

      {/* Recent games */}
      <section>
        <SectionTitle>Recent games (latest 20)</SectionTitle>
        {portfolio.history.length === 0 ? (
          <p className="text-sm text-ink-500">No game history recorded.</p>
        ) : (
          <ul className="overflow-hidden gm-cut [--cut:9px] border border-ink-800">
            {portfolio.history.map((game) => (
              <li
                key={game.thread_id}
                className="flex items-center gap-2.5 border-b border-ink-800 bg-ink-950/40 px-3 py-1.5 text-xs last:border-b-0"
              >
                <span title={game.present === null ? "Attendance not taken yet" : game.present ? "Showed up" : "No-show"}>
                  {game.present === null ? <Clock aria-hidden className="h-3.5 w-3.5 text-ink-400" /> : game.present ? <Check aria-hidden className="h-3.5 w-3.5 text-emerald-300" strokeWidth={2.5} /> : <X aria-hidden className="h-3.5 w-3.5 text-rose-300" strokeWidth={2.5} />}
                </span>
                <span className="min-w-0 flex-1 truncate font-bold text-ink-100">{game.nation}</span>
                <span className="max-w-[40%] truncate text-ink-400">{game.mode}</span>
                <span className="w-24 shrink-0 text-right text-ink-500">{formatDate(game.ts)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

function SectionTitle({ children }: { children: ReactNode }) {
  return <h3 className="mb-1.5 text-xs font-semibold text-ink-400">{children}</h3>;
}

function Tile({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="relative gm-cut [--cut:9px] border border-ink-800 bg-ink-950/50 px-3 py-2.5">
      <p className="text-xs font-semibold text-ink-500">{label}</p>
      {children}
    </div>
  );
}

function StandingRow({ standing }: { standing: ModeStanding }) {
  const status = STATUS_STYLE[standing.status];
  return (
    <div className="flex items-center gap-3 border-b border-ink-800 bg-ink-950/40 px-3 py-2 text-sm">
      <span className="flex w-28 items-center gap-1.5 font-bold text-ink-100">
        <ModeIcon mode={standing.mode} className="h-4 w-4 shrink-0 text-ink-300" /> {standing.mode}
      </span>
      <span className={`flex-1 text-xs font-bold ${status.className}`}>{status.label}</span>
      <span className="text-xs font-semibold text-ink-300" title="Commends"><Star aria-hidden className="mr-1 inline h-3.5 w-3.5 text-emerald-300" />{standing.commends}</span>
      <span className="w-10 text-right text-xs font-semibold text-ink-300" title="Warnings">
        <TriangleAlert aria-hidden className="mr-1 inline h-3.5 w-3.5 text-yellow-300" />{standing.warns}
      </span>
    </div>
  );
}

function RoadCard({
  title,
  hint,
  badge = null,
  children,
}: {
  title: string;
  hint: string;
  badge?: string | null;
  children: ReactNode;
}) {
  return (
    <section className="gm-cut [--cut:9px] border border-ink-800 bg-ink-950/40 px-3 py-2.5">
      <div className="flex items-center gap-2">
        <h3 className="text-xs font-semibold text-ink-300">{title}</h3>
        {badge && (
          <span className="gm-cut [--cut:5px] bg-brand-400/15 px-1.5 py-0.5 text-[10px] font-bold uppercase text-brand-300">
            {badge}
          </span>
        )}
      </div>
      <p className="mb-2 text-[10px] text-ink-500">{hint}</p>
      <div className="space-y-2.5">{children}</div>
    </section>
  );
}

function Bar({ fraction, barClass }: { fraction: number; barClass: string }) {
  return (
    <div className="h-2 overflow-hidden rounded-full bg-ink-800">
      <div
        className={`h-full rounded-full transition-[width] duration-500 ${barClass}`}
        style={{ width: `${Math.round(Math.min(1, Math.max(0, fraction)) * 100)}%` }}
      />
    </div>
  );
}

function ProgressRow({ label, value, goal, barClass }: { label: string; value: number; goal: number; barClass: string }) {
  const done = value >= goal;
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-[11px] font-semibold">
        <span className="text-ink-300">{label}</span>
        <span className={done ? "text-emerald-300" : "text-ink-400"}>
          {done ? "✓ " : ""}
          {value}/{goal}
          {!done && <span className="text-ink-500"> · {goal - value} to go</span>}
        </span>
      </div>
      <Bar fraction={value / goal} barClass={barClass} />
    </div>
  );
}

function TrustedRow({ road }: { road: TrustedRoad }) {
  const trusted = road.has_role ?? (road.commends >= road.required && road.verified && !road.banned);
  const blockers = [
    // Each mode has its own Verified role (RP Verified, Hist Verified), as the Roles panel shows.
    !road.verified && `Needs ${VERIFIED_TRACKS.find((entry) => entry.track === road.mode)?.label ?? "the Verified role"}`,
    road.banned && "Game banned",
  ].filter((value): value is string => Boolean(value));
  const missing = Math.max(0, road.required - road.commends);
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-[11px] font-semibold">
        <span className="flex items-center gap-1.5 text-ink-300">
          <ModeIcon mode={road.mode} className="h-4 w-4 shrink-0 text-ink-300" /> {road.mode}
        </span>
        <span className={trusted ? "text-emerald-300" : "text-ink-400"}>
          {trusted ? (
            "✓ Trusted"
          ) : (
            <>
              <Star aria-hidden className="mr-1 inline h-3.5 w-3.5" />{road.commends}/{road.required}
              {missing > 0 && <span className="text-ink-500"> · {missing} to go</span>}
            </>
          )}
        </span>
      </div>
      <Bar fraction={trusted ? 1 : road.commends / road.required} barClass="bg-emerald-400" />
      {!trusted && blockers.length > 0 && (
        <p className="mt-1 text-[10px] font-semibold text-rose-300">Blocked: {blockers.join(" · ")}</p>
      )}
    </div>
  );
}

function BanRow({ road }: { road: BanRoad }) {
  const fraction = road.banned ? 1 : road.warns / road.limit;
  const barClass = road.banned || road.warns >= road.limit ? "bg-rose-500" : road.warns >= road.limit - 1 ? "bg-orange-400" : "bg-brand-300";
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-[11px] font-semibold">
        <span className="flex items-center gap-1.5 text-ink-300">
          <ModeIcon mode={road.mode} className="h-4 w-4 shrink-0 text-ink-300" /> {road.mode}
        </span>
        <span className={road.banned ? "text-rose-300" : road.warns > 0 ? "text-orange-200" : "text-ink-400"}>
          {road.banned ? "Banned" : `${road.warns}/${road.limit}`}
          {!road.banned && road.warns > 0 && (
            <span className="text-ink-500"> · {road.limit - road.warns} more = ban</span>
          )}
        </span>
      </div>
      <Bar fraction={fraction} barClass={barClass} />
    </div>
  );
}

function DetailLine({ label, children }: { label: string; children: ReactNode }) {
  return (
    <p className="text-xs text-rose-50">
      <span className="font-bold text-rose-200">{label}: </span>
      {children}
    </p>
  );
}

function DishonoredDetails({ entry }: { entry: DishonoredRestriction }) {
  const what = [
    entry.all_majors ? "all Major nations" : entry.majors.length ? `Majors — ${entry.majors.join(", ")}` : null,
    entry.minors.length ? `Minors — ${entry.minors.join(", ")}` : null,
  ]
    .filter(Boolean)
    .join("; ");
  return (
    <div className="space-y-0.5 gm-cut [--cut:7px] bg-ink-950/40 px-2.5 py-2">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-xs font-bold text-ink-100">
          <ModeIcon mode={entry.category} className="h-4 w-4 shrink-0 text-ink-300" /> {entry.category}
        </p>
        <LogLink url={entry.log_url} />
      </div>
      <DetailLine label="Banned from">{what}</DetailLine>
      <DetailLine label="Why">{entry.reason ?? "(no reason recorded)"}</DetailLine>
      <DetailLine label="Since">{entry.since ? formatDate(entry.since) : "unknown"}</DetailLine>
      <DetailLine label="Until">
        {entry.expires_at
          ? `${formatDateTime(entry.expires_at)} (${formatRelative(entry.expires_at * 1000)})`
          : "Permanent — until lifted by staff"}
      </DetailLine>
    </div>
  );
}

function LogLink({ url }: { url: string | null | undefined }) {
  if (!url) return null;
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className="shrink-0 gm-cut [--cut:5px] border border-ink-700 px-1.5 py-0.5 text-[10px] font-bold text-sky-300 hover:border-sky-400/60 hover:text-sky-200"
      title="Open the host-log message in Discord"
    >
      Log
    </a>
  );
}

function GameBanDetails({ ban, playerView }: { ban: GameBanInfo; playerView: boolean }) {
  return (
    <div className="space-y-0.5 gm-cut [--cut:7px] bg-ink-950/40 px-2.5 py-2">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-xs font-bold text-ink-100">
          <ModeIcon mode={ban.mode} className="h-4 w-4 shrink-0 text-ink-300" /> {ban.mode}
        </p>
        <LogLink url={ban.log_url} />
      </div>
      <DetailLine label="Why">
        {ban.reason ??
          (ban.automatic
            ? `Reached ${ban.warns} warnings (automatic ban)`
            : "Issued by staff — no reason recorded")}
      </DetailLine>
      {(ban.issued_by || ban.automatic || playerView) && (
        <DetailLine label="Issued by">{ban.issued_by ?? (ban.automatic ? "GameMaster (automatic)" : "Staff")}</DetailLine>
      )}
      {ban.issued_at && <DetailLine label="Since">{formatDateTime(ban.issued_at)}</DetailLine>}
      <DetailLine label="Recorded in">
        {ban.game ? `${ban.game.nation} · ${ban.game.mode} · ${formatDate(ban.game.ts)}` : "Not tied to a game"}
      </DetailLine>
      <DetailLine label="Duration">Until lifted by staff</DetailLine>
    </div>
  );
}

const EVENT_TONE: Record<string, string> = {
  commend: "text-emerald-300",
  merit: "text-brand-300",
  valor_earned: "text-brand-300",
  warn: "text-orange-300",
  ban: "text-rose-300",
  dishonored_give: "text-rose-300",
};

function EventRow({ event, playerView }: { event: ModerationEvent; playerView: boolean }) {
  const tone = EVENT_TONE[event.action] ?? "text-ink-300";
  const title = [event.mode, event.label].filter(Boolean).join(" ");
  return (
    <li className="border-b border-ink-800 bg-ink-950/40 px-3 py-2 text-xs last:border-b-0">
      <div className="flex items-center gap-2">
        <span className={`min-w-0 flex-1 truncate font-bold ${tone}`}>
          {title}
          {event.amount ? ` ×${event.amount}` : ""}
        </span>
        <span className="shrink-0 text-ink-500">{formatDate(event.created_at)}</span>
        <LogLink url={event.log_url} />
      </div>
      {event.reason && <p className="mt-0.5 text-ink-300">{event.reason}</p>}
      <p className="mt-0.5 text-[10px] text-ink-500">
        {event.automatic ? "Automatic" : event.issued_by ? `By ${event.issued_by}` : playerView ? "By staff" : "Issuer unknown"}
      </p>
    </li>
  );
}
