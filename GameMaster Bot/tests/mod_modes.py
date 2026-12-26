"""Game modes that came with a mod (docs/mod-modes.md): their settings on each
server, scheduling on them, and that a mod's name is never read as one of
GameMaster's own modes.

Run from the repo root with the bot's packages installed:
  python "GameMaster Bot/tests/mod_modes.py"
"""
import asyncio
import copy
import importlib.util
import os
import re
import time

BOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(BOT)
spec = importlib.util.spec_from_file_location("gm", os.path.join(BOT, "bot.py.py"))
gm = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gm)

results = []


def check(name, ok, detail=""):
    results.append(f"{'PASS' if ok else 'FAIL'}  {name}{'  (' + repr(detail) + ')' if detail != '' and not ok else ''}")


OWB, FR, KR2 = "Roleplay (Old World Blues)", "Historical (Führerreich)", "Roleplay (Kaiserreich MD Oak)"
ROWS = {
    OWB: {"label": "Old World Blues", "link": "https://steamcommunity.com/sharedfiles/filedetails/?id=2265420196", "listed": True},
    FR: {"label": "Führerreich", "link": "https://steamcommunity.com/sharedfiles/filedetails/?id=1", "listed": True},
    KR2: {"label": "Kaiserreich MD Oak", "link": "https://steamcommunity.com/sharedfiles/filedetails/?id=2", "listed": True},
}
table = {"rows": copy.deepcopy(ROWS)}
gm._load_mod_modes_mysql = lambda: copy.deepcopy(table["rows"])


async def run_io(function, *args, label=None, **kwargs):
    return function(*args)


gm._run_mysql_io = run_io

# --- Every server has them ---
OTHER = 999999999999999999
ids = {"rp": 111111111111111111, "md": 222222222222222222, "hist": 333333333333333333, "ping": 444444444444444444}
raw = gm._default_guild_settings("Other")
raw["modes"]["Roleplay"]["enabled"] = False
raw["modes"]["Roleplay (Millennium Dawn)"].update(enabled=True, announcement_channel=str(ids["md"]))
raw["modes"]["Historical (Vanilla)"].update(enabled=True, announcement_channel=str(ids["hist"]), rule_links=[{"name": "Our rules", "link": "https://example.com/r"}])
raw["roles"]["ping"]["RP"] = str(ids["ping"])
settings = gm._normalize_guild_settings(raw)
rt = gm._new_runtime(OTHER)
gm._RUNTIMES[OTHER] = rt
gm._apply_settings(rt, settings)
config = rt.dicts["MODE_CONFIG"]
check("none before the table was read", OWB not in config)
check("reading it says so once", asyncio.run(gm._load_mod_modes()) and not asyncio.run(gm._load_mod_modes()))
check("a mode from a mod is on", config[OWB]["enabled"] and config[FR]["enabled"] and config[OWB]["branch"] == "RP" and config[FR]["branch"] == "HIST")
check("it announces where its branch's first mode that is on does", config[OWB]["announcement_channel_id"] == ids["md"] and config[FR]["announcement_channel_id"] == ids["hist"], config[OWB])
check("and pings the same", config[OWB]["ping_role_id"] == ids["ping"])
check("its mod is the mod", config[OWB]["mod_links"] == [f"[Old World Blues]({ROWS[OWB]['link']})"], config[OWB]["mod_links"])
check("its rules are the branch's", config[FR]["rule_links"] == ["[Our rules](https://example.com/r)"], config[FR]["rule_links"])


def with_settings(change):
    changed = copy.deepcopy(settings)
    change(changed)
    gm._apply_settings(rt, gm._normalize_guild_settings(changed))
    return {mode: rt.dicts["MODE_CONFIG"][mode]["enabled"] for mode in ROWS}


check("a server turns one off by its label", with_settings(lambda s: s.update(mod_modes_off=["Old World Blues"])) == {OWB: False, FR: True, KR2: True})
check("a branch that is off takes them along", with_settings(lambda s: s["branches"]["RP"].update(enabled=False)) == {OWB: False, FR: True, KR2: False})
check("no channel to announce in: off", with_settings(lambda s: s["modes"]["Historical (Vanilla)"].update(announcement_channel=None))[FR] is False)
check("strange entries in the list are dropped", gm._normalize_guild_settings({"mod_modes_off": [" A ", "A", None, "", "x" * 90]})["mod_modes_off"] == ["A", "x" * 40]
      and gm._normalize_guild_settings({"mod_modes_off": "A"})["mod_modes_off"] == [])
with_settings(lambda s: None)
table["rows"][FR]["listed"] = False
check("the owner takes one off everywhere", asyncio.run(gm._load_mod_modes()) and not rt.dicts["MODE_CONFIG"][FR]["enabled"] and rt.dicts["MODE_CONFIG"][OWB]["enabled"])
table["rows"][FR]["listed"] = True
asyncio.run(gm._load_mod_modes())

