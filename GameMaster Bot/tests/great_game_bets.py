"""Great Game bets (2026-12-26): the payout.

What a bet changes (the same cases as the website's test), the points and the
result saved together and only once, Trusted and Hearts of Valor afterwards,
the DM, and a payout that a restart or an error interrupts. Discord and the
database are faked; nothing is connected.

Run from the repo root with the bot's packages installed:
  python "GameMaster Bot/tests/great_game_bets.py"
"""
import asyncio
import contextlib
import importlib.util
import io
import json
import os
import re
import types

BOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(BOT)
for key in ("MYSQL_HOST", "MYSQL_USER", "MYSQL_PASSWORD", "MYSQL_DATABASE", "DISCORD_BOT_TOKEN"):
    os.environ[key] = ""  # loading the bot file must not reach the real database
spec = importlib.util.spec_from_file_location("gm", os.path.join(BOT, "bot.py.py"))
gm = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gm)

results = []


def check(name, ok, detail=""):
    results.append(f"{'PASS' if ok else 'FAIL'}  {name}{'  (' + repr(detail) + ')' if detail != '' and not ok else ''}")


COLUMNS = {"rp": "commends", "hist": "hist_commends", "merit": "merit_points", "rp_warns": "warns", "hist_warns": "hist_warns", "banned": "banned"}


def person(**have):
    base = {"commends": 0, "hist_commends": 0, "merit_points": 0, "warns": 0, "hist_warns": 0, "banned": False, "hist_banned": False, "valor_trusted": None}
    return {**base, **{COLUMNS.get(key, key): value for key, value in have.items()}}


# ————— The rules, on the website's cases —————
with open(os.path.join(BOT, "..", "web", "tests", "fixtures", "gg-bets.json"), encoding="utf-8") as file:
    for case in json.load(file)["cases"]:
        got = gm._gg_bet_outcome(person(**case["have"]), {"team_id": "t1", "kind": case["kind"], "amount": case["amount"]}, case["winner"])
        check(f"rule: {case['name']}", got == (case["status"], case["change"], case["warned"]), got)


# ————— A small database: bets, one round and the players' records —————
USERS_COLUMNS = {"rp_commends": "commends", "hist_commends": "hist_commends", "merit_points": "merit_points", "rp_warns": "warns", "hist_warns": "hist_warns"}
SERVER = 1434977277115891725
db = types.SimpleNamespace(bets={}, users={}, round=None, fail_users=set(), slow_users=set(), busy_users=set(), commits=0)


class Cursor:
    def __init__(self, conn):
        self.conn, self.rowcount = conn, 0

    def execute(self, sql, params=()):
        if sql.startswith("UPDATE gg_bets SET status"):
            status, change, warned, at, _slug, uid = params
            bet = db.bets.get(uid)
            self.rowcount = 0
            if bet and bet["status"] == "open":
                self.rowcount = 1
                self.conn.pending.append((bet, {"status": status, "change_points": change, "warned": warned, "settled_at": at}))
            return
        found = re.fullmatch(r"UPDATE (\w+) SET (\w+) = %s, (\w+) = %s WHERE (.+)", sql)
        assert found, sql
        uid = params[-1]
        assert found[1] == "guild_users" and params[2] == str(SERVER), (sql, params)  # the round's own server
        if uid in db.fail_users:
            raise RuntimeError("the database went away")
        self.conn.pending.append((db.users[uid], {USERS_COLUMNS[found[2]]: params[0], USERS_COLUMNS[found[3]]: params[1]}))

    def close(self):
        pass


class Connection:
    def __init__(self):
        self.pending = []

    def cursor(self, **_):
        return Cursor(self)

    def commit(self):
        db.commits += 1
        for row, changes in self.pending:
            row.update(changes)
        self.pending = []

    def rollback(self):
        self.pending = []

    def close(self):
        assert not self.pending, "left without commit or rollback"


