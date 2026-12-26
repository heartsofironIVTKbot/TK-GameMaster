import { cookies } from "next/headers";
import { recordAudit } from "@/lib/auditLog";
import { HOME_GUILD_ID } from "@/lib/currentGuild";
import { DatabaseConfigError } from "@/lib/db";
import { BET_UNDO_SECONDS, betPhase, betProblem, NO_WINNER, type BetKind, type BetsView } from "@/lib/greatGame/bets";
import { changeRound, getBets, getMyBet, getStanding, placeBet, voidRivalBets, withdrawBet, type RoundChange } from "@/lib/greatGame/betStore";
import { DEMO_ORGANIZER } from "@/lib/greatGame/demo";
import type { GGState, GGTeam } from "@/lib/greatGame/model";
import { publicView } from "@/lib/greatGame/public";
import { featuredSlug, getState } from "@/lib/greatGame/store";
import { isSchedulerDemo } from "@/lib/scheduleStore";
import { getSession } from "@/lib/session";
import { isSystemAdmin } from "@/lib/systemAdmin";

/**
 * The Great Game's bets (/greatgame/bets, docs/great-game-bets.md).
 *
 * GET     the teams, how many bets each has, and your own points and bet
 * PUT     {team, kind, amount}  place your bet, or change it, while bets are open
 * DELETE  take your bet back, while bets are open
 * POST    {action: "close" | "extend" | "winner" | "undo", team?}  organizers
 *
 * Nothing here changes anyone's points: the bot settles once a winner is named.
 */

const headers = { "Cache-Control": "private, no-store" };
const refuse = (error: string, status: number) => Response.json({ error }, { status, headers });

function failure(error: unknown) {
  if (error instanceof DatabaseConfigError) return refuse(error.message, 503);
  console.error("[greatgame/bets] request failed:", error);
  return refuse("Bets are unavailable right now. Try again in a moment.", 503);
}

interface Viewer {
  id: string;
  name: string;
  /** Runs the bets. Not while playing: like in the draft room, that needs someone without a team. */
  organizer: boolean;
  ownTeam: string | null;
}

const membersOf = (team: GGTeam) => [team.captain, team.vice, ...team.recruits].filter((id): id is string => Boolean(id));

/** Anyone logged in (the draft room is the private part, not this). */
async function viewerOf(state: GGState): Promise<Viewer | null> {
  let id: string;
  let name: string;
  if (isSchedulerDemo()) {
    id = (await cookies()).get("gg_as")?.value || DEMO_ORGANIZER;
    if (id === "nobody") return null;
    name = "Demo player";
  } else {
    const session = await getSession().catch(() => null);
    if (!session) return null;
    id = session.discord_id;
    name = session.ingame_nickname || session.username;
  }
  const person = state.config.people.find((entry) => entry.id === id);
  const admin = !isSchedulerDemo() && (await isSystemAdmin(id));
  const ownTeam = state.teams.find((team) => membersOf(team).includes(id))?.id ?? null;
  return {
    id,
    name: person?.name ?? name,
    organizer: !ownTeam && (admin || person?.role === "organizer" || person?.organizer === true),
    ownTeam,
  };
}

/** The event people can bet on: its teams must be locked. */
async function openEvent(): Promise<GGState | null> {
  const slug = await featuredSlug();
  const state = slug ? await getState(slug) : null;
  return state?.phase === "locked" || (state && isSchedulerDemo()) ? state : null;
}

async function viewOf(state: GGState, viewer: Viewer | null): Promise<BetsView> {
  const [pub, standing, bet] = await Promise.all([
    getBets(state.slug),
    viewer ? getStanding(viewer.id) : null,
    viewer ? getMyBet(state.slug, viewer.id) : null,
  ]);
  const shown = publicView(state).teams;
  const now = Math.floor(Date.now() / 1000);
  // Strongest major first, like the front page.
  const order = shown?.map((team) => team.name) ?? [];
  const teams = [...state.teams].sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
  return {
    title: state.config.title,
    teams: teams.map((team) => ({
      id: team.id,
      name: team.name,
      color: team.color,
      major: team.major,
      players: (shown?.find((entry) => entry.name === team.name)?.players ?? []).map((player) => player.name),
      bets: pub.teams[team.id] ?? 0,
    })),
    bets: pub.bets,
    settled: pub.settled,
    phase: betPhase(pub.round, now),
    round: pub.round,
    now,
    viewer: viewer && { name: viewer.name, organizer: viewer.organizer, own_team: viewer.ownTeam, standing, bet },
  };
}

