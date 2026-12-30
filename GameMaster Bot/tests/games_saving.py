"""Saving games (2026-12-30): one game at a time, never all of them. On
29 December 2026 every announcement rewrote all 620 games while its players
rushed in; the saves timed out, the game was announced again and again, and the
timed-out saves piled up until the bot was gone.

A small stand-in for MySQL with row locks, 620 games and 17,000 reservations,
runs the bot's real saving code through such a rush. Time runs 50x faster.

Run from the repo root with the bot's packages installed:
  python "GameMaster Bot/tests/games_saving.py"
"""
import asyncio
import contextlib
import importlib.util
import io
import json
import os
import re
import threading
import time

BOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(BOT)
spec = importlib.util.spec_from_file_location("gm", os.path.join(BOT, os.getenv("GM_BOT_FILE") or "bot.py.py"))
gm = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gm)

results = []


def check(name, ok, detail=""):
    results.append(f"{'PASS' if ok else 'FAIL'}  {name}{'  (' + repr(detail) + ')' if detail != '' and not ok else ''}")


GID, HOST, ANNOUNCE = 1434977277115891725, 111, 10
GAMES, PER_GAME, PLAYERS = 620, 28, 60
now = int(time.time())
ROW = ("thread_id", "mode", "host_id", "status", "thread_name", "game_started", "start_timestamp",
       "announcement_message_id", "announcement_channel_id", "reservations_rev", "game_data", "guild_id")


class DB:
    """Rows, a lock per game row held until commit, and work that takes time."""
    ROW_COST = 0.0009      # writing one game (its JSON) or 20 reservations

    def __init__(self):
        self.guard = threading.Condition()
        self.games = {str(i): (str(i), "Roleplay", HOST, "ended", f"g{i}", 1, now - i, i, ANNOUNCE, 3,
                               json.dumps({"mode": "Roleplay", "note": "x" * 400}), str(GID)) for i in range(1, GAMES + 1)}
        self.res = {str(i): {f"N{n}": 1000 + n for n in range(PER_GAME)} for i in range(1, GAMES + 1)}
        # When each game changed, in database seconds; what was read; whether the table notes changes.
        self.changed, self.read, self.marked = {str(i): now - 86400 for i in range(1, GAMES + 1)}, [], True
        self.slots, self.owner, self.down = {}, {}, False
        self.whole, self.most_whole, self.longest_wait = 0, 0, 0.0

    def lock(self, conn, tid):
        start = time.monotonic()
        with self.guard:
            while self.owner.get(tid, conn) is not conn:
                self.guard.wait(1)
            self.owner[tid] = conn
        conn.held.add(tid)
        self.longest_wait = max(self.longest_wait, time.monotonic() - start)

    def release(self, conn):
        with self.guard:
            for tid in conn.held:
                self.owner.pop(tid, None)
            conn.held.clear()
            self.guard.notify_all()


class Conn:
    def __init__(self):
        self.held, self.undo, self.is_whole = set(), [], False

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()

    def start_transaction(self):
        pass

    def cursor(self, dictionary=False):
        return Cursor(self, dictionary)

    def commit(self):
        self.undo.clear()
        D.release(self)

    def rollback(self):
        for back in reversed(self.undo):
            back()
        self.undo.clear()
        D.release(self)

    def close(self):
        self.rollback()
        if self.is_whole:
            self.is_whole = False
            with D.guard:
                D.whole -= 1

    def touches_everything(self):
        if not self.is_whole:
            self.is_whole = True
            with D.guard:
                D.whole += 1
                D.most_whole = max(D.most_whole, D.whole)


