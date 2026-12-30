"""Scheduled announcements (2026-12-23, 2026-12-30): a game whose announcement
goes wrong is tried again the next minute instead of being lost, never pings
twice (a post that is up is finished, not sent again), and never stops the other
games of that minute.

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
from types import SimpleNamespace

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
        self.db, self.saved_slots, self.saves = {}, None, []  # what the database holds

    def trip(self, what):
        if self.fail.get(what):
            raise self.fail[what].pop(0)


W = World()


class Message:
    author = SimpleNamespace(id=1)

    def __init__(self, channel_id, content=""):
        W.next_id += 1
        self.id, self.channel_id, self.content = W.next_id, channel_id, content

    async def fetch(self):
        if self.id not in W.up:
            raise http(discord.NotFound, 404)
        return W.up[self.id]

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

    async def history(self, limit=None, after=None, oldest_first=None):
        W.trip("history")
        for message in sorted(W.up.values(), key=lambda m: -m.id):
            if message.channel_id == self.id:
                yield message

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
    W.saved_slots = copy.deepcopy(rows)


def save_game(tid, game, rewrite_reservations=False):
    W.trip("save game")
    W.saves.append(tid)
    W.db[tid] = copy.deepcopy(game)
    W.trip("save game, late")  # it worked, but took longer than the bot waited


def game_in_db(tid):
    W.trip("check game")
    return copy.deepcopy(W.db.get(tid))


def delete_game(tid):
    W.trip("delete game")
    W.db.pop(tid, None)


async def run_mysql(func, *args, label=""):
    return func(*args)


gm.cur_gid = lambda: GID
gm.bot.wait_until_ready = nothing
gm.bot._connection.user = Message.author
gm.bot.get_guild = lambda gid: Guild()
gm._save_all_schedule_mysql, gm._upsert_single_game_mysql, gm._run_mysql_io = save_schedule, save_game, run_mysql
gm._fetch_one_game_mysql, gm._delete_game_mysql = game_in_db, delete_game
gm._fetch_all_locked_days_mysql = lambda: []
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
    forget()


def forget():
    for state in (gm._announce_tries, gm._announce_unfinished, gm._announce_taken_down, gm._announce_recovered, gm._calendar_unsaved):
        state.clear()


def restart():
    """The bot starts again: it knows only what the database holds."""
    forget()
    gm._set_schedule_cache(copy.deepcopy(W.saved_slots or []))
    gm._set_games_cache({"1": {"guild_id": "1", "mode": "Roleplay", "status": "ended"}, **copy.deepcopy(W.db)})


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
            and set(W.db) == set(games()) and W.db[str(up[0].id)]["announcement_message_id"] == up[0].id
            and W.threads == {up[0].id} and rows()[sid]["announced"] is True and rows()[sid]["thread_id"] == up[0].id
            and len([m for m in W.up.values() if m.channel_id == MODS]) <= 1)


# --- Nothing goes wrong ---
fresh(slot("a"))
minute(3)
check("a game is announced once", one_game() and len(pings()) == 1, (len(pings()), games()))
check("... and only that game is saved, once", W.saves == [str(pings()[0].id)], W.saves)
restart()
minute(3)
check("... and not again after a restart", one_game() and len(pings()) == 1)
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
fresh(slot("a"), fail={"save game": [TimeoutError("timed out")]})
first = minute()
check("the game isn't saved: its post stays, without a link yet", len(pings()) == 1 and pings()[0].id in W.up and "creating link" in pings()[0].content
      and not games() and rows()["a"]["announced"] is True and "try 1/5" in first, (first, games()))
minute()
check("... and it is finished a minute later, without a second ping", one_game() and len(pings()) == 1 and not W.dms)
fresh(slot("a"), fail={"save game, late": [TimeoutError("timed out")]})
minute()
W.db[str(pings()[0].id)]["reservations"] = {"Germany": 5}
minute(2)
check("a save that was only slow: one ping, one save, the players in it stay", one_game() and len(pings()) == 1 and len(W.saves) == 1
      and list(games().values())[0]["reservations"] == {"Germany": 5}, (W.saves, games()))
fresh(slot("a"), fail={"save game": [TimeoutError("timed out")]})
minute()
restart()
minute(3)
check("a restart in the middle: the post is found and finished, no second ping", one_game() and len(pings()) == 1 and not W.dms, (W.dms, games()))
fresh(slot("a"), fail={"save game, late": [TimeoutError("timed out")]})
minute()
W.db[str(pings()[0].id)]["reservations"] = {"Germany": 5}
restart()
minute(3)
check("... also when the game was saved after all: its players stay", one_game() and len(pings()) == 1 and len(W.saves) == 1
      and list(games().values())[0]["reservations"] == {"Germany": 5}, W.saves)
fresh(slot("a"), fail={"save game": [TimeoutError("timed out")]})
minute()
restart()
W.fail = {"history": [http(discord.DiscordServerError, 503)], "save game": [TimeoutError("timed out")]}
minute(3)
check("... and when Discord or the database still struggles then", one_game() and len(pings()) == 1 and not W.dms, (W.dms, games()))
fresh(slot("a"), fail={"save game": [TimeoutError("timed out")]})
minute()
W.up.clear()
restart()
minute(3)
restart()
minute(3)
check("... and with its post gone: nothing is sent, the host is told once", len(pings()) == 1 and W.dms == ["❌ Your game wasn't announced"], W.dms)
fresh(slot("a", hour=3), slot("b", announced=True, announce_timestamp=now - 8 * 3600), slot("c", announced=True, status="cancelled"),
      slot("d", announced=True, thread_id=77), slot("e", announced=True, hour=-1), slot("f", announced=True, announce_timestamp=None))
minute(2)
check("old, cancelled, played and finished ones are left alone after a start", len(pings()) == 1 and not W.dms, W.dms)
fresh(slot("a"), fail={"save game, late": [TimeoutError("timed out")]})
minute()
post = pings()[0]
post.content = post.content.replace(f"<t:{now + 3600}:", f"<t:{now + 7200}:")  # its host moved it meanwhile
minute()
check("the late link doesn't undo what the host changed meanwhile", f"<t:{now + 7200}:F>" in post.content and one_game(), post.content)
fresh(slot("a"), slot("b", "Kaiserreich (FFA)", hour=2), fail={"save game": [TimeoutError("timed out")] * 9})
gm._announce_tries["a"] = 4  # tries from before the ping don't count after it
minute(4)
check("the database stays away: four minutes of one ping per game", len(pings()) == 2 and len(gm._announce_unfinished) == 2 and not W.dms, len(pings()))
W.fail = {"save game": [TimeoutError("timed out")]}
minute()
check("... then the post goes and its host is told, the other game is finished", len(pings()) == 2 and W.dms == ["❌ Your game wasn't announced"]
      and len(games()) == 1 and len([m for m in W.up.values() if m.channel_id == ANNOUNCE]) == 1 and not gm._announce_unfinished, (W.dms, games()))
minute(3)
check("... and that's the end of it", len(pings()) == 2 and len(W.dms) == 1)
fresh(slot("a"), fail={"save game, late": [TimeoutError("timed out")], "check game": [TimeoutError("timed out")] * 9})
minute(5)
check("a game nobody could check on is taken out of the database again", not W.db and not games() and not W.threads and len(W.dms) == 1, W.db)
fresh(slot("a"), fail={"save game": [TimeoutError("timed out")] * 5, "delete game": [TimeoutError("timed out")]})
minute(5)
late = str(pings()[0].id)
W.db[late] = {"mode": "Roleplay"}  # the last save got through after the bot gave up
minute()
check("... also when it gets there after the bot gave up", not W.db and late in gm._announce_taken_down, W.db)
gm._announce_taken_down[late] = now - 1
minute()
check("... and that ends after a while", not gm._announce_taken_down)
# The first save marks it announced, the second one points the slot to its game.
fresh(slot("a"))
real_save, count = gm._save_all_schedule_mysql, []


def second_fails(saved):
    count.append(1)
    if len(count) == 2:
        raise TimeoutError("timed out")
    real_save(saved)


gm._save_all_schedule_mysql = second_fails
minute()
early = "Reserve Here](<" in pings()[0].content
minute()
gm._save_all_schedule_mysql = real_save
check("the calendar isn't saved: the link is there, the slot follows a minute later", early and one_game() and len(pings()) == 1 and len(W.saves) == 1)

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
check("the link can't be added: it is a minute later, on the same post", one_game() and len(pings()) == 1 and len(W.saves) == 1)
fresh(slot("a"), fail={"edit": [http(discord.Forbidden, 403)] * 9})
minute(7)
check("never a link: the game stays and its host gets it, once", len(pings()) == 1 and len(games()) == 1 and rows()["a"].get("thread_id")
      and W.dms == ["⚠️ Your announcement has no link"], W.dms)
fresh(slot("a"), fail={"edit": [http(discord.NotFound, 404)]})
minute(3)
check("somebody deleted the post: the game stays, nothing is sent again", len(pings()) == 1 and len(games()) == 1 and not W.dms)
fresh(slot("a"), fail={"save game": [TimeoutError("timed out")] * 9, "delete": [http(discord.Forbidden, 403)] * 9})
minute(8)
check("a post that can't be taken down isn't followed by another", len(pings()) == 1 and len(W.dms) == 1)


async def no_thread(*args):
    raise OSError("connection reset")


gm._create_game_thread = no_thread
fresh(slot("a"))
minute(2)
check("no thread: the game is announced all the same", len(pings()) == 1 and len(games()) == 1 and "Reserve Here](<" in pings()[0].content)
gm._create_game_thread = thread_for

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