# --- A mod's name is never read as one of GameMaster's own modes ---
check("lists", (gm.get_mapped_mode(KR2), gm.get_mapped_mode(FR)) == ("Roleplay", "Historical (Vanilla)"))
check("rules", (gm._announce_base_mode(KR2), gm._announce_base_mode(FR)) == ("Roleplay", "Historical"))
check("warnings and commends", (gm.get_mod_context(KR2)["label"], gm.get_mod_context(FR)["label"], gm.get_mod_context("Oak")["label"]) == ("Roleplay", "Historical", "Historical"))
table["rows"]["Roleplay (Millennium Dawn)"] = {**ROWS[OWB]}
asyncio.run(gm._load_mod_modes())
check("a row never takes the place of one of them", gm._mod_mode("Roleplay (Millennium Dawn)") is None and "Old World Blues" not in str(config["Roleplay (Millennium Dawn)"]["mod_links"]))
del table["rows"]["Roleplay (Millennium Dawn)"]
check("GameMaster's own stay as they were", gm.get_mapped_mode("Kaiserreich (FFA)") == "Kaiserreich (FFA)" and gm.get_mapped_mode("Historical (Oak)") == "Historical (Oak)")
check("threads have the mod's name", gm._mode_label(OWB) == "Old World Blues" and gm._mode_label("TFR") == gm.MODE_THREAD_LABELS.get("TFR", "TFR"))
check("grading knows it is another world", "Old World Blues" in gm._ai_mode_note(OWB) and "56" not in gm._ai_mode_note(OWB), gm._ai_mode_note(OWB))

# --- Scheduling ---
server = {"id": OTHER}
gm.cur_gid = lambda: server["id"]


async def no_lock(*args, **kwargs):
    return None


now = int(time.time())
gm._web_day_lock_error = no_lock
gm._web_time_fields = lambda payload, at: ((at + 86400, "Sunday", "2026-W52"), None)
MAP = {
    "id": "a" * 32, "name": "Old World Blues", "nations": ["New California Republic", "Caesar's Legion", "Mr. House"],
    "tags": ["NCR", "CES", "HOU"], "majors": ["New California Republic", "Caesar's Legion"],
}


def schedule(mode=OWB, custom_map=None, **extra):
    payload = {"mode": mode, "announce_timestamp": now + 60, "custom_map": copy.deepcopy(custom_map or {**MAP, "mode": mode}), **extra}
    return asyncio.run(gm._build_web_schedule_fields(payload))


fields, err = schedule()
check("a server without custom maps schedules on it", err is None and fields["mode"] == OWB and fields["custom_map"] == {**MAP, "mode": OWB}, err)
check("grouped by majors and minors", bool(fields) and [group["name"] for group in fields["nation_layout"]] == ["Majors", "Minors"], fields)
check("a Roleplay day", bool(fields) and fields["category"] == "Roleplay" and schedule(FR)[0]["category"] == "Historical")
own = [{"name": "Mojave", "tiers": [{"label": None, "nations": ["Mr. House", "Gone Nation", "Caesar's Legion"]}]}]
fields, err = schedule(nation_layout=own, custom_map={**MAP, "mode": OWB, "not_playable": ["Tribals"]})
check("a preset's own groups count", err is None and fields["nation_layout"] == [{"name": "Mojave", "tiers": [{"label": None, "nations": ["Mr. House", "Caesar's Legion"]}]}], err or fields["nation_layout"])
check("nations outside them can't be played", bool(fields) and sorted(fields["layout_disabled_nations"]) == ["New California Republic", "Tribals"], fields and fields["layout_disabled_nations"])
_, err = schedule(custom_map=dict(MAP))
check("a host's own map still isn't open there", err and "aren't available on this server" in err, err)
_, err = schedule(custom_map={**MAP, "mode": FR})
check("nor by naming another mode", err and "aren't available on this server" in err, err)
_, err = asyncio.run(gm._build_web_schedule_fields({"mode": OWB, "announce_timestamp": now + 60}))
check("no map: no game", err and "has no map" in err, err)
_, err = schedule("Roleplay (Nobody's mod)")
check("an unknown mode", err and "Unknown game mode" in err, err)
table["rows"]["Roleplay (Fresh)"] = {"label": "Fresh", "link": "https://steamcommunity.com/sharedfiles/filedetails/?id=3", "listed": True}
fields, err = schedule("Roleplay (Fresh)")
check("one approved a moment ago", err is None and rt.dicts["MODE_CONFIG"]["Roleplay (Fresh)"]["enabled"], err)
for name, extra, word in (("the Casino", {"add_on": "randomizer"}, "Casino"), ("Wanted", {"wanted": True}, "Wanted"), ("a draft", {"draft": {"teams": []}}, "draft")):
    fields, err = schedule(**extra)
    check(f"not with {name}", fields is None and word in err, err)


# --- The table doesn't answer ---
def broken():
    raise RuntimeError("no connection")


gm._load_mod_modes_mysql = broken
check("they stay as they were", not asyncio.run(gm._load_mod_modes()) and gm._mod_mode(OWB) is not None)

# --- The website's table and rules are the same ---
WEB = os.path.join(os.path.dirname(BOT), "web/src/lib")
with open(os.path.join(WEB, "modModes/modModes.ts"), encoding="utf-8") as file:
    site = re.search(r"const DDL = `(.*?)`", file.read(), re.S).group(1)
check("the same table on both sides", " ".join(site.split()) == " ".join(gm._MOD_MODES_DDL.split()), site)

for line in results:
    print(line)
passed = sum(line.startswith("PASS") for line in results)
print(f"{passed}/{len(results)} passed")
raise SystemExit(0 if passed == len(results) else 1)