def query(sql, params=(), *, fetch=None, commit=False):
    if sql.startswith("CREATE TABLE"):
        return None
    if sql.startswith("UPDATE gg_bet_rounds SET payout_at"):
        at, _slug, before = params
        if db.round["payout_at"] is None and db.round["winner_team"] and db.round["decided_at"] <= before:
            db.round["payout_at"] = at
        return None
    if sql.startswith("UPDATE gg_bet_rounds SET paid_at"):
        db.round["paid_at"] = params[0]
        return None
    if sql.startswith("UPDATE gg_bets SET told_at"):
        db.bets[params[2]]["told_at"] = params[0]
        return None
    if sql.startswith("SELECT * FROM gg_bet_rounds WHERE winner_team"):
        due = db.round["winner_team"] and db.round["paid_at"] is None and db.round["decided_at"] <= params[0]
        return [dict(db.round)] if due else []
    if sql.startswith("SELECT * FROM gg_bet_rounds"):
        return dict(db.round)
    if sql.startswith("SELECT * FROM gg_bets"):
        return [dict(bet) for bet in db.bets.values() if bet["status"] == "open" or bet["told_at"] is None]
    assert sql.startswith("SELECT kind, status, COUNT(*)"), sql
    groups = {}
    for bet in db.bets.values():
        group = groups.setdefault((bet["kind"], bet["status"]), {"kind": bet["kind"], "status": bet["status"], "bets": 0, "points": 0, "warned": 0})
        group["bets"] += 1
        group["points"] += abs(bet["change_points"] or 0)
        group["warned"] += bet["warned"]
    return list(groups.values())


class Role:
    def __init__(self, id, name):
        self.id, self.name = id, name


TRUSTED, HIST_TRUSTED, VERIFIED, VALOR = Role(11, "Roleplay Trusted"), Role(12, "Historical Trusted"), Role(13, "Verified"), Role(14, "Hearts of Valor")


class Member:
    def __init__(self, uid, roles):
        self.id, self.roles, self.guild, self.dms = int(uid), list(roles), guild, []

    def get_role(self, id):
        return next((role for role in self.roles if role.id == id), None)

    async def add_roles(self, role, reason=None):
        self.roles.append(role)

    async def remove_roles(self, role, reason=None):
        self.roles.remove(role)

    async def send(self, content=None, embed=None, view=None):
        self.dms.append(embed)


members = {}
guild = types.SimpleNamespace(id=SERVER, get_member=lambda uid: members.get(str(uid)),
                              get_role=lambda id: next((role for role in (TRUSTED, HIST_TRUSTED, VERIFIED, VALOR) if role.id == id), None))
events, host_log = [], []


async def host_log_embed(embed, content=None, **_):
    host_log.append(embed)


async def refresh():
    gm._player_stats_cache.replace({uid: dict(row) for uid, row in db.users.items()})


late = []  # saves that outlast their timeout and finish afterwards


async def direct(func, *args, label=""):
    if label == "great game bet" and args[0]["user_id"] in db.slow_users:
        late.append(lambda: func(*args))
        raise TimeoutError("the database is slow")
    if label == "great game bet" and args[0]["user_id"] in db.busy_users:
        stats = gm._player_stats_cache[args[0]["user_id"]]
        stats["commends"] += 1  # a host gives a commend while the bet is being saved
        db.users[args[0]["user_id"]].update(stats)
    return func(*args)


async def nothing(*_args, **_kwargs):
    return None


async def saved(uid, stats):
    db.users[str(uid)].update(stats)


