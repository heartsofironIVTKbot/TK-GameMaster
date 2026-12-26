import type { ResultSetHeader, RowDataPacket } from "mysql2";
import { HOME_GUILD_ID, playerRecords } from "@/lib/currentGuild";
import { getPool } from "@/lib/db";
import { memberRoleIds as serverRoles } from "@/lib/memberRoles";
import { memberRoleIds } from "@/lib/playerProfile";
import { isSchedulerDemo } from "@/lib/scheduleStore";
import { sharedCache } from "@/lib/ttlCache";
import {
  BET_EXTEND_SECONDS,
  BETS_CLOSE_AT,
  TRUSTED_AT,
  type BetKind,
  type BetRound,
  type BetStanding,
  type BetStatus,
  type MyBet,
} from "./bets";
import { demoBets, type DemoBet } from "./betsDemo";

/**
 * Great Game bets in the database: one row per bet and one per event (when
 * bets close, who won, how far the payout is). The website writes bets and the
 * winner; the bot reads the winner and settles (bot.py.py, "GREAT GAME BETS"),
 * creating the same tables: keep the DDL identical. Times are epoch seconds.
 *
 * Preview mode keeps everything in memory (betsDemo.ts).
 */

const BETS_DDL = `CREATE TABLE IF NOT EXISTS gg_bets (
  slug VARCHAR(40) NOT NULL,
  user_id VARCHAR(32) NOT NULL,
  user_name VARCHAR(64) NOT NULL,
  team_id VARCHAR(16) NOT NULL,
  team_name VARCHAR(80) NOT NULL,
  kind VARCHAR(8) NOT NULL,
  amount INT NOT NULL,
  placed_at BIGINT NOT NULL,
  status VARCHAR(8) NOT NULL DEFAULT 'open',
  change_points INT NULL,
  warned TINYINT NOT NULL DEFAULT 0,
  settled_at BIGINT NULL,
  told_at BIGINT NULL,
  PRIMARY KEY (slug, user_id)
)`;

const ROUNDS_DDL = `CREATE TABLE IF NOT EXISTS gg_bet_rounds (
  slug VARCHAR(40) NOT NULL PRIMARY KEY,
  guild_id VARCHAR(32) NOT NULL,
  closes_at BIGINT NOT NULL,
  winner_team VARCHAR(16) NULL,
  winner_name VARCHAR(80) NULL,
  decided_by VARCHAR(32) NULL,
  decided_at BIGINT NULL,
  payout_at BIGINT NULL,
  paid_at BIGINT NULL
)`;

const nowSec = () => Math.floor(Date.now() / 1000);
const numOrNull = (value: unknown) => (value === null || value === undefined ? null : Number(value));
const count = (value: unknown) => Math.max(0, Math.trunc(Number(value) || 0));

let tables: Promise<void> | null = null;
function ensureTables(): Promise<void> {
  tables ??= (async () => {
    await getPool().query(BETS_DDL);
    await getPool().query(ROUNDS_DDL);
  })().catch((error) => {
    tables = null;
    throw error;
  });
  return tables;
}

export interface BetsPublic {
  round: BetRound;
  /** Team id → how many people bet on it. */
  teams: Record<string, number>;
  bets: number;
  settled: number;
}

const publicCache = sharedCache<BetsPublic>("gg-bets", 8_000, 10);

/** What everyone sees: the round and how many bets each team has. */
export async function getBets(slug: string): Promise<BetsPublic> {
  if (isSchedulerDemo()) {
    const demo = demoBets();
    demo.settleDue();
    return tally(demo.round, [...demo.bets.values()].map((bet) => ({ team_id: bet.team_id, status: bet.status, n: 1 })));
  }
  return publicCache.get(slug, async () => {
    await ensureTables();
    const [[rounds], [rows]] = await Promise.all([
      getPool().query<RowDataPacket[]>("SELECT * FROM gg_bet_rounds WHERE slug = ?", [slug]),
      getPool().query<RowDataPacket[]>("SELECT team_id, status, COUNT(*) AS n FROM gg_bets WHERE slug = ? GROUP BY team_id, status", [slug]),
    ]);
    const row = rounds[0];
    const round: BetRound = {
      closes_at: Number(row?.closes_at ?? BETS_CLOSE_AT),
      winner_team: row?.winner_team ?? null,
      winner_name: row?.winner_name ?? null,
      decided_at: numOrNull(row?.decided_at),
      payout_at: numOrNull(row?.payout_at),
      paid_at: numOrNull(row?.paid_at),
    };
    return tally(round, rows.map((entry) => ({ team_id: String(entry.team_id), status: entry.status as BetStatus, n: Number(entry.n) })));
  });
}

