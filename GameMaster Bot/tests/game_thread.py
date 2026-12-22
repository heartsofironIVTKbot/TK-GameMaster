"""Game Threads (2026-11-12): a thread on each game's announcement for talk
about the game. GameMaster pins an intro, posts unlocks / start / end, and
when the game ends the thread is locked, saved (database for the website +
an HTML file in the game's host chat-logs post) and deleted.

Run from the repo root with the bot's packages installed:
  python "GameMaster Bot/tests/game_thread.py"
"""
import asyncio
import datetime
import importlib.util
import os

BOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(BOT)
spec = importlib.util.spec_from_file_location("gm", os.path.join(BOT, "bot.py.py"))
gm = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gm)
discord = gm.discord

results = []


def check(name, ok, detail=""):
    results.append(f"{'PASS' if ok else 'FAIL'}  {name}{'  (' + str(detail) + ')' if detail and not ok else ''}")


class Avatar:
    def __init__(self, url):
        self.url = url


class Author:
    def __init__(self, uid, name, bot=False):
        self.id = uid
        self.display_name = name
        self.name = name
        self.bot = bot
        self.display_avatar = Avatar(f"https://cdn.discordapp.com/avatars/{uid}.png")


class Msg:
    def __init__(self, author, content, minute, kind=None):
        self.id = 1000 + minute
        self.author = author
        self.clean_content = content
        self.created_at = datetime.datetime(2026, 11, 14, 14, minute, tzinfo=datetime.timezone.utc)
        self.attachments = []
        self.embeds = []
        self.type = kind or discord.MessageType.default


class SentMessage:
    def __init__(self, n):
        self.id = 9000 + n
        self.pinned = False

    async def pin(self):
        self.pinned = True


class FakeThread(discord.Thread):
    def __init__(self, tid, name, messages):  # no super(): only these are read
        self.id = tid
        self.name = name
        self.archived = False
        self.locked = False
        self._messages = messages
        self.sent = []
        self.deleted = False
        self.edits = []

    async def history(self, limit=None, oldest_first=False):
        for message in self._messages:
            yield message

    async def send(self, content=None, **kwargs):
        self.sent.append(content if content is not None else kwargs.get("embed"))
        return SentMessage(len(self.sent))

    async def edit(self, **kwargs):
        self.edits.append(kwargs)
        for key, value in kwargs.items():
            setattr(self, key, value)

    async def delete(self):
        self.deleted = True


class FakeLogThread:
    def __init__(self):
        self.files = []

    async def send(self, content=None, file=None, **kwargs):
        self.files.append((content, file))


GAMEMASTER = Author(999, "GameMaster", bot=True)
OTTO = Author(111, "Otto")
SAVED = []
LOG = FakeLogThread()
THREADS = {}

gm.bot.get_channel = lambda cid: THREADS.get(cid)


async def _run_mysql_io(fn, *args, label=None):
    SAVED.append((fn.__name__, args))


async def _open_game_log_thread(key, game):
    return LOG


gm._run_mysql_io = _run_mysql_io
gm._open_game_log_thread = _open_game_log_thread

# --- The intro ---
embed, view = gm._game_thread_intro({"host_id": 555}, "1570407426308448318")
intro = " ".join([embed.title or "", embed.description or "", *[f"{f.name} {f.value}" for f in embed.fields], embed.footer.text or ""])
check("the intro is an embed titled Game Thread", embed.title == "💬 Game Thread", embed.title)
check("it tells players to ping the host", "<@555>" in intro and "Ping" in intro, intro)
check("it asks to keep it clean and on this game", "Keep it clean" in intro and "this game" in intro, intro)
check("in separate sections", [f.name for f in embed.fields] == ["📣 Need the host?", "🧹 Keep it clean", "🗺️ Reserving, rules and mods"], [f.name for f in embed.fields])
buttons = [item for item in view.children]
check("the map is a button, not a raw link",
      len(buttons) == 1 and buttons[0].label == "Open the map" and buttons[0].url.endswith("/map?game=1570407426308448318")
      and "http" not in intro, (buttons, intro))
check("it never says Reservation Thread", "Reservation" not in intro, intro)

# --- The HTML transcript ---
page = gm._game_thread_html("RP <Game>", [
    {"author": "Otto <b>", "avatar": None, "bot": False, "ts": 1794492000, "content": "<script>alert(1)</script>\nline 2",
     "attachments": [{"name": "save.zip", "url": "https://cdn.discordapp.com/a/save.zip"}], "embeds": ["Embed text"]},
])
check("names and text are escaped", "<script>" not in page and "&lt;script&gt;" in page and "Otto &lt;b&gt;" in page, page[:300])
check("line breaks are kept", "line 2" in page and "<br>" in page)
check("attachments are linked", 'href="https://cdn.discordapp.com/a/save.zip"' in page)
check("the title is escaped", "<title>RP &lt;Game&gt;</title>" in page)