gm._guild_settings_query_mysql = query
gm._db_get_connection = Connection
gm._run_mysql_io = direct
gm._refresh_player_stats_cache = refresh
gm.send_host_log_embed = host_log_embed
gm.record_moderation_event = lambda uid, action, **more: events.append((str(uid), action, more.get("mode"), more.get("amount")))
gm.save_mysql_player_stats = saved
gm._guild_active = lambda: True
gm._qualifies_for_valor = lambda uid, stats: stats["merit_points"] >= 25
gm._resolve_dm_target = nothing
gm.bot = types.SimpleNamespace(get_guild=lambda gid: guild if gid == SERVER else None, wait_until_ready=nothing)
gm._SERVER_SETTINGS_READY = True
contexts = {
    "Roleplay": {"label": "Roleplay", "key_warn": "warns", "key_commend": "commends", "key_ban": "banned", "role_trusted": 11, "role_verified": 13, "role_banned": 15},
    "Historical": {"label": "Historical", "key_warn": "hist_warns", "key_commend": "hist_commends", "key_ban": "hist_banned", "role_trusted": 12, "role_verified": 13, "role_banned": 16},
}
gm.get_mod_context = contexts.get
gm.ROLE_IDS = {**dict(gm.ROLE_IDS), "VALOR": 14}
gm._VALOR_TRUSTED_LABEL_ROLE = {"Roleplay": 11, "Historical": 12}
gm._has_vip_role = lambda member: False
gm._member_has_vip = lambda member: False
real_sleep = asyncio.sleep
gm.asyncio = types.SimpleNamespace(**{**vars(asyncio), "sleep": lambda _s: real_sleep(0)})


def start(winner="t1", name="Team Germany", decided_ago=200):
    db.bets, db.users, db.fail_users, db.slow_users, db.busy_users, db.commits = {}, {}, set(), set(), set(), 0
    db.round = {"slug": "gg2026", "guild_id": str(SERVER), "closes_at": 1, "winner_team": winner, "winner_name": name, "decided_by": "1200000000000000001",
                "decided_at": int(gm.time.time()) - decided_ago, "payout_at": None, "paid_at": None}
    members.clear()
    events.clear()
    host_log.clear()


def join(uid, team, kind, amount, roles=(), member=True, **have):
    db.users[uid] = person(**have)
    db.bets[uid] = {"slug": "gg2026", "user_id": uid, "user_name": f"P{uid}", "team_id": team, "team_name": {"t1": "Team Germany", "t2": "Team Italy"}[team],
                    "kind": kind, "amount": amount, "placed_at": int(uid), "status": "open", "change_points": None, "warned": 0, "settled_at": None, "told_at": None}
    if member:
        members[uid] = Member(uid, roles)


output = io.StringIO()


async def run(times=1):
    with gm.guild_scope(SERVER):
        await refresh()
    with contextlib.redirect_stdout(output):
        for _ in range(times):
            await gm.great_game_bets_loop.coro()


def cached(uid):
    with gm.guild_scope(SERVER):
        return gm._player_stats_cache[uid]


def fields(uid):
    return {field.name: field.value for field in members[uid].dms[-1].fields}