function tally(round: BetRound, rows: { team_id: string; status: BetStatus; n: number }[]): BetsPublic {
  const teams: Record<string, number> = {};
  let bets = 0;
  let settled = 0;
  for (const row of rows) {
    teams[row.team_id] = (teams[row.team_id] ?? 0) + row.n;
    bets += row.n;
    if (row.status !== "open") settled += row.n;
  }
  return { round: { ...round }, teams, bets, settled };
}

/** A member's points and roles on TommyKay's server (null: not a member there). */
export async function getStanding(userId: string): Promise<BetStanding | null> {
  if (isSchedulerDemo()) return demoBets().standingOf(userId);
  const [[members], [users], held, roles] = await Promise.all([
    getPool().query<RowDataPacket[]>("SELECT 1 FROM web_member_directory WHERE guild_id = ? AND user_id = CAST(? AS UNSIGNED)", [HOME_GUILD_ID, userId]),
    // SELECT *, like the player's record page: works with any version of the table.
    getPool().query<RowDataPacket[]>(`SELECT * FROM ${playerRecords(HOME_GUILD_ID).table} WHERE ${playerRecords(HOME_GUILD_ID).where}`, [
      ...playerRecords(HOME_GUILD_ID).whereParams,
      userId,
    ]),
    memberRoleIds(userId, HOME_GUILD_ID),
    serverRoles(HOME_GUILD_ID),
  ]);
  if (!members.length) return null;
  const row = users[0] ?? {};
  const has = (role: string | null) => Boolean(role && held?.has(role));
  const rp = count(row.rp_commends);
  const hist = count(row.hist_commends);
  const pick = row.valor_trusted;
  return {
    rp,
    hist,
    merit: count(row.merit_points),
    rp_warns: count(row.rp_warns),
    hist_warns: count(row.hist_warns),
    banned: Boolean(Number(row.banned)) || Boolean(Number(row.hist_banned)),
    // Roles not mirrored yet: with enough commends, warn as if they were Trusted.
    rp_trusted: held ? has(roles.rp_trusted) : rp >= TRUSTED_AT,
    hist_trusted: held ? has(roles.hist_trusted) : hist >= TRUSTED_AT,
    vip: roles.vip_all.some((role) => has(role)),
    valor: has(roles.valor),
    valor_pick: pick === "Roleplay" || pick === "Historical" ? pick : null,
  };
}

export async function getMyBet(slug: string, userId: string): Promise<MyBet | null> {
  if (isSchedulerDemo()) {
    const bet = demoBets().bets.get(userId);
    return bet ? { ...bet } : null;
  }
  await ensureTables();
  const [rows] = await getPool().query<RowDataPacket[]>("SELECT * FROM gg_bets WHERE slug = ? AND user_id = ?", [slug, userId]);
  const row = rows[0];
  if (!row) return null;
  return {
    team_id: String(row.team_id),
    team_name: String(row.team_name),
    kind: row.kind as BetKind,
    amount: Number(row.amount),
    status: row.status as BetStatus,
    change: numOrNull(row.change_points),
    warned: Boolean(row.warned),
  };
}

