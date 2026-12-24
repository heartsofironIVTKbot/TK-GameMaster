"""Ending a game that was played without ever pressing Start (2026-12-24).

Loads bot.py.py without starting the bot or touching any database: Discord
and the saves are faked. Checks when it is allowed, and that ending gives
nobody a no-show, sends no rating DMs and never judges the hosting.

Run from the repo root with the bot's packages installed:
  python "GameMaster Bot/tests/end_unstarted.py"
"""
import asyncio
import copy
import importlib.util
import os
import time
from types import SimpleNamespace

BOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(BOT)
spec = importlib.util.spec_from_file_location("gm", os.path.join(BOT, "bot.py.py"))
gm = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gm)

KEY, HOST = "4000000000000000001", 501
NOW = int(time.time())
results, stored, calls = [], {}, []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(f"{'PASS' if ok else 'FAIL'}  {name}{'  (' + str(detail) + ')' if detail and not ok else ''}")


def game(**more):
    return {"mode": next(iter(gm.MODE_CONFIG)), "host_id": HOST, "thread_name": "Test Game", "status": "active", "start_timestamp": NOW - 10 * 3600,
            "reservations": {"Germany": "601", "Italy": "602"}, **more}


def record(name, answer=None):
    async def fake(*args, **kwargs):
        calls.append(name)
        return answer
    return fake


async def load():
    return copy.deepcopy(stored)


async def save(key, value, **_):
    stored[str(key)] = copy.deepcopy(value)


gm._load_games_resilient = load
gm.save_single_game = save
gm._resolve_game_thread = record("thread")
for name in ("_mark_schedule_slot_board_status", "_close_game_thread", "_finalize_game_attendance", "cleanup_game_voice_channels", "send_log_message",
             "_delete_announcement", "_dm_user_safe", "_open_game_log_thread", "_save_game_thread_after_end"):
    setattr(gm, name, record(name))
gm.mark_live_post_dirty = lambda *a, **k: calls.append("live post")
gm.record_attendance_event = lambda *a, **k: calls.append("event")
gm._archive_layout_snapshot = lambda g: []
asked = {}
gm._spawn_background = lambda job, **k: (asked.update((job.cr_frame.f_locals or {}).get("kwargs") or {}), job.close())
gm.G = SimpleNamespace(HOSTING_SUCCESS_MIN_AVG=3.0, HOST_MANAGEMENT_CHANNEL_ID=1)
gm.bot = SimpleNamespace(get_channel=lambda *_: None)
rated = []


async def rating_dms(members, *_):
    rated.extend(members)
    return len(members), 0


gm._send_rating_dms = rating_dms
players, warned = {}, []


async def read_players(*_):
    return copy.deepcopy(players)


async def write_players(_, value):
    players.clear()
    players.update(copy.deepcopy(value))


gm.read_json = read_players
gm.write_json = write_players
gm._refresh_player_stats_cache = record("cache")
gm._scan_voice_presence = record("voice scan", set())
gm._post_attendance_link = record("attendance link")
gm.record_moderation_event = lambda *a, **k: warned.append(a)
gm._audit_channel = lambda: SimpleNamespace(send=record("host log"))
gm._attendance_page_url = lambda *_: "https://example.com"
host = SimpleNamespace(id=HOST, guild_permissions=SimpleNamespace(administrator=False), roles=[])
guild = SimpleNamespace(get_member=lambda uid: SimpleNamespace(id=uid), get_channel=lambda *_: None)


async def member(*_):
    return host


gm._web_fetch_member = member
gm._member_is_host = lambda *_: True


async def ask(value, **more):
    """What the bot answers to the website's "End game"; "runs" when it goes ahead."""
    stored.clear()
    stored[KEY] = value
    gm._run_mysql_io = record("db")
    gm._web_lifecycle_running.clear()
    done, _, error = await gm._process_web_game_lifecycle({"action": "game_end", "payload": {"thread_id": KEY, **more}, "request_id": "r", "host_id": HOST})
    return error or ("runs" if done == gm.WEB_REQUEST_RUNNING else done)


