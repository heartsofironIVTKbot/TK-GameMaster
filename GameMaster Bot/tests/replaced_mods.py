"""Road to 56's mods on TommyKay's server (Niko).

2026-12-01 "New TK RT56 RP Submod" replaced TommyKay's submod; 2026-12-13
Road to 56 is back to its two original submods.

1. The bot's Roleplay list is Road to 56 + RT56 RP Sub-mod + RT56 TK
   Sub-mod; other servers' defaults are only Road to 56 (the id decides).
2. A startup step swaps New TK RT56 RP Submod for the two sub-mods in the
   home server's saved lists only, in place, and a second start does nothing.

Loads bot.py.py without starting the bot or touching any database.
Run from the repo root with the bot's packages installed:
  python "GameMaster Bot/tests/replaced_mods.py"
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
OLD = {"name": "New TK RT56 RP Submod", "link": PAGE + "3846729201"}
RP = {"name": "RT56 RP Sub-mod", "link": PAGE + "2790635823"}
TKM = {"name": "RT56 TK Sub-mod", "link": PAGE + "3342783457"}
R56 = {"name": "Road to 56 Mod", "link": PAGE + "820260968"}
OTHER = {"name": "Own mod", "link": PAGE + "1"}

# --- 1. The bot's own lists ---------------------------------------------------
check("the home list is Road to 56 + the two sub-mods", gm._HOME_MODE_SEED["Roleplay"]["mod_links"] == [R56, RP, TKM],
      gm._HOME_MODE_SEED["Roleplay"]["mod_links"])
new_server = gm._default_guild_settings("X")["modes"]["Roleplay"]["mod_links"]
check("a new server's list is only Road to 56", new_server == [R56], new_server)
runtime = gm._new_runtime(900000000000000778).dicts["MODE_CONFIG"]["Roleplay"]["mod_links"]
check("a new server's runtime has only Road to 56", runtime == gm._md_links([R56]), runtime)

# --- 2. Swapping a list -------------------------------------------------------
swap = gm._with_replaced_mods
check("swapped in place", swap([R56, OLD, OTHER]) == [R56, RP, TKM, OTHER], swap([R56, OLD, OTHER]))
check("a renamed entry with the old link is swapped too", swap([{**OLD, "name": "TK sub"}]) == [RP, TKM])
check("the old link with extra parameters is swapped too", swap([{**OLD, "link": OLD["link"] + "&searchtext=tk"}]) == [RP, TKM])
check("already added by hand: listed once", swap([R56, RP, OLD, TKM]) == [R56, RP, TKM], swap([R56, RP, OLD, TKM]))
check("other lists are unchanged", swap([R56, OTHER]) == [R56, OTHER] and swap(None) == [])

# --- 3. The startup step ------------------------------------------------------
OTHER_GID = 900000000000000777
saved = gm._fresh_home_settings("TK")
saved["modes"]["Roleplay"]["mod_links"] = [R56, OLD]
for gid in (gm.GUILD_ID, OTHER_GID):
    gm._rt(gid).settings = copy.deepcopy(saved)
saves, applied, save_ok = [], [], True


async def save_bot_settings(gid, new, *, summary, status=None):
    saves.append((gid, copy.deepcopy(new), summary))
    return save_ok


gm._save_bot_settings = save_bot_settings
gm._apply_settings = lambda rt, s: applied.append(copy.deepcopy(s))

save_ok = False
asyncio.run(gm._replace_home_mods())
check("a failed save leaves the runtime as it was", gm._rt(gm.GUILD_ID).settings == saved and not applied)
saves.clear()
save_ok = True
asyncio.run(gm._replace_home_mods())
want = copy.deepcopy(saved)
want["modes"]["Roleplay"]["mod_links"] = [R56, RP, TKM]
check("only the home server is saved, once", [s[0] for s in saves] == [gm.GUILD_ID], [s[0] for s in saves])
check("only that entry changed", bool(saves) and saves[0][1] == want)
check("the runtime has it and applied it", gm._rt(gm.GUILD_ID).settings == want and applied == [want])
check("another server's own list is untouched", gm._rt(OTHER_GID).settings == saved)
saves.clear()
asyncio.run(gm._replace_home_mods())
check("a second start does nothing", not saves, saves)

for line in results:
    print(line)
passed = sum(line.startswith("PASS") for line in results)
print(f"{passed}/{len(results)} passed")
raise SystemExit(0 if passed == len(results) else 1)
