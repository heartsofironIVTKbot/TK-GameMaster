"""What each mod of a game's list is: main mod, sub-mod or add-on (2026-12-26).

The mods post says it under each mod, in the website's words. Both have the
same list and create the same table. The database is faked.

Run from the repo root with the bot's packages installed:
  python "GameMaster Bot/tests/mod_kinds.py"
"""
import asyncio
import importlib.util
import os
import re

BOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(BOT)
spec = importlib.util.spec_from_file_location("gm", os.path.join(BOT, "bot.py.py"))
gm = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gm)

results = []


def check(name, ok, detail=""):
    results.append(f"{'PASS' if ok else 'FAIL'}  {name}{'  (' + repr(detail) + ')' if detail and not ok else ''}")


def read(path):
    with open(os.path.join(os.path.dirname(BOT), "web", "src", "lib", path), encoding="utf-8") as file:
        return file.read()


# The same on the website.
rows = re.findall(r'"(\d+)": \{ name: "([^"]+)", parent: ("\d+"|null|ANY_MOD) \}', read("modKinds.ts"))
site = {wid: (name, {"null": None, "ANY_MOD": gm.ANY_MOD}.get(parent, parent.strip('"'))) for wid, name, parent in rows}
check("the website has the same list", site == gm.KNOWN_MODS, set(site.items()) ^ set(gm.KNOWN_MODS.items()))
check("every sub-mod's main mod is on it", all(parent in (None, gm.ANY_MOD) or parent in gm.KNOWN_MODS for _name, parent in gm.KNOWN_MODS.values()))
plain = lambda ddl: re.sub(r"\s+", " ", ddl).strip()
check("both create the same table", plain(gm._MOD_KINDS_DDL) in plain(read("modLibrary/kindsTable.ts")))


def steam(wid, name):
    return {"name": name, "link": f"https://steamcommunity.com/sharedfiles/filedetails/?id={wid}&searchtext=x"}


table = [("3274762952", "Releasable RP States", "any", None), ("5555555", "Small one", "4444444", "Big one"), ("6666666", "Flags", "game", None)]
fails = False


async def fake_mysql(func, *args, label=""):
    if fails:
        raise RuntimeError("the database is away")
    return table


gm._run_mysql_io = fake_mysql


async def main():
    global fails
    entries = [steam("820260968", "Road to 56 Mod"), steam("2790635823", "RT56 RP Sub-mod"), steam("3342783457", "RT56 *TK*"), steam("3274762952", "Releasable"),
               steam("5555555", "Small"), steam("6666666", "Flags"), steam("9999999", "Unknown"), {"name": "Elsewhere", "link": "https://example.com/?id=820260968"}]
    kinds = await gm._mod_kinds()
    lines = gm._mod_kind_lines(entries, kinds)
    check("each mod says what it is", lines == ["Main mod", "Sub-mod of Road to 56 Mod", "Sub-mod of RT56 RP Sub-mod", "Add-on", "Sub-mod of Big one", "Sub-mod of the plain game", None, None], lines)
    check("a sub-mod alone names its main mod too", gm._mod_kind_lines(entries[1:2], kinds) == ["Sub-mod of The Road to 56"])

    embed = gm._game_resource_embed("mods", entries, "Roleplay", 1_800_000_000, kinds)
    check("the post says it under the mod", "?id=820260968&searchtext=x)\n*Main mod*\n\n🔗 [RT56 RP" in embed.description, embed.description)
    check("a name can't break the text", "*Sub-mod of RT56 RP Sub-mod*" in embed.description and "RT56 \\*TK\\*" in embed.description)
    check("an unknown mod has just its link", embed.description.endswith("[Elsewhere](https://example.com/?id=820260968)"))
    check("players are told to take all of them", "You need all of them" in embed.footer.text)
    alone = gm._game_resource_embed("mods", entries[:1], "Roleplay", 0, kinds)
    check("one main mod needs no such note", alone.footer.text == "Click the links above to subscribe on the Steam Workshop!")
    rules = gm._game_resource_embed("rules", [{"name": "Rules", "link": "https://example.com"}], "Roleplay", 0)
    check("rules have no kind", rules.description == "📜 [Rules](https://example.com)" and rules.footer.text.startswith("Please read"))

    fails = True
    away = await gm._mod_kinds()
    check("without the database the usual mods still have one", gm._mod_kind_lines(entries[:2], away) == ["Main mod", "Sub-mod of Road to 56 Mod"])


asyncio.run(main())
print("\n".join(results))
raise SystemExit(any(line.startswith("FAIL") for line in results))
