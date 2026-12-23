"""Scheduled announcements (2026-12-23): a game whose announcement goes wrong is
tried again the next minute instead of being lost, never pings twice, and never
stops the other games of that minute.

Run from the repo root with the bot's packages installed:
  python "GameMaster Bot/tests/scheduled_announcements.py"
"""
import asyncio
import contextlib
import copy
import importlib.util
import io
import os
import time

import discord

BOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(BOT)
spec = importlib.util.spec_from_file_location("gm", os.path.join(BOT, "bot.py.py"))
gm = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gm)

results = []


def check(name, ok, detail=""):
    results.append(f"{'PASS' if ok else 'FAIL'}  {name}{'  (' + repr(detail) + ')' if detail != '' and not ok else ''}")


GID, HOST, ANNOUNCE, MODS, RULES = 1434977277115891725, 111, 10, 20, 30
now = int(time.time())


class Response:
    reason, headers = "fake", {}

    def __init__(self, status):
        self.status = status


def http(cls, status):
    return cls(Response(status), {"message": "fake", "code": 0})


class World:
    """One server: its channels' posts, its members, and what goes wrong next."""

    def __init__(self):
        self.up, self.ever, self.dms, self.next_id = {}, [], [], 9000
        self.fail = {}  # what -> list of errors, used one by one
        self.cached, self.exists = True, True
        self.threads = set()

    def trip(self, what):
        if self.fail.get(what):
            raise self.fail[what].pop(0)


W = World()


class Message:
    def __init__(self, channel_id, content=""):
        W.next_id += 1
        self.id, self.channel_id, self.content = W.next_id, channel_id, content

    async def edit(self, **kwargs):
        W.trip("edit")
        self.content = kwargs.get("content", self.content)

    async def delete(self):
        W.trip("delete")
        if self.id not in W.up:
            raise http(discord.NotFound, 404)
        del W.up[self.id]


class Channel:
    def __init__(self, cid):
        self.id = cid

    async def send(self, content=None, embed=None, **kwargs):
        W.trip(f"send {self.id}")
        message = Message(self.id, content)
        W.up[message.id] = message
        W.ever.append(message)
        return message

    def get_partial_message(self, mid):
        return W.up.get(mid) or Message(self.id)


class Thread:
    def __init__(self, mid):
        self.id = mid
        W.threads.add(mid)

    async def delete(self):
        W.threads.discard(self.id)


class Member:
    id, display_name, mention = HOST, "Anna", f"<@{HOST}>"


class Guild:
    id, name = GID, "Test server"

    def get_member(self, uid):
        return Member() if W.cached and W.exists and uid == HOST else None

    async def fetch_member(self, uid):
        W.trip("member")
        if not W.exists:
            raise http(discord.NotFound, 404)
        return Member()

    def get_channel(self, cid):
        return Channel(cid) if cid in (ANNOUNCE, MODS, RULES) else None


async def nothing(*args, **kwargs):
    return None


async def bell(channel):
    return "🔔"


async def thread_for(message, seed, key, name):
    return Thread(message.id)


async def dm(user, **kwargs):
    W.dms.append(kwargs.get("embed").title)
    return True


def save_schedule(rows):
    W.trip("save schedule")


def save_games(games):
    W.trip("save games")


async def run_mysql(func, *args, label=""):
    return func(*args)


gm.cur_gid = lambda: GID
gm.bot.wait_until_ready = nothing
gm.bot.get_guild = lambda gid: Guild()
gm._save_all_schedule_mysql, gm._save_all_games_mysql, gm._run_mysql_io = save_schedule, save_games, run_mysql
gm._send_valor_early_notices = nothing
gm._announce_bell, gm._create_game_thread, gm._dm_user_safe = bell, thread_for, dm
gm._audit_log = lambda *a, **k: None
for mode in ("Roleplay", "Kaiserreich (FFA)"):
    gm.MODE_CONFIG[mode].update(announcement_channel_id=ANNOUNCE, mods_channel_id=MODS, rules_channel_id=RULES)
MODE_CONFIG = copy.deepcopy({mode: dict(gm.MODE_CONFIG[mode]) for mode in ("Roleplay", "Kaiserreich (FFA)")})


def slot(sid, mode="Roleplay", hour=1, **extra):
    return {"slot_id": sid, "guild_id": str(GID), "host_id": HOST, "mode": mode, "day": "Wednesday", "week": "2026-12-21",
            "game_timestamp": now + hour * 3600, "announce_timestamp": now - 5, **extra}


def fresh(*slots, **world):
    global W
    W = World()
    for key, value in world.items():
        setattr(W, key, value)
    gm._set_schedule_cache(list(slots))
    gm._set_locked_days_cache([])
    gm._set_games_cache({"1": {"guild_id": "1", "mode": "Roleplay", "status": "ended"}})
    gm._announce_tries.clear()


def minute(times=1):
    out = io.StringIO()
    with contextlib.redirect_stdout(out):
        for _ in range(times):
            asyncio.run(gm._check_scheduled_announcements_for_guild())
    return out.getvalue()


def rows():
    return {s["slot_id"]: s for s in gm._schedule_cache}