class Cursor:
    rowcount = 0

    def __init__(self, conn, dictionary):
        self.conn, self.dictionary, self.rows = conn, dictionary, []

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        pass

    def close(self):
        pass

    def fetchone(self):
        return self.rows[0] if self.rows else None

    def fetchall(self):
        return self.rows

    def answer(self, names, rows):
        self.rows = [dict(zip(names, r)) for r in rows] if self.dictionary else rows

    def put_game(self, row):
        tid, old = row[0], D.games.get(row[0])
        D.lock(self.conn, tid)
        old = D.games.get(tid)
        self.conn.undo.append(lambda: D.games.pop(tid, None) if old is None else D.games.__setitem__(tid, old))
        D.games[tid] = row if old is None else (*row[:9], max(old[9], row[9]), *row[10:])
        D.changed[tid] = int(time.time())

    def execute(self, sql, params=()):
        sql = re.sub(r"\s+", " ", sql).strip()
        if D.down == "all" or D.down == "calendar" and "schedule_slots" in sql or D.down == "writes" and not sql.startswith("SELECT"):
            raise OSError("Out of memory")
        for start, run in STATEMENTS.items():
            if sql.startswith(start):
                return run(self, sql, params)
        raise AssertionError(f"unexpected statement: {sql[:90]}")

    def executemany(self, sql, rows):
        for row in rows:
            self.execute(sql, row)


def one_for_update(cur, sql, params):
    D.lock(cur.conn, params[0])
    row = D.games.get(params[0])
    cur.answer((), [(row[10], row[9])] if row else [])


def upsert_game(cur, sql, params):
    cur.put_game(tuple(params))
    time.sleep(D.ROW_COST)


def games(cur, sql, params):
    assert params, "all games are read a few at a time"
    D.read.extend(params)
    time.sleep(D.ROW_COST * len(params) / 4)
    cur.answer(ROW, [D.games[tid] for tid in params if tid in D.games])


def look(cur, sql, params):
    cur.conn.touches_everything()
    at = int(time.time())
    cur.answer(("thread_id", "reservations_rev", "changed_at", "going_on"), [
        (tid, g[9], D.changed[tid] if D.marked else 0,
         int(not D.marked or D.changed[tid] >= at - 3600 or (g[3] not in ("ended", "cancelled") and (g[6] or 0) >= at - 172800)))
        for tid, g in sorted(D.games.items())])


def reservations(cur, sql, params):
    if "IN (" not in sql:
        return cur.answer(("slot_key", "user_id"), list(D.res.get(params[0], {}).items()))
    cur.answer(("thread_id", "slot_key", "user_id"), [(t, s, u) for t in params for s, u in list(D.res.get(t, {}).items())])


def delete_game(cur, sql, params):
    D.games.pop(params[0], None)


def put_slot(cur, sql, params):
    D.slots[params[0]] = json.loads(params[13])


def drop_slots(cur, sql, params):
    for sid in [s for s in D.slots if s not in params]:
        del D.slots[sid]


STATEMENTS = {
    "SELECT game_data, reservations_rev FROM games WHERE thread_id = %s FOR UPDATE": one_for_update,
    "INSERT INTO games": upsert_game,
    "SELECT EXTRA AS extra FROM information_schema.COLUMNS": lambda cur, sql, params: cur.answer(
        ("extra",), [("DEFAULT_GENERATED on update CURRENT_TIMESTAMP",)] if D.marked else []),
    "SELECT thread_id, reservations_rev, UNIX_TIMESTAMP(updated_at) AS changed_at": look,
    "SELECT thread_id, reservations_rev, 0 AS changed_at, 1 AS going_on FROM games": look,
    "SELECT * FROM games": games,
    "SELECT slot_key, user_id FROM game_reservations": reservations,
    "SELECT thread_id, slot_key, user_id FROM game_reservations": reservations,
    "DELETE FROM game_reservations WHERE thread_id = %s": lambda cur, sql, params: D.res.pop(params[0], None),
    "DELETE FROM games WHERE thread_id = %s": delete_game,
    "INSERT INTO schedule_slots": put_slot,
    "DELETE FROM schedule_slots": drop_slots,
    "SELECT slot_id, slot_data, guild_id FROM schedule_slots": lambda cur, sql, params: cur.answer(
        ("slot_id", "slot_data", "guild_id"), [(s, json.dumps(d), str(GID)) for s, d in D.slots.items()]),
    "SELECT lock_id, lock_data, guild_id FROM locked_days": lambda cur, sql, params: cur.answer((), []),
}
D = DB()
pings, up, dms = [], {}, []