export async function GET() {
  try {
    const state = await openEvent();
    if (!state) return refuse("There's nothing to bet on yet: the teams aren't locked.", 404);
    return Response.json(await viewOf(state, await viewerOf(state)), { headers });
  } catch (error) {
    return failure(error);
  }
}

async function bodyOf(request: Request): Promise<Record<string, unknown>> {
  const parsed: unknown = await request.json().catch(() => null);
  return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
}

export async function PUT(request: Request) {
  try {
    const [state, body] = await Promise.all([openEvent(), bodyOf(request)]);
    if (!state) return refuse("There's nothing to bet on yet.", 404);
    const viewer = await viewerOf(state);
    if (!viewer) return refuse("Log in with Discord to bet.", 401);
    const [{ round }, standing] = await Promise.all([getBets(state.slug), getStanding(viewer.id)]);
    const phase = betPhase(round, Math.floor(Date.now() / 1000));
    const problem = betProblem({ team: body.team, kind: body.kind, amount: body.amount }, { teams: state.teams, standing, ownTeam: viewer.ownTeam, phase });
    if (problem) return refuse(problem, 409);
    const team = state.teams.find((entry) => entry.id === body.team)!;
    await placeBet(state.slug, viewer, { team_id: team.id, team_name: team.name, kind: body.kind as BetKind, amount: body.amount as number });
    return Response.json(await viewOf(state, viewer), { headers });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE() {
  try {
    const state = await openEvent();
    if (!state) return refuse("There's nothing to bet on yet.", 404);
    const viewer = await viewerOf(state);
    if (!viewer) return refuse("Log in with Discord first.", 401);
    const { round } = await getBets(state.slug);
    if (betPhase(round, Math.floor(Date.now() / 1000)) !== "open") return refuse("Bets are closed, so your bet stands.", 409);
    await withdrawBet(state.slug, viewer.id);
    return Response.json(await viewOf(state, viewer), { headers });
  } catch (error) {
    return failure(error);
  }
}

const TOO_LATE: Record<RoundChange["kind"], string> = {
  close: "Bets are already closed.",
  extend: "The winner is already named, so bets can't open again.",
  winner: "Close the bets first. If they are closed, someone else has just named the winner.",
  undo: "The payout has already started, so the winner can't be taken back.",
};

export async function POST(request: Request) {
  try {
    const [state, body] = await Promise.all([openEvent(), bodyOf(request)]);
    if (!state) return refuse("There's nothing to bet on yet.", 404);
    const viewer = await viewerOf(state);
    if (!viewer?.organizer) return refuse("Only Great Game organizers who aren't playing can do this.", 403);
    let change: RoundChange;
    let did: string;
    if (body.action === "close") {
      [change, did] = [{ kind: "close" }, "closed the Great Game bets"];
    } else if (body.action === "extend") {
      [change, did] = [{ kind: "extend" }, "kept the Great Game bets open for 30 more minutes"];
    } else if (body.action === "undo") {
      [change, did] = [{ kind: "undo" }, "took back the Great Game winner"];
    } else if (body.action === "winner" && body.team === NO_WINNER) {
      [change, did] = [{ kind: "winner", team: NO_WINNER, name: "No winner" }, "called off all Great Game bets (no winner)"];
    } else if (body.action === "winner") {
      const team = state.teams.find((entry) => entry.id === body.team);
      if (!team) return refuse("Pick the team that won.", 400);
      [change, did] = [{ kind: "winner", team: team.id, name: team.name }, `named ${team.name} the Great Game winner (bets pay out in ${BET_UNDO_SECONDS / 60} minutes)`];
    } else {
      return refuse("Unknown action.", 400);
    }
    if (change.kind === "winner" && betPhase((await getBets(state.slug)).round, Math.floor(Date.now() / 1000)) === "closed") {
      await voidRivalBets(state.slug, state.teams.map((team) => ({ id: team.id, members: membersOf(team) })));
    }
    if (!(await changeRound(state.slug, viewer.id, change))) return refuse(TOO_LATE[change.kind], 409);
    await recordAudit({ guildId: HOME_GUILD_ID, category: "game", action: `gg_bets_${change.kind}`, actorId: viewer.id, actorName: viewer.name, summary: `${viewer.name} ${did}` });
    return Response.json(await viewOf(state, viewer), { headers });
  } catch (error) {
    return failure(error);
  }
}