async def end(value, **options):
    stored.clear()
    calls.clear()
    rated.clear()
    stored[KEY] = value
    outcome = await gm._game_end_core(guild, host, KEY, progress=record("progress"), **options)
    return outcome, stored[KEY]


async def main():
    check("ten hours late, never started: may end", await ask(game()) == "runs")
    check("before its time: cancel instead", "cancel it instead" in str(await ask(game(start_timestamp=NOW + 3600))))
    check("half an hour late: still cancel instead", "cancel it instead" in str(await ask(game(start_timestamp=NOW - 1800))))
    check("no start time: cancel instead", "cancel it instead" in str(await ask(game(start_timestamp=None))))
    check("a started game ends as before", await ask(game(game_started=True, start_timestamp=NOW)) == "runs")
    check("a cancelled one doesn't", "cancelled" in str(await ask(game(status="cancelled"))))

    await ask(game(), everyone_present=True)
    check("the website's choice reaches the bot", asked.get("everyone_present") is True, asked)
    await ask(game())
    check("without the choice it's off", asked.get("everyone_present") is False, asked)

    outcome, after = await end(game(present_ids=[]))
    check("it ends", after["status"] == "ended" and after.get("game_end_completed_at"))
    check("marked as never started, without an attendance list", after.get("ended_unstarted") is True and "present_ids" not in after)
    check("attendance isn't finalized", "_finalize_game_attendance" not in calls, calls)
    check("not taken for the player pages either", not gm._attendance_taken(after))
    check("nobody is asked to rate it", rated == [] and not gm._rating_window(after)[0])
    check("the result says so", "no-show" in outcome["summary"], outcome)
    check("the board shows it as ended", "_mark_schedule_slot_board_status" in calls)
    before = copy.deepcopy(stored)
    await gm._apply_hosting_evaluation(KEY, after)
    check("the hosting is never judged", stored == before and "hosting_result" not in after)
    check("no Discord post counts players", gm._live_post_players(after, "ended") == "2 reserved")

    # "Log everyone as present", with the real attendance code.
    players.clear()
    outcome, all_here = await end(game(reservations={"Germany": "601", "Italy": "602", "Italy_coop": "603"}), everyone_present=True)
    check("everyone with a reservation is present", all_here["present_ids"] == [601, 602, 603] and all_here["snapshot_done"], all_here.get("present_ids"))
    check("it counts as a game that was played, at its own time", all_here["game_started"] is True and all_here["game_started_at"] == NOW - 10 * 3600)
    check("one game on each player's record", [players[u]["total_games"] for u in ("601", "602", "603")] == [1, 1, 1], players)
    check("nobody is warned", not all_here["game_warns"] and not all_here["applied_warns"] and not warned, warned)
    check("no voice scan, no rating messages", "voice scan" not in calls and rated == [] and not gm._rating_window(all_here)[0])
    check("who said so is kept", all_here["attendance_finalized_by"] == str(HOST) and all_here["present_declared_by"] == str(HOST))
    check("the result says so", outcome["summary"].startswith("3 of 3"), outcome)
    check("a Discord post says they played", gm._live_post_players(all_here, "ended") == "3 of 3 played")
    before = copy.deepcopy(stored)
    await gm._apply_hosting_evaluation(KEY, all_here)
    check("the hosting is still never judged", stored == before)

    # An end that stopped halfway carries on without counting anyone twice.
    half = copy.deepcopy(all_here)
    half.pop("game_end_completed_at")
    _, resumed = await end(half)
    check("carrying on after a stop counts nobody twice", players["601"]["total_games"] == 1 and resumed["present_ids"] == [601, 602, 603] and rated == [])
    _, normal = await end(game(game_started=True, present_ids=[601]), everyone_present=True)
    check("the choice does nothing for a game that was started", "present_declared_by" not in normal and normal["present_ids"] == [601])

    _, played = await end(game(game_started=True, present_ids=[601]))
    check("a started game: attendance, rating and judgement as before",
          "_finalize_game_attendance" in calls and [m.id for m in rated] == [601] and played["hosting_evaluated"] is False and "ended_unstarted" not in played)


asyncio.run(main())
print(f"{sum(results)} of {len(results)} passed")
raise SystemExit(0 if all(results) else 1)