def player(tid, uid):
    """What the website does when somebody reserves: lock the game, add the player."""
    for _ in range(400):
        if tid in D.games or tid not in up:
            break
        time.sleep(0.002)
    conn = Conn()
    D.lock(conn, tid)
    if tid in D.games:
        D.res.setdefault(tid, {})[f"P{uid}"] = uid
        row = D.games[tid]
        D.games[tid] = (*row[:9], row[9] + 1, *row[10:])
        D.changed[tid] = int(time.time())
        time.sleep(0.004)
    conn.commit()


class Message:
    def __init__(self, content):
        self.id = 9000 + len(pings) + 1
        self.content = content

    async def edit(self, **kwargs):
        self.content = kwargs["content"]

    async def delete(self):
        up.pop(str(self.id), None)


class Channel:
    id = ANNOUNCE

    async def send(self, content=None, **kwargs):
        message = Message(content)
        pings.append(message)
        up[str(message.id)] = message
        for uid in range(PLAYERS):
            threading.Thread(target=player, args=(str(message.id), 5000 + uid), daemon=True).start()
        return message

    def get_partial_message(self, mid):
        return up.get(str(mid)) or Message("")


class Member:
    id, display_name, mention = HOST, "Anna", "<@111>"


class Guild:
    id, name = GID, "Test server"

    def get_member(self, uid):
        return Member()

    def get_channel(self, cid):
        return Channel() if cid == ANNOUNCE else None


async def nothing(*args, **kwargs):
    return None


async def bell(channel):
    return "🔔"


async def dm(user, **kwargs):
    dms.append(kwargs["embed"].title)


gm._db_get_connection = Conn
gm.cur_gid = lambda: GID
gm.bot.wait_until_ready = gm._send_valor_early_notices = gm._create_game_thread = gm._ensure_player_panels = nothing
gm.post_mod_embed = gm.post_rules_embed = nothing
gm.bot.get_guild = lambda gid: Guild()
gm._announce_bell, gm._dm_user_safe = bell, dm
gm._audit_log = lambda *a, **k: None
gm.MODE_CONFIG["Roleplay"].update(announcement_channel_id=ANNOUNCE)
gm._MYSQL_IO_TIMEOUT = 0.5      # 25 s


def quiet(coroutine):
    out = io.StringIO()
    with contextlib.redirect_stdout(out):
        value = asyncio.run(coroutine)
    return value, out.getvalue()


def slot(sid, **extra):
    return {"slot_id": sid, "guild_id": str(GID), "host_id": HOST, "mode": "Roleplay", "day": "Tuesday", "week": "2026-12-28",
            "game_timestamp": now + 3600, "announce_timestamp": now - 5, **extra}


# --- The evening of 29 December: a game is announced and everybody comes at once ---
async def evening(minutes=7):
    await gm._read_games_fresh()
    gm._set_schedule_cache([slot("a"), *(slot(f"old{i}", announced=True, game_timestamp=now - i) for i in range(280))])
    for _ in range(minutes):
        started = time.monotonic()
        await gm._check_scheduled_announcements_for_guild()
        await asyncio.sleep(max(0.05, 1.2 - (time.monotonic() - started)))


def rush():
    _, log = quiet(evening())
    time.sleep(0.5)
    return log