/** Place or change a bet (the caller checked it with betProblem). */
export async function placeBet(slug: string, user: { id: string; name: string }, bet: { team_id: string; team_name: string; kind: BetKind; amount: number }): Promise<void> {
  if (isSchedulerDemo()) {
    demoBets().bets.set(user.id, { ...bet, status: "open", change: null, warned: false } satisfies DemoBet);
    return;
  }
  await ensureTables();
  await getPool().query(
    `INSERT INTO gg_bets (slug, user_id, user_name, team_id, team_name, kind, amount, placed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE user_name = VALUES(user_name), team_id = VALUES(team_id), team_name = VALUES(team_name),
       kind = VALUES(kind), amount = VALUES(amount), placed_at = VALUES(placed_at),
       status = 'open', change_points = NULL, settled_at = NULL`, // a called-off bet (voidRivalBets) counts again
    [slug, user.id, user.name.slice(0, 64), bet.team_id, bet.team_name.slice(0, 80), bet.kind, bet.amount, nowSec()],
  );
  publicCache.delete(slug);
}

export async function withdrawBet(slug: string, userId: string): Promise<void> {
  if (isSchedulerDemo()) {
    demoBets().bets.delete(userId);
    return;
  }
  await ensureTables();
  await getPool().query("DELETE FROM gg_bets WHERE slug = ? AND user_id = ? AND status = 'open'", [slug, userId]);
  publicCache.delete(slug);
}

/**
 * Players may only bet on their own team, but someone can join a team after
 * betting (a stand-in on game day). Called when the winner is named: those bets
 * are called off, and the bot tells them.
 */
export async function voidRivalBets(slug: string, teams: { id: string; members: string[] }[]): Promise<void> {
  if (isSchedulerDemo()) {
    for (const team of teams) {
      for (const id of team.members) {
        const bet = demoBets().bets.get(id);
        if (bet?.status === "open" && bet.team_id !== team.id) Object.assign(bet, { status: "void", change: 0 });
      }
    }
    return;
  }
  await ensureTables();
  for (const team of teams) {
    if (!team.members.length) continue;
    await getPool().query("UPDATE gg_bets SET status = 'void', change_points = 0, settled_at = ? WHERE slug = ? AND status = 'open' AND user_id IN (?) AND team_id <> ?", [
      nowSec(),
      slug,
      team.members,
      team.id,
    ]);
  }
}

export type RoundChange = { kind: "close" } | { kind: "extend" } | { kind: "winner"; team: string; name: string } | { kind: "undo" };

/** An organizer's step. False: the round had moved on (someone else was first, or the payout started). */
export async function changeRound(slug: string, actorId: string, change: RoundChange): Promise<boolean> {
  const now = nowSec();
  if (isSchedulerDemo()) return demoBets().change(change, now);
  await ensureTables();
  await getPool().query("INSERT IGNORE INTO gg_bet_rounds (slug, guild_id, closes_at) VALUES (?, ?, ?)", [slug, HOME_GUILD_ID, BETS_CLOSE_AT]);
  // Each is one conditional statement, so two organizers pressing at once can't both succeed.
  const [sql, params]: [string, unknown[]] =
    change.kind === "close"
      ? ["UPDATE gg_bet_rounds SET closes_at = ? WHERE slug = ? AND winner_team IS NULL AND closes_at > ?", [now, slug, now]]
      : change.kind === "extend"
        ? ["UPDATE gg_bet_rounds SET closes_at = GREATEST(closes_at, ?) + ? WHERE slug = ? AND winner_team IS NULL", [now, BET_EXTEND_SECONDS, slug]]
        : change.kind === "winner"
          ? [
              "UPDATE gg_bet_rounds SET winner_team = ?, winner_name = ?, decided_by = ?, decided_at = ? WHERE slug = ? AND winner_team IS NULL AND closes_at <= ?",
              [change.team, change.name.slice(0, 80), actorId, now, slug, now],
            ]
          : [
              "UPDATE gg_bet_rounds SET winner_team = NULL, winner_name = NULL, decided_by = NULL, decided_at = NULL WHERE slug = ? AND winner_team IS NOT NULL AND payout_at IS NULL",
              [slug],
            ];
  const [result] = await getPool().query<ResultSetHeader>(sql, params);
  publicCache.delete(slug);
  return result.affectedRows > 0;
}