def games():
    return {k: g for k, g in gm._all_games().items() if k != "1"}


def pings():
    return [m for m in W.ever if m.channel_id == ANNOUNCE]


def one_game(sid="a"):
    """Announced once: one post up with its link, one game, one thread, the slot points to it."""
    up = [m for m in W.up.values() if m.channel_id == ANNOUNCE]
    return (len(up) == 1 and len(games()) == 1 and str(up[0].id) in games() and "Reserve Here](<" in up[0].content
            and W.threads == {up[0].id} and rows()[sid]["announced"] is True and rows()[sid]["thread_id"] == up[0].id
            and len([m for m in W.up.values() if m.channel_id == MODS]) <= 1)


# --- Nothing goes wrong ---
fresh(slot("a"))
minute(3)
check("a game is announced once", one_game() and len(pings()) == 1, (len(pings()), games()))
fresh(slot("a", announce_timestamp=now + 600), slot("b", announce_timestamp=None), slot("c", announced=True))
minute()
check("not before its time, never without one, never twice", not W.ever and not games())

# --- Right after a restart ---
fresh(slot("a"), cached=False)
minute()
check("a host the bot doesn't know yet is looked up", one_game())
fresh(slot("a"), cached=False, fail={"member": [http(discord.DiscordServerError, 503)]})
first = minute()
check("Discord can't answer: nothing is posted, the game waits", not W.ever and rows()["a"]["announced"] is False and "try 1/5" in first, first)
minute()
check("... and is announced a minute later", one_game() and len(pings()) == 1)
fresh(slot("a"), exists=False, cached=False)
minute(2)
check("a host who left: no announcement, no retries", not W.ever and rows()["a"]["announced"] is True and not W.dms)

# --- The database hiccups ---
fresh(slot("a"), fail={"save schedule": [TimeoutError("timed out")]})
minute()
check("marking it isn't saved: nothing is posted yet", not W.ever and rows()["a"]["announced"] is False)
minute()
check("... and is announced a minute later (2)", one_game() and len(pings()) == 1)
fresh(slot("a"), fail={"save games": [TimeoutError("timed out")]})
minute()
check("the game isn't saved: its posts and thread are taken down", not W.up and not W.threads and not games() and rows()["a"]["announced"] is False, (W.up, games()))
minute()
check("... and it goes up whole a minute later", one_game() and len(W.up) == len({m.channel_id for m in W.up.values()}))

# --- Discord hiccups ---
fresh(slot("a"), fail={f"send {ANNOUNCE}": [http(discord.Forbidden, 403)]})
minute()
check("the post is refused: the mods and rules posts go too", not W.up and rows()["a"]["announced"] is False)
minute()
check("... and all is posted a minute later", one_game() and len(pings()) == 1)
fresh(slot("a"), fail={f"send {ANNOUNCE}": [http(discord.DiscordServerError, 500)]})
minute(3)
check("no answer on the post: no second ping, the host is told", not pings() and W.dms == ["❌ Your game wasn't announced"] and rows()["a"]["announced"] is True, W.dms)
fresh(slot("a"), fail={"edit": [http(discord.Forbidden, 403)]})
minute(2)
check("the link can't be added: that post goes, a whole one comes", one_game() and len(pings()) == 2)
fresh(slot("a"), fail={"edit": [http(discord.Forbidden, 403)], "delete": [http(discord.Forbidden, 403)] * 9})
minute(3)
check("a post that can't be taken down isn't followed by another", len(pings()) == 1 and len(W.dms) == 1)

# --- Giving up, and the other games ---
gm.MODE_CONFIG["Roleplay"]["announcement_channel_id"] = 99
fresh(slot("a"), slot("b", "Kaiserreich (FFA)", hour=2))
out = minute()
check("one game's trouble doesn't stop the next", len(games()) == 1 and rows()["b"].get("thread_id") and rows()["a"]["announced"] is False, out)
minute(3)
check("four tries: still trying, quietly", rows()["a"]["announced"] is False and not W.dms)
minute(4)
check("the fifth is the last, and the host hears of it once", rows()["a"]["announced"] is True and W.dms == ["❌ Your game wasn't announced"], W.dms)
check("the other game was announced once", len(pings()) == 1)
gm.MODE_CONFIG["Roleplay"]["announcement_channel_id"] = ANNOUNCE


# --- A game scheduled while the early notices go out ---
async def slow_notices(*args):
    if len(gm._schedule_cache) == 1:
        gm._merge_list_view(gm._schedule_cache, [*gm._list_view(gm._schedule_cache), slot("late", hour=5, announce_timestamp=now + 900)])


gm._send_valor_early_notices = slow_notices
fresh(slot("a"))
minute()
check("a game scheduled in the same moment isn't dropped", set(rows()) == {"a", "late"} and one_game(), set(rows()))

assert MODE_CONFIG["Roleplay"]["announcement_channel_id"] == gm.MODE_CONFIG["Roleplay"]["announcement_channel_id"]
print("\n".join(results))
failed = sum(1 for line in results if line.startswith("FAIL"))
print(f"\n{len(results) - failed}/{len(results)} passed")
raise SystemExit(1 if failed else 0)