def main():
    log = rush()
    key = str(pings[0].id)
    check("620 games, a rush of 60 players: one ping", len(pings) == 1 and not dms, (len(pings), log))
    check("... the post has its link", "Reserve Here](<" in up[key].content)
    check("... everybody who came got in", len(D.res.get(key, {})) == PLAYERS, len(D.res.get(key, {})))
    check("... nobody waited longer than a queue of 60", D.longest_wait < 1.0, D.longest_wait)
    check("... no other game was touched", len(D.games) == GAMES + 1 and all(D.games[str(i)][9] == 3 for i in range(1, GAMES + 1)))
    check("... the calendar knows it", D.slots["a"]["announced"] is True and D.slots["a"]["thread_id"] == int(key) and len(D.slots) == 281)

    # --- Only the changed game is written, and the bot can't write them all any more ---
    async def write_all():
        await gm.write_json(gm.GAMES_FILE, gm.get_cached_games_data())
    try:
        quiet(write_all())
        refused = False
    except RuntimeError:
        refused = True
    check("saving every game at once is refused", refused and len(D.games) == GAMES + 1)

    # --- The database is in trouble ---
    async def reading():
        with contextlib.suppress(OSError):
            await gm._read_games_fresh()
    before = len(gm._all_games())
    D.down = "all"
    quiet(reading())
    check("a failed read keeps the games the bot knows", len(gm._all_games()) == before == GAMES + 1, len(gm._all_games()))

    async def add_slot(sid):
        return await gm._save_schedule_slot(slot(sid, announce_timestamp=None))
    try:
        quiet(add_slot("new"))
        told = False
    except OSError:
        told = True
    check("a game that can't be saved to the calendar: its host is told, and it isn't half there", told and len(gm._schedule_cache) == 281)
    gm._set_schedule_cache([slot("b")])
    D.slots, D.down = {"b": slot("b")}, "writes"
    _, log = quiet(gm._check_scheduled_announcements_for_guild())
    check("the mark can't be saved: nothing is announced", len(pings) == 1 and gm._schedule_cache[0]["announced"] is False, log)
    D.down = "all"
    gm._set_schedule_cache([])
    try:
        quiet(add_slot("c"))
    except OSError:
        pass
    D.down = False
    check("a calendar that can't be read isn't emptied", set(D.slots) == {"b"})
    quiet(add_slot("c"))
    check("... and works again with the database", set(D.slots) == {"b", "c"}, set(D.slots))

    # --- A read that hangs: the next ones wait for it instead of starting beside it ---
    D.whole = D.most_whole = 0
    real, slow = gm._fetch_games_mysql, []

    def hangs(*args):
        slow.append(1)
        conn = Conn()
        conn.touches_everything()
        time.sleep(1.5)
        conn.close()
        return real(*args)

    async def six_reads():
        gm._fetch_games_mysql = hangs
        first = await asyncio.gather(gm._read_games_fresh(), return_exceptions=True)
        gm._fetch_games_mysql = real
        rest = await asyncio.gather(*(gm._read_games_fresh() for _ in range(5)), return_exceptions=True)
        return first + rest
    (first, *rest), _ = quiet(six_reads())
    check("a read that hangs times out, the next five wait and work", isinstance(first, TimeoutError)
          and all(isinstance(r, dict) for r in rest), (first, [type(r).__name__ for r in rest]))
    check("... never two at the same time", D.most_whole == 1 and slow == [1], D.most_whole)

    async def still_stuck():
        gm._fetch_games_mysql = hangs
        try:
            await asyncio.gather(gm._read_games_fresh(), return_exceptions=True)
            lock_wait = time.monotonic()
            with contextlib.suppress(TimeoutError):
                await gm._acquire_file_lock(gm.GAMES_FILE, timeout=0.3)
            return time.monotonic() - lock_wait, gm._get_lock(gm.GAMES_FILE).locked()
        finally:
            gm._fetch_games_mysql = real
    (waited, locked), _ = quiet(still_stuck())
    check("one that waits too long gives up and leaves the lock free", 0.25 < waited < 1.0 and not locked, (waited, locked))

    # --- A game saved while all games are being read ---
    async def save_during_reload():
        old = gm._fetch_games_mysql

        def slow_read(*args):
            data = old(*args)
            time.sleep(0.2)
            return data
        gm._fetch_games_mysql = slow_read
        try:
            reload = asyncio.create_task(gm._read_games_fresh())
            await asyncio.sleep(0.15)
            for _ in range(200):
                if gm._games_reloads:
                    break
                await asyncio.sleep(0.01)
            await gm.save_changed_game("8", dict(gm._all_games()["8"], start_timestamp=now + 7200))
            await gm.save_single_game("new", {"mode": "Roleplay", "status": "open", "host_id": HOST})
            still_running = not reload.done()
            await reload
        finally:
            gm._fetch_games_mysql = old
        return still_running
    still_running, _ = quiet(save_during_reload())
    check("a reload doesn't bring back what was saved while it ran", still_running and gm._all_games()["8"]["start_timestamp"] == now + 7200
          and "new" in gm._all_games() and not gm._games_reloads, (still_running, gm._all_games()["8"].get("start_timestamp")))

    # --- Only what may have changed is read again ---
    def reload():
        D.read.clear()
        quiet(gm._read_games_fresh())
        return set(D.read)
    reload()
    recent = {tid for tid, at in D.changed.items() if at >= time.time() - 3600}
    reload()
    old_copy = gm._all_games()["20"]
    check("a reload reads the games that are going on, not the 600 old ones", reload() == recent and len(recent) < 10, (len(D.read), recent))
    check("... and knows all of them, in the database's order", list(gm._all_games()) == sorted(D.games) and gm._all_games()["20"] is old_copy)
    D.games["30"] = (*D.games["30"][:4], "renamed", *D.games["30"][5:])
    D.changed["30"] = now - 80000
    D.res["31"], D.games["31"] = {"N1": 7}, (*D.games["31"][:9], 4, *D.games["31"][10:])
    check("an old game that was changed is read", reload() == recent | {"30", "31"}
          and gm._all_games()["30"]["thread_name"] == "renamed" and gm._all_games()["31"]["reservations"] == {"N1": 7}, D.read)
    del D.games["32"]
    reload()
    check("a deleted game goes", "32" not in gm._all_games() and "32" not in gm._games_known and len(gm._all_games()) == len(D.games))

    async def save_fails():
        game = gm._all_games()["40"]
        game["thread_name"] = "never saved"
        D.down = "writes"
        try:
            with contextlib.suppress(OSError):
                await gm.save_single_game("40", game)
        finally:
            D.down = False
    quiet(save_fails())
    check("a change that couldn't be saved doesn't stay", "40" in reload() and gm._all_games()["40"]["thread_name"] == "g40", gm._all_games()["40"]["thread_name"])
    reload()

    # A correction that stops halfway (the player's stats couldn't be saved): the game never reaches its save.
    for name, take in (("by id", lambda games: games["41"]), ("with get", lambda games: games.get("41")),
                       ("as the pages do", lambda games: gm._find_game_entry(games, "41")[1])):
        take(gm._games_view(gid=GID))["present_ids"] = [1, 2, 3]
        reread = reload()
        check(f"a half-made change to an old game goes with the next reload ({name})",
              "41" in reread and "present_ids" not in gm._all_games()["41"] and reload() == recent, D.read)

    async def taken_during_reload():
        real = gm._fetch_games_mysql

        def slow_read(*args):
            time.sleep(0.05)
            return real(*args)
        gm._fetch_games_mysql = slow_read
        try:
            running = asyncio.create_task(gm._read_games_fresh())
            await asyncio.sleep(0.02)
            gm._games_view(gid=GID)["42"]["present_ids"] = [1]
            await running
            D.down = "all"
            with contextlib.suppress(OSError):
                await gm._read_games_fresh()
        finally:
            gm._fetch_games_mysql, D.down = real, False
    quiet(taken_during_reload())
    check("... also one taken while a reload runs, and after a reload that failed",
          "42" in reload() and "present_ids" not in gm._all_games()["42"])
    gm._games_known = {tid: (*mark[:2], mark[2] - gm._GAMES_REREAD_SEC - 1) for tid, mark in gm._games_known.items()}
    turns = [reload() - recent for _ in range(3)]
    check("every game is read again after half an hour, a few at a time",
          [len(t) for t in turns] == [gm._GAMES_PER_READ] * 3 and not turns[0] & turns[1] and not turns[1] & turns[2], [len(t) for t in turns])
    D.marked, gm._games_marked = False, None
    check("a database that doesn't note changes: every game is read each time", reload() == set(D.games) == reload())
    D.marked, gm._games_marked = True, None
    D.games["32"] = ("32", *D.games["33"][1:])

    # --- The first load failed: one saved game isn't the whole list ---
    async def save_without_cache():
        gm._set_games_cache({})
        await gm.save_single_game("new", {"mode": "Roleplay", "status": "open", "host_id": HOST})
        return len(await gm.read_json(gm.GAMES_FILE))
    seen, _ = quiet(save_without_cache())
    check("after a failed first load one saved game doesn't pass for all of them", seen == GAMES + 2, seen)

    # --- An automatic unlock ---
    said = []

    async def unlock(fails):
        async def say(game, text):
            said.append(text)

        async def upsert_fails(*args, **kwargs):
            raise TimeoutError("timed out")
        gm._post_in_game_thread, gm._web_fetch_member = say, nothing
        gm.schedule_reservation_update = lambda *a, **k: None
        real = gm.save_changed_game
        gm._all_games()["9"].update(status="open", game_started=False, no_thread=True, major_lock_level="Trusted", automated_unlock=True, automated_unlocks={
            "major": {"unlock_timestamp": now - 5, "target_level": "All Users", "applied": False}})
        if fails:
            gm.save_changed_game = upsert_fails
        try:
            await gm._scheduled_nation_unlock_loop_for_guild()
        finally:
            gm.save_changed_game = real
    gm._open_missing_game_threads_for_guild = gm._refresh_game_thread_intros_for_guild = nothing
    _, log = quiet(unlock(True))
    check("an unlock that couldn't be saved isn't announced", not said and "Could not save game 9" in log, (said, log))
    quiet(unlock(False))
    check("... and is, once it is saved", len(said) == 1 and json.loads(D.games["9"][10])["major_lock_level"] == "All Users", said)

    # --- A host edits a game while the calendar can't be saved ---
    told = []

    async def edit_game(announced):
        entry = slot("e", **({"announced": True, "thread_id": 9} if announced else {"announce_timestamp": now + 600}))
        gm._set_schedule_cache([entry])
        gm._all_games()["9"].update(host_id=HOST, start_timestamp=now + 3600)

        async def fields(*args, **kwargs):
            return {"mode": "Roleplay", "game_timestamp": now + 9000}, None

        async def tell(guild, game, thread_id, changes):
            told.append(changes)
            return 1

        async def host(*args):
            return Member()
        gm._web_time_fields = lambda payload, at: ((now + 9000, "Tuesday", "2026-12-28"), None)
        gm._build_web_schedule_fields, gm._dm_reservation_schedule_changes, gm._web_fetch_member = fields, tell, host
        gm._web_resolve_new_host = lambda *args: nothing_twice()
        gm._booking_window_error = lambda *args: None
        gm._member_is_host = gm._member_is_staff = gm._can_host_mode = lambda *args: True
        gm._refresh_announcement_after_edit = gm._save_casino_settings = nothing
        gm.mark_live_post_dirty = lambda *args: None
        return await gm._process_web_schedule_update({"host_id": HOST, "slot_id": "e", "payload": {}})

    async def nothing_twice():
        return None, None
    D.down = "calendar"
    (ok, _, error), log = quiet(edit_game(True))
    check("an announced game is moved, the calendar can't be saved: its players still hear of it", ok and len(told) == 1
          and json.loads(D.games["9"][10])["start_timestamp"] == now + 9000 and gm._calendar_unsaved == {GID}, (ok, error, told, log))
    D.down = False
    quiet(gm._check_scheduled_announcements_for_guild())
    check("... and the calendar follows a minute later", D.slots["e"]["game_timestamp"] == now + 9000 and not gm._calendar_unsaved)
    D.down = "calendar"
    try:
        quiet(edit_game(False))
        refused = False
    except OSError:
        refused = True
    D.down = False
    check("a scheduled game whose change can't be saved stays as it was", refused and gm._schedule_cache[0]["game_timestamp"] == now + 3600)

    # --- Two changes to one game that were read apart ---
    async def confirm_meanwhile():
        mine = dict(gm._all_games()["7"], description="new")
        gm._all_games()["7"] = dict(gm._all_games()["7"], confirmed_ids=[55])
        await gm.save_changed_game("7", mine)
    quiet(confirm_meanwhile())
    saved = json.loads(D.games["7"][10])
    check("a change keeps the confirmations that came in meanwhile", saved["description"] == "new" and saved["confirmed_ids"] == [55], saved)

    print("\n".join(results))
    failed = sum(1 for line in results if line.startswith("FAIL"))
    print(f"\n{len(results) - failed}/{len(results)} passed")
    raise SystemExit(1 if failed else 0)


if __name__ == "__main__":
    main()