# --- Posting, closing, archiving and deleting ---
thread = FakeThread(42, "Roleplay Game - Saturday - 14.11.2026", [
    Msg(GAMEMASTER, "Game Thread intro", 0),
    Msg(OTTO, "Which submod?", 5),
    Msg(OTTO, "pinned a message", 6, kind=discord.MessageType.pins_add),
])
THREADS[42] = thread
game = {"game_thread_id": 42, "guild_id": "341585283881631744", "lobby_thread_id": "42", "status": "ended"}

asyncio.run(gm._post_in_game_thread(game, "🔓 Majors unlocked"))
check("notices are posted in the thread", thread.sent == ["🔓 Majors unlocked"], thread.sent)
check("a game without a thread posts nothing", asyncio.run(gm._post_in_game_thread({}, "x")) is False)

asyncio.run(gm._close_game_thread(game, "## 🏁 Game Is Ending"))
check("ending posts the notice", thread.sent[-1] == "## 🏁 Game Is Ending", thread.sent)
check("and locks the thread", thread.locked is True, thread.edits)

ok = asyncio.run(gm._archive_and_delete_game_thread("42", game))
check("archiving succeeds", ok is True)
saved = [args for name, args in SAVED if name == "_save_game_thread_log_mysql"]
check("the thread is saved for the website under the game's id", saved and saved[0][0] == "42" and saved[0][1] == "341585283881631744", saved)
records = saved[0][3] if saved else []
check("only real messages are saved (not 'pinned a message')", [r["content"] for r in records] == ["Game Thread intro", "Which submod?"], records)
check("each saved message has author, time and bot flag",
      records and records[1]["author"] == "Otto" and records[1]["bot"] is False and records[0]["bot"] is True and records[1]["ts"] > 0, records)
check("an HTML file goes to the game's chat-logs post",
      LOG.files and LOG.files[0][1].filename.endswith(".html") and "2 message(s)" in LOG.files[0][0], LOG.files)
check("then the thread is deleted", thread.deleted is True)
check("and the game remembers it's done", bool(game.get("game_thread_archived_at")))

# Repeating the end (an interrupted end resumes) does nothing twice.
SAVED.clear()
LOG.files.clear()
check("a repeat is a no-op", asyncio.run(gm._archive_and_delete_game_thread("42", game)) is True and not SAVED and not LOG.files)

# A cancelled game: saved for the record, no HTML post.
SAVED.clear()
LOG.files.clear()
thread2 = FakeThread(43, "Cancelled game", [Msg(OTTO, "hi", 1)])
THREADS[43] = thread2
cancelled = {"game_thread_id": 43, "guild_id": "1", "lobby_thread_id": "43"}
asyncio.run(gm._archive_and_delete_game_thread("43", cancelled, post_html=False))
check("a cancelled game's thread is saved without an HTML post", len(SAVED) == 1 and not LOG.files and thread2.deleted, (SAVED, LOG.files))

# The database save failing keeps the thread (nothing is lost).
async def _failing(fn, *args, label=None):
    raise RuntimeError("database down")
gm._run_mysql_io = _failing
thread3 = FakeThread(44, "Kept", [Msg(OTTO, "hi", 1)])
THREADS[44] = thread3
kept = {"game_thread_id": 44, "lobby_thread_id": "44"}
check("a failed save keeps the thread", asyncio.run(gm._archive_and_delete_game_thread("44", kept)) is False and not thread3.deleted)
check("and it can be tried again later", not kept.get("game_thread_archived_at"))

# --- Catch-up: a game announced while GameMaster couldn't open threads gets one later ---
class FakeAnnouncement:
    def __init__(self, mid, allowed):
        self.id = mid
        self.thread = None
        self.allowed = allowed
        self.calls = 0

    async def create_thread(self, name, auto_archive_duration=None):
        self.calls += 1
        if not self.allowed["value"]:
            raise discord.Forbidden(type("R", (), {"status": 403, "reason": "Forbidden"})(), "Missing Permissions")
        new = FakeThread(self.id, name, [])
        THREADS[self.id] = new
        return new


class FakeChannel:
    def __init__(self, message):
        self.message = message

    async def fetch_message(self, mid):
        return self.message


allowed = {"value": False}
announcement = FakeAnnouncement(500, allowed)
THREADS[77] = FakeChannel(announcement)
GID = str(gm.cur_gid())
STORE = {"500": {"no_thread": True, "guild_id": GID, "status": None, "announcement_channel_id": 77,
                 "announcement_message_id": 500, "thread_name": "Roleplay Game - Saturday - 14.11.2026", "host_id": 555}}
SAVES = []


