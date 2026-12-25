"""The Historical (Vanilla) mode needs no mod (Niko, 2026-12-25).

Its "Vanilla Mod" link led to Novum Vexillum. The standard list is empty now,
a startup step takes the entry out of every server's saved lists, and Novum
Vexillum's own mode keeps its link.

Loads bot.py.py without starting the bot or touching any database.
Run from the repo root with the bot's packages installed:
  python "GameMaster Bot/tests/vanilla_mod_link.py"
"""
import asyncio
import copy
import importlib.util
import os

BOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(BOT)
spec = importlib.util.spec_from_file_location("gm", os.path.join(BOT, "bot.py.py"))
gm = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gm)

results = []


def check(name, ok, detail=""):
    results.append(f"{'PASS' if ok else 'FAIL'}  {name}{'  (' + str(detail) + ')' if detail and not ok else ''}")


PAGE = "https://steamcommunity.com/sharedfiles/filedetails/?id="
WRONG = {"name": "Vanilla Mod", "link": PAGE + "1827273767"}
NOVUM = {"name": "Novum Vexillum", "link": PAGE + "1827273767"}
OTHER = {"name": "Own mod", "link": PAGE + "1"}
VANILLA, NV = "Historical (Vanilla)", "Roleplay (Novum Vexillum)"

check("the bot's own list is empty", gm._HOME_MODE_SEED[VANILLA]["mod_links"] == [], gm._HOME_MODE_SEED[VANILLA])
check("so is a new server's", gm._default_guild_settings("X")["modes"][VANILLA]["mod_links"] == [])
check("Novum Vexillum's mode keeps its link", gm._HOME_MODE_SEED[NV]["mod_links"] == [NOVUM], gm._HOME_MODE_SEED[NV])
check("only that entry is meant", gm._is_vanilla_mod(WRONG) and not any(map(gm._is_vanilla_mod, [NOVUM, OTHER, {}, None])))

saved = gm._default_guild_settings("X")
saved["modes"][VANILLA]["mod_links"] = [WRONG, OTHER]
clean = gm._default_guild_settings("Y")
GID, CLEAN = 900000000000000777, 900000000000000776
gm._rt(GID).settings, gm._rt(CLEAN).settings = copy.deepcopy(saved), copy.deepcopy(clean)
saves, save_ok = [], False


async def save_bot_settings(gid, new, *, summary, status=None):
    saves.append((gid, copy.deepcopy(new)))
    return save_ok


gm._save_bot_settings = save_bot_settings
gm._apply_settings = lambda rt, s: None
asyncio.run(gm._drop_vanilla_mod())
check("a failed save leaves the settings as they were", gm._rt(GID).settings == saved)
saves.clear()
save_ok = True
asyncio.run(gm._drop_vanilla_mod())
want = copy.deepcopy(saved)
want["modes"][VANILLA]["mod_links"] = [OTHER]
check("the entry goes, everything else stays", gm._rt(GID).settings == want)
check("only the server that had it is saved", [gid for gid, _ in saves] == [GID], saves and [gid for gid, _ in saves])
saves.clear()
asyncio.run(gm._drop_vanilla_mod())
check("a second start does nothing", saves == [])

slot = {"mode": VANILLA, "mods": [WRONG, OTHER]}
check("a scheduled game's own list is posted without it", gm._slot_resource_entries(slot, VANILLA, "mods") == [OTHER])
check("a game on the standard list has no mods", gm._slot_resource_entries({"mode": VANILLA}, VANILLA, "mods") == [])

print("\n".join(results))
raise SystemExit(any(line.startswith("FAIL") for line in results))
