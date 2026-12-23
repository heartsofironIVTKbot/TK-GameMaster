"""The daily Steam check of the mod library (2026-12-23).

Each update is announced once, only to the custom maps trial server, and a
message that could not be sent is tried again. Discord, Steam and the
database are faked.

Run from the repo root with the bot's packages installed:
  python "GameMaster Bot/tests/mod_updates.py"
"""
import asyncio
import contextlib
import importlib.util
import os

BOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(BOT)
spec = importlib.util.spec_from_file_location("gm", os.path.join(BOT, "bot.py.py"))
gm = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gm)

results = []


def check(name, ok, detail=""):
    results.append(f"{'PASS' if ok else 'FAIL'}  {name}{'  (' + repr(detail) + ')' if detail and not ok else ''}")


DAY = 86_400_000
library = [("820260968", "The Road to 56", 10 * DAY), ("2777392649", "Millennium Dawn", 20 * DAY), ("1111111", "Hidden mod", DAY)]
steam = {"820260968": 12 * DAY, "2777392649": 20 * DAY}
told, sent, scopes, asked = {}, [], [], []


class Channel:
    fail = False

    async def send(self, **message):
        if self.fail:
            raise RuntimeError("Discord is down")
        sent.append(message)


channel = Channel()


async def run_mysql(func, *args, label=""):
    if func is gm._read_mod_library_mysql:
        return list(library), dict(told)
    assert func is gm._save_mod_notices_mysql
    told.update({wid: date for wid, _name, _have, date in args[0]})


async def dates(ids):
    asked.append(ids)
    return dict(steam)


@contextlib.contextmanager
def scope(gid):
    scopes.append(gid)
    yield


real_dates = gm._steam_mod_dates
gm._run_mysql_io, gm._steam_mod_dates, gm.guild_scope = run_mysql, dates, scope
gm._guild_active = lambda gid=None: True
gm._staff_notice_channel = lambda: channel
run = lambda: asyncio.run(gm._check_mod_updates())  # noqa: E731

channel.fail = True
try:
    run()
    check("a failed message is an error", False)
except RuntimeError:
    check("a failed message is not marked as sent", told == {})
channel.fail = False
check("one mod is behind Steam", run() == 1)
text = sent[0]["embed"].description
check("the message names it with both dates", "The Road to 56" in text and f"<t:{12 * 86400}:D>" in text and f"<t:{10 * 86400}:D>" in text, text)
check("up to date and hidden mods are not in it", "Millennium" not in text and "Hidden" not in text, text)
check("it links to the page", sent[0]["view"].children[0].url.endswith("/custom-maps"))
check("only the trial server is told", set(scopes) == {1434977277115891725}, scopes)
check("the same update is not announced twice", run() == 0 and len(sent) == 1)
steam["820260968"] = 13 * DAY
check("the next update is", run() == 1 and len(sent) == 2)
library[0] = ("820260968", "The Road to 56", 14 * DAY)
steam["820260968"] = 13 * DAY + 5
check("a fresh copy ends it", run() == 0)

gm._guild_active = lambda gid=None: False
steam["2777392649"] = 30 * DAY
check("nothing where GameMaster is not set up", run() == 0 and len(sent) == 2 and "2777392649" not in told)
gm._guild_active = lambda gid=None: True
gm._staff_notice_channel = lambda: None
check("nothing without a staff channel, and not marked", run() == 0 and "2777392649" not in told)
library.clear()
asked.clear()
check("an empty library asks Steam nothing", run() == 0 and asked == [])
many = gm._mod_updates_embed([(str(i), f"Mod {i} *x*", DAY, 2 * DAY) for i in range(40)])
check("a long list is cut", "and 25 more" in many.description and len(many.description) < 4096)
check("the daily loop is there", gm.mod_library_update_loop.hours == 24)

if os.environ.get("ASK_STEAM"):
    real = asyncio.run(real_dates(["820260968", "2777392649", "3342783457", "999999999999"]))
    check("Steam itself answers", real.get("820260968", 0) > 1_700_000_000_000 and "999999999999" not in real, real)

print("\n".join(results))
raise SystemExit(any(line.startswith("FAIL") for line in results))
