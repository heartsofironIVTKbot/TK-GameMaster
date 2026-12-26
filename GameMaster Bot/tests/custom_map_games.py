"""Games on their own map (docs/custom-maps-plan.md, stage 2): the nations of
the game's custom map replace its mode's, everywhere the bot looks at nations.
Games without one are untouched, and only some servers can schedule them.

Run from the repo root with the bot's packages installed:
  python "GameMaster Bot/tests/custom_map_games.py"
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


MODE = "Roleplay"
MAP = {
    "id": "a" * 32, "name": "Germany won",
    "nations": ["Greater German Reich", "Free France", "Reichskommissariat Ukraine", "Japanese Empire"],
    "tags": ["GER", "FRA", "UKR", "JAP"],
    "majors": ["Greater German Reich", "Japanese Empire"],
}
GAME = {"mode": MODE, "custom_map": MAP, "reservations": {}, "nation_layout": gm._custom_map_groups(MAP)}
plain, own = gm._nation_mode({"mode": MODE}, MODE), gm._nation_mode(GAME, MODE)

# --- The nation functions ---
check("a game without a custom map asks with its plain mode", plain is MODE and gm._nation_mode(None, MODE) is MODE)
check("an empty custom map counts as none", gm._nation_mode({"custom_map": {}}, MODE) is MODE and gm._nation_mode({"custom_map": None}, MODE) is MODE)
check("the mode itself stays the same", own == MODE and hash(own) == hash(MODE) and f"{own} Pass" == "Roleplay Pass")
standard = (gm.get_all_nations_for_mode(MODE), set(gm.get_major_nations_for_mode(MODE)))
check("its nations are the map's", gm.get_all_nations_for_mode(own) == sorted(MAP["nations"]))
check("its majors are the map's", gm.get_major_nations_for_mode(own) == MAP["majors"])
check("a major there, not in the mode", gm.is_major("Greater German Reich", own) and not gm.is_major("Greater German Reich", MODE))
check("a major of the mode, not there", not gm.is_major("Germany", own) and gm.is_major("Germany", MODE))
check("the list kept per mode doesn't mix them up", gm._get_mode_nation_data(own) == (sorted(MAP["nations"]), set(MAP["majors"])))
check("... in either order", gm._get_mode_nation_data(MODE) == standard and gm._get_mode_nation_data(own)[1] == set(MAP["majors"]))
check("room for every nation on the map", gm.get_game_capacity(own) == 4 and gm.get_game_capacity(MODE) == len(standard[0]))
check("nations are locked one by one", gm.is_locked_for_mode("Free France", own, ["Free France"]) and not gm.is_locked_for_mode("Free France", own, ["Europe", "Germany"]))
check("the total line", gm.format_reservation_totals({"Free France": 1}, own).startswith("1/4"), gm.format_reservation_totals({"Free France": 1}, own))
check("groups for the lists, the map and the archive", GAME["nation_layout"] == [
    {"name": "Majors", "tiers": [{"label": None, "nations": ["Greater German Reich", "Japanese Empire"]}]},
    {"name": "Minors", "tiers": [{"label": None, "nations": ["Free France", "Reichskommissariat Ukraine"]}]},
], GAME["nation_layout"])
check("the archive lists them", gm._get_archive_layout(MODE, GAME) == [
    ("Majors", [(None, ["Greater German Reich", "Japanese Empire"])]), ("Minors", [(None, ["Free France", "Reichskommissariat Ukraine"])]),
])
listed = "\n".join(gm._build_layout_list({"Free France": 5}, GAME))
check("the reservation list too", all(nation in listed for nation in MAP["nations"]) and "1/4" in listed, listed)
check("no-show penalties follow the map's majors", (
    gm._attendance_no_show_penalty("Greater German Reich", own, "Strict"), gm._attendance_no_show_penalty("Free France", own, "Strict"),
    gm._attendance_no_show_penalty("Free France", own, "Casual"),
) == (2, 1, 0))

# --- The last played nation is judged on the map it was played on ---
now = int(time.time())
played = {"mode": MODE, "game_started": True, "status": "ended", "present_ids": ["7"], "start_timestamp": now}
history = {"1": {**played, "custom_map": MAP, "reservations": {"Japanese Empire": 7}}}
check("a custom map's major starts the cooldown", gm._is_on_major_cooldown(history, 7, MODE) and gm._last_major_nation(history, 7, MODE) == "Japanese Empire")
check("its minor doesn't", not gm._is_on_major_cooldown({"1": {**history["1"], "reservations": {"Free France": 7}}}, 7, MODE))
check("a normal game's major still does", gm._is_on_major_cooldown({"1": {**played, "reservations": {"Germany": 7}}}, 7, own))

# --- Scheduling ---
TEST, HOME, OTHER = 1434977277115891725, 341585283881631744, 999999999999999999
server = {"id": TEST}
gm.cur_gid = lambda: server["id"]


async def no_lock(*args, **kwargs):
    return None


gm._web_day_lock_error = no_lock
gm._web_time_fields = lambda payload, now: ((now + 86400, "Sunday", "2026-W52"), None)


def schedule(**extra):
    payload = {"mode": MODE, "announce_timestamp": now + 60, "custom_map": copy.deepcopy(MAP), **extra}
    return asyncio.run(gm._build_web_schedule_fields(payload))


fields, err = schedule(nation_layout=[{"name": "Axis", "tiers": [{"nations": ["Germany"]}]}],
                       nation_locks=[{"nations": ["Free France", "Germany"], "unlock_timestamp": None}])
check("a game is scheduled with the map", err is None and fields["custom_map"] == MAP, err)
check("its groups replace a preset's", bool(fields) and fields["nation_layout"] == GAME["nation_layout"] and fields["layout_disabled_nations"] == [])
check("locks on nations it doesn't have are dropped", bool(fields) and fields["locked_regions"] == ["Free France"], fields and fields["locked_regions"])
fields, err = schedule(custom_map={**MAP, "not_playable": ["Tannu Tuva"]}, nation_locks=[{"nations": ["Tannu Tuva"], "unlock_timestamp": now + 60}])
check("nations nobody may play are kept, apart from the map", err is None and fields["custom_map"] == MAP
      and fields["layout_disabled_nations"] == ["Tannu Tuva"] and fields["nation_locks"] == [], err or fields)
server["id"] = HOME
fields, err = schedule()
check("TommyKay's server has them too", err is None and fields["custom_map"] == MAP, err)
server["id"] = OTHER
_, err = schedule()
check("other servers don't yet", err and "aren't available on this server" in err, err)
with open(os.path.join(os.path.dirname(BOT), "web/src/lib/customMaps/gameMap.ts"), encoding="utf-8") as file:
    site = file.read()
listed = re.search(r"OPEN_ON[^=]*= new Set\(\[(.*?)\]\)", site).group(1)
check("the website opens the same servers", {int(n) for n in re.findall(r"\d+", listed)} == gm.CUSTOM_MAPS_GUILD_IDS, listed)
fields, err = schedule(custom_map=None)
check("other servers schedule as always", err is None and fields["custom_map"] is None and fields["nation_layout"] is None, err)
server["id"] = TEST
for name, extra, word in (("the Casino", {"add_on": "randomizer"}, "Casino"), ("Wanted", {"wanted": True}, "Wanted"),
                          ("a draft", {"draft": {"teams": []}}, "draft"), ("the Other mode", {"mode": "Other"}, "Other")):
    fields, err = schedule(**extra)
    check(f"not with {name}", fields is None and word in err, err)
for name, change in (
    ("a map without nations", {"nations": [], "tags": [], "majors": []}),
    ("a name twice", {"nations": ["France", "france"], "tags": ["FRA", "VIC"], "majors": []}),
    ("a name that isn't playable twice", {"not_playable": ["free france"]}),
    ("a major that isn't on it", {"majors": ["Germany"]}),
    ("a name like a co-op's", {"nations": ["France_coop"], "tags": ["FRA"], "majors": []}),
    ("a name like a filler's", {"nations": ["Filler 1"], "tags": ["FRA"], "majors": []}), ("a strange id", {"id": "../x"}),
    ("too many nations", {"nations": [str(n) for n in range(300)], "tags": [f"A{n}" for n in range(300)], "majors": []}),
    ("a nation without a tag", {"tags": ["GER"]}), ("a strange tag", {"tags": ["GER", "FRA", "UKR", "<b>"]}),
    ("a tag twice", {"tags": ["GER", "FRA", "UKR", "GER"]}),
):
    fields, err = schedule(custom_map={**MAP, **change})
    check(f"refused: {name}", fields is None and "map" in err, err)

# --- Reserving, co-op, hot join, nation locks ---
KEY = "900000000000000001"
HOST, ANNA, BEN = 111, 222, 333
STORE = {}


class Member:
    def __init__(self, uid):
        self.id, self.display_name, self.name, self.roles = uid, f"P{uid}", f"p{uid}", []
        self.mention = f"<@{uid}>"


async def games(*args, **kwargs):
    return copy.deepcopy(STORE)


async def save(key, game, rewrite_reservations=False):
    STORE[key] = copy.deepcopy(game)


async def member_of(uid):
    return Member(int(uid))


async def yes(*args, **kwargs):
    return True


async def none(*args, **kwargs):
    return None


gm._read_games_fresh = gm.read_json = games
gm.save_single_game = save
gm._web_fetch_member = member_of
gm.is_user_authenticated = yes
gm._dishonored_block_for_member = none
gm._roster_after_change = gm._roster_send_mode_info_dm = gm._dm_user_safe = none
gm._member_meets_lock_level = lambda *a: True
gm._member_has_vip = lambda *a: False
gm._can_end_assigned_game = gm._member_is_staff = gm._member_is_host = lambda *a, **k: True
gm.get_cached_player_stats = lambda: {}
gm.audit_event = gm._audit_log = lambda *a, **k: None


def fresh(custom=True, **extra):
    STORE.clear()
    STORE[KEY] = {"mode": MODE, "status": "announced", "host_id": HOST, "reservations": {}, **extra}
    if custom:
        STORE[KEY].update(custom_map=copy.deepcopy(MAP), nation_layout=copy.deepcopy(GAME["nation_layout"]))


def assign(**payload):
    req = {"action": "roster_assign", "host_id": HOST, "payload": {"thread_id": KEY, "user_id": str(ANNA), "kind": "nation", **payload}}
    return asyncio.run(gm._process_web_roster_assign(req))


fresh()
ok, result, err = assign(nation="Greater German Reich")
check("a host places a player on the map's nation", ok is True and STORE[KEY]["reservations"] == {"Greater German Reich": ANNA}, (ok, result, err))
fresh()
ok, result, err = assign(nation="Germany")
check("a nation that isn't on it is refused", ok is False and "isn't a nation" in err, (ok, result, err))
fresh(custom=False)
check("a normal game refuses the map's nations", assign(nation="Greater German Reich")[0] is False)
check("... and takes its own", assign(nation="Germany")[0] is True)
fresh(reservations={"Greater German Reich": BEN, "Free France": HOST})
check("co-op with a major of the map", assign(nation="Greater German Reich", kind="coop")[0] is True and STORE[KEY]["reservations"].get("Greater German Reich_coop") == ANNA)
check("no co-op with a minor", assign(nation="Free France", kind="coop")[0] is False)


def coop(nation):
    return asyncio.run(gm._process_web_coop({"action": "coop_request", "host_id": ANNA, "payload": {"thread_id": KEY, "nation": nation}}))


fresh(reservations={"Greater German Reich": BEN, "Free France": HOST})
ok, result, err = coop("greater german reich")
check("a player asks for a co-op", ok and result == {"coop": "pending", "nation": "Greater German Reich"}, (ok, result, err))
ok, result, err = coop("Free France")
check("not with a minor", not ok and "only for major" in err, err)
check("hot join finds the nation", gm._resolve_hotjoin_nation(own, "free france") == "Free France" and gm._resolve_hotjoin_nation(own, "Germany") is None)


room = {}


async def run_mysql(work, *args, **kwargs):
    room["cap"] = args[3]
    return False, "stop here", None


real_run, gm._run_mysql_io = gm._run_mysql_io, run_mysql
for custom, seats in ((True, 4), (False, len(standard[0]))):
    fresh(custom=custom)
    gm._games_cache = copy.deepcopy(STORE)
    asyncio.run(gm._commit_reservation(KEY, "Free France", ANNA))
    check(f"a reservation counts {seats} seats", room.get("cap") == seats, room)
gm._run_mysql_io = real_run


# --- Voice channels ---
class Cat:
    def __init__(self, name, position):
        self.id, self.name, self.position, self.channels = 1000 + len(GUILD.cats), name, position, []

    async def create_voice_channel(self, name, **kwargs):
        self.channels.append(name)
        return type("Voice", (), {"id": 5000 + len(self.channels) + self.id * 100})()


class Guild:
    def __init__(self):
        self.cats = []
        self.default_role = "everyone"
        self.me = type("Me", (), {"guild_permissions": type("P", (), {"administrator": True})()})()

    async def create_role(self, **kwargs):
        self.pass_name = kwargs["name"]
        return type("Role", (), {"id": 42})()

    def get_role(self, _id):
        return None

    get_channel = get_role

    async def create_category(self, name, overwrites=None, position=0):
        cat = Cat(name, position)
        self.cats.append(cat)
        return cat


async def quick(*args, **kwargs):
    return None


gm._place_game_categories = none
real_sleep, gm.asyncio.sleep = asyncio.sleep, quick


def voices(mode, reservations):
    global GUILD
    GUILD = Guild()
    asyncio.run(gm.create_game_voice_channels(GUILD, mode, reservations, KEY))
    return [(cat.name, cat.channels) for cat in GUILD.cats]


taken = {"Japanese Empire": 1, "Greater German Reich": 2, "Free France": 3, "Greater German Reich_coop": 4, "_FILL_Bob": 5}
check("voice channels by the map's groups", voices(own, taken) == [
    ("🎮 MAJORS", ["Greater German Reich", "Japanese Empire"]), ("🎮 MINORS", ["Free France"]), ("📦 FILLER NATIONS", ["Bob"]),
], voices(own, taken))
check("the pass keeps the mode's name", GUILD.pass_name == "🎮 Roleplay Pass", GUILD.pass_name)
many = [f"Nation {n:03}" for n in range(120)]
crowd = gm._nation_mode({"custom_map": {"nations": many, "majors": []}}, MODE)
check("never more than 50 in a category", [len(names) for _name, names in voices(crowd, dict.fromkeys(many, 1))] == [50, 50, 20])
check("a hot join lands in the same category", gm.get_category_name_for_nation("Japanese Empire", own) == "🎮 MAJORS"
      and gm.get_category_name_for_nation("Free France", own) == "🎮 MINORS")
# After a start, each player is pointed at their nation's channel. Standard
# Kaiserreich games have faction channels; a map of its own never does.
class Rooms:
    def __init__(self, *names):
        self.rooms = {n: type("Room", (), {"id": n, "name": name})() for n, name in enumerate(names, 1)}

    def get_channel(self, n):
        return self.rooms.get(n)


FFA = "Kaiserreich (FFA)"
kr_nation = gm.KAISERREICH_REGIONS["Entente"]["Majors"][0]
on_map = gm._nation_mode({"custom_map": {"nations": [kr_nation], "majors": []}}, FFA)
check("Kaiserreich on its own map: the nation's channel",
      gm._build_reservation_vc_map(Rooms(kr_nation), {kr_nation: 1}, [1], on_map) == {kr_nation: {"name": kr_nation, "id": 1}})
check("Kaiserreich without one: the faction's channel",
      gm._build_reservation_vc_map(Rooms("Entente"), {kr_nation: 1}, [1], FFA) == {kr_nation: {"name": "Entente", "id": 1}})
gm.asyncio.sleep = real_sleep

print("\n".join(results))
failed = sum(1 for line in results if line.startswith("FAIL"))
print(f"\n{len(results) - failed}/{len(results)} passed")
raise SystemExit(1 if failed else 0)