async def _games():
    import copy
    return copy.deepcopy(STORE)


async def _save(key, game, rewrite_reservations=False):
    STORE[key] = game
    SAVES.append(key)


gm._load_games_resilient = _games
gm.save_single_game = _save
gm._run_mysql_io = _run_mysql_io

asyncio.run(gm._open_missing_game_threads_for_guild())
check("without the permission nothing is saved", "game_thread_id" not in STORE["500"] and not SAVES, STORE["500"])
asyncio.run(gm._open_missing_game_threads_for_guild())
check("and it waits before trying again (no spam)", announcement.calls == 1, announcement.calls)

allowed["value"] = True
gm._game_thread_retry_at.clear()  # ten minutes later
asyncio.run(gm._open_missing_game_threads_for_guild())
check("once allowed, the thread is opened", STORE["500"].get("game_thread_id") == 500 and SAVES == ["500"], STORE["500"])
first = THREADS[500].sent[0] if THREADS[500].sent else None
check("with the pinned intro", getattr(first, "title", "") == "💬 Game Thread" and STORE["500"].get("game_thread_intro_id") is not None
      and STORE["500"].get("game_thread_intro_version") == gm.GAME_THREAD_INTRO_VERSION, THREADS[500].sent)
check("named after the game", THREADS[500].name == "Roleplay Game - Saturday - 14.11.2026", THREADS[500].name)

STORE["600"] = {"no_thread": True, "guild_id": GID, "status": "ended", "announcement_channel_id": 77, "announcement_message_id": 500}
calls = announcement.calls
asyncio.run(gm._open_missing_game_threads_for_guild())
check("ended games get no thread", announcement.calls == calls and "game_thread_id" not in STORE["600"])

# --- Old-style intros are swapped for the embed, and the pin notice goes ---
class OldIntro:
    def __init__(self):
        self.edited = None

    async def edit(self, **kwargs):
        self.edited = kwargs


class PinNotice:
    def __init__(self):
        self.type = discord.MessageType.pins_add
        self.author = type("A", (), {"id": gm.bot.user.id if gm.bot.user else 0})()
        self.deleted = False

    async def delete(self):
        self.deleted = True


old_intro = OldIntro()
notice = PinNotice()
old_thread = FakeThread(700, "Roleplay Game - Saturday", [notice])
old_thread.fetch_message = lambda mid: _resolve(old_intro)


async def _resolve(value):
    return value


THREADS[700] = old_thread
STORE.clear()
SAVES.clear()
STORE["700"] = {"no_thread": True, "guild_id": GID, "status": None, "game_thread_id": 700, "game_thread_intro_id": 701, "host_id": 555}
if gm.bot.user is None:
    gm.bot._connection.user = type("U", (), {"id": 999})()  # the bot's own id for the pin-notice check
    notice.author.id = 999
asyncio.run(gm._refresh_game_thread_intros_for_guild())
check("an old intro is edited into the embed with the map button",
      old_intro.edited and old_intro.edited.get("content") is None and old_intro.edited["embed"].title == "💬 Game Thread"
      and old_intro.edited["view"].children[0].label == "Open the map", old_intro.edited)
check("its 'pinned a message' notice is removed", notice.deleted is True)
check("and it's marked done (no edit every minute)", STORE["700"].get("game_thread_intro_version") == gm.GAME_THREAD_INTRO_VERSION, STORE["700"])

# --- A new host on an announced game: the pinned intro says who to ping (2026-12-23) ---
host_intro = OldIntro()
host_thread = FakeThread(800, "Roleplay Game - Friday", [])
host_thread.archived = True  # Discord refuses edits in an archived thread
host_thread.fetch_message = lambda mid: _resolve(host_intro)
THREADS[800] = host_thread
moved = {"game_thread_id": 800, "game_thread_intro_id": 801, "host_id": 777}
asyncio.run(gm._refresh_game_thread_intro(moved, "1570407426308448318"))
pings = " ".join(f.value for f in host_intro.edited["embed"].fields) if host_intro.edited else ""
check("the intro now pings the new host", "<@777>" in pings and "<@555>" not in pings, pings)
check("the archived thread was reopened first", host_thread.archived is False and {"archived": False} in host_thread.edits, host_thread.edits)
check("no one is pinged by the edit", host_intro.edited and host_intro.edited["allowed_mentions"].users is False, host_intro.edited)
host_intro.edited = None
asyncio.run(gm._refresh_game_thread_intro({"game_thread_id": 800, "host_id": 777}, "1"))
check("a game without an intro is left alone", host_intro.edited is None)

for line in results:
    print(line)
passed = sum(line.startswith("PASS") for line in results)
print(f"{passed}/{len(results)} passed")
raise SystemExit(0 if passed == len(results) else 1)