async def main():
    start()
    join("1", "t1", "rp", 3, [VERIFIED], rp=3)                      # wins, reaches 6: Trusted
    join("2", "t1", "merit", 5, [], merit=5)                       # wins 20 Merit back
    join("3", "t2", "rp", 2, [TRUSTED, VERIFIED], rp=6)              # Niko's example: loses Trusted
    join("4", "t2", "rp", 6, [], rp=8, rp_warns=1)                  # second warning
    join("5", "t2", "hist", 9, [HIST_TRUSTED, TRUSTED], hist=14, rp=9, hist_warns=2)  # no third warning, keeps Trusted at 5
    join("6", "t2", "merit", 6, [VALOR, TRUSTED], merit=27, valor_trusted="Roleplay")  # loses Hearts of Valor and its Trusted
    join("7", "t1", "rp", 1, [TRUSTED], rp=2)                       # wins, still under 5: a win never costs Trusted
    join("8", "t2", "rp", 4, member=False, rp=4)                   # left the server: still settled
    await run()
    users = db.users
    check("won commends: twice the bet back, and Trusted", users["1"]["commends"] == 6 and TRUSTED in members["1"].roles, users["1"])
    check("won Merit: four times the bet back", users["2"]["merit_points"] == 20, users["2"])
    check("lost 2 of 6: Trusted goes", users["3"]["commends"] == 4 and TRUSTED not in members["3"].roles, members["3"].roles)
    check("lost over 5: a warning", users["4"]["commends"] == 2 and users["4"]["warns"] == 2, users["4"])
    check("never a third warning, Trusted kept with 5 left", users["5"]["hist_commends"] == 5 and users["5"]["hist_warns"] == 2
          and members["5"].roles == [HIST_TRUSTED, TRUSTED] and users["5"]["commends"] == 9, users["5"])
    check("Merit under 25: Hearts of Valor and its Trusted go", users["6"]["merit_points"] == 21 and users["6"]["warns"] == 1 and members["6"].roles == [], members["6"].roles)
    check("winning never costs Trusted", users["7"]["commends"] == 3 and members["7"].roles == [TRUSTED], members["7"].roles)
    check("someone who left is settled too", users["8"]["commends"] == 0 and db.bets["8"]["told_at"])
    check("the bot's own copy matches the database", all(cached(uid)[key] == users[uid][key] for uid in users for key in ("commends", "hist_commends", "merit_points", "warns", "hist_warns")))
    check("nobody is banned by a bet", not any(user["banned"] or user["hist_banned"] for user in users.values()))
    check("one DM each", all(len(member.dms) == 1 for member in members.values()))
    check("the winner's DM", members["1"].dms[0].title.endswith("You won your Great Game bet!") and "**6 Roleplay commends** back" in members["1"].dms[0].description
          and fields("1")["Your Roleplay commends"] == "3 → **6**" and "Added the Roleplay Trusted role" in fields("1")["Status change"], (members["1"].dms[0].description, fields("1")))
    check("the loser's DM names the warning", "**2** Roleplay warning(s)" in fields("4")["1 warning"] and fields("4")["Your Roleplay commends"] == "8 → **2**", fields("4"))
    check("no warning, no warning line", "1 warning" not in fields("5") and "1 warning" not in fields("3"))
    check("the record", ("2", "merit", None, 15) in events and ("4", "commend_removed", "Roleplay", 6) in events and ("4", "warn", "Roleplay", 1) in events
          and ("6", "merit_removed", None, 6) in events and sum(event[1] == "warn" for event in events) == 2, events)
    summary = {field.name: field.value for field in host_log[-1].fields} if host_log else {}
    check("one summary for the hosts", len(host_log) == 1 and summary["Winner"] == "Team Germany" and summary["Won"].startswith("3 bets: ")
          and summary["Lost"].startswith("5 bets: ") and summary["Warnings given"] == "2" and "Called off" not in summary, summary)
    check("paid once: the loop finds nothing more", db.round["paid_at"] and gm._due_gg_bet_rounds_mysql() == [])
    before = json.dumps(users, sort_keys=True)
    db.round["paid_at"] = None  # even if it ran again
    await run(2)
    check("running again changes nothing", json.dumps(users, sort_keys=True) == before and all(len(member.dms) == 1 for member in members.values()))

    # Not yet: two minutes to take the winner back.
    start(decided_ago=60)
    join("1", "t1", "rp", 3, rp=3)
    await run()
    check("nothing within two minutes", db.users["1"]["commends"] == 3 and db.round["payout_at"] is None)

    # Taken back between the loop's look and the start.
    start()
    join("1", "t1", "rp", 3, rp=3)
    due = gm._due_gg_bet_rounds_mysql
    gm._due_gg_bet_rounds_mysql = lambda: [found for found in due() if not db.round.update(winner_team=None, winner_name=None, decided_at=None)]
    await run()
    gm._due_gg_bet_rounds_mysql = due
    check("a winner taken back at the last moment pays nobody", db.users["1"]["commends"] == 3 and db.bets["1"]["status"] == "open")

    # The database fails for one player: nothing half-done, and the next round of the loop finishes it.
    start()
    join("1", "t2", "rp", 6, rp=7)
    join("2", "t1", "rp", 2, rp=2)
    db.fail_users = {"1"}
    await run()
    check("a failed save changes nothing", db.users["1"]["commends"] == 7 and db.users["1"]["warns"] == 0 and db.bets["1"]["status"] == "open"
          and cached("1")["commends"] == 7 and cached("1")["warns"] == 0 and not members["1"].dms, db.users["1"])
    check("the others are paid meanwhile, and the round stays open", db.users["2"]["commends"] == 4 and db.round["paid_at"] is None and not host_log)
    db.fail_users = set()
    await run()
    check("then it is finished, once", db.users["1"]["commends"] == 1 and db.users["1"]["warns"] == 1 and db.users["2"]["commends"] == 4
          and len(members["2"].dms) == 1 and len(members["1"].dms) == 1 and db.round["paid_at"] and len(host_log) == 1)

    # The database is so slow that the bot stops waiting, but the save still goes through a moment later.
    start()
    join("1", "t1", "rp", 6, rp=8)
    join("2", "t2", "hist", 6, hist=6)
    db.slow_users = {"1", "2"}
    await run()
    check("a slow save isn't called done", db.round["paid_at"] is None and not members["1"].dms and cached("1")["commends"] == 8)
    db.slow_users = set()
    with gm.guild_scope(SERVER):
        for finish in late:
            finish()
    await run()
    check("and still ends with the right points, once", db.users["1"]["commends"] == 14 and db.users["2"]["hist_commends"] == 0 and db.users["2"]["hist_warns"] == 1
          and cached("1")["commends"] == 14 and fields("1")["Your Roleplay commends"] == "8 → **14**" and len(members["1"].dms) == 1 and db.round["paid_at"], db.users)

    # A host gives a commend in the same moment.
    start()
    join("1", "t1", "rp", 3, rp=3)
    db.busy_users = {"1"}
    await run()
    check("a commend given in that moment isn't lost", db.users["1"]["commends"] == 7 and cached("1")["commends"] == 7, db.users["1"])

    # A stand-in who had bet on another team: the website called the bet off.
    start()
    join("1", "t1", "merit", 9, merit=9)
    db.bets["1"].update(status="void", change_points=0, settled_at=5)
    await run()
    check("a stand-in's bet on another team: told, nothing changed", db.users["1"]["merit_points"] == 9 and "joined another team" in members["1"].dms[0].description)

    # A restart between the points and the DMs.
    start()
    join("1", "t2", "rp", 2, [TRUSTED], rp=6)
    db.users["1"]["commends"] = 4
    db.bets["1"].update(status="lost", change_points=-2, settled_at=5)
    db.round["payout_at"] = 5
    await run()
    check("after a restart: role and DM, points untouched", db.users["1"]["commends"] == 4 and members["1"].roles == [] and fields("1")["Your Roleplay commends"] == "6 → **4**")

    # No winner, and a player banned since.
    start(winner="none", name="No winner")
    join("1", "t1", "merit", 10, [VALOR], merit=26)
    await run()
    check("no winner: nothing changes", db.users["1"]["merit_points"] == 26 and members["1"].roles == [VALOR] and not events
          and "called off" in members["1"].dms[0].title and "ended without a winner" in members["1"].dms[0].description and not members["1"].dms[0].fields)
    check("the hosts' summary says called off", {field.name: field.value for field in host_log[-1].fields}["Called off"] == "1 bet")
    start()
    join("1", "t1", "hist", 6, hist=6, banned=True)
    await run()
    check("game-banned since: called off", db.users["1"]["hist_commends"] == 6 and "game-banned" in members["1"].dms[0].description)


asyncio.run(main())
check("only the planned failures were logged", output.getvalue().count("⚠️") == 3, output.getvalue())
print("\n".join(results))
failed = sum(line.startswith("FAIL") for line in results)
print(f"\n{len(results) - failed}/{len(results)} passed")
raise SystemExit(1 if failed else 0)
