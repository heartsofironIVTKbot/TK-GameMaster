"""Buttons and forms in DMs run for the right server (2026-12-23): the Yes / No
of a game on another server looked for the game on the home server ("This game
no longer exists"). Pressed here through discord.py's own button handling.

Run from the repo root with the bot's packages installed:
  python "GameMaster Bot/tests/dm_buttons.py"
"""
import asyncio
import importlib.util
import os
import types

import discord
from discord.components import _component_factory

BOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(BOT)
HOME, OTHER = 341585283881631744, 1434977277115891725
os.environ["HOME_GUILD_ID"] = str(HOME)  # read when the bot loads
spec = importlib.util.spec_from_file_location("gm", os.path.join(BOT, "bot.py.py"))
gm = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gm)

results = []


def check(name, ok, detail=""):
    results.append(f"{'PASS' if ok else 'FAIL'}  {name}{'  (' + repr(detail) + ')' if detail != '' and not ok else ''}")


PLAYER, PASS_ROLE = 1200000000000000007, 77
HOME_GAME, OTHER_GAME = "1500000000000000001", "1500000000000000002"


class Member:
    def __init__(self, gid):
        self.id, self.gid, self.roles = PLAYER, gid, []

    async def add_roles(self, role, reason=None):
        self.roles.append(role)

    async def remove_roles(self, role, reason=None):
        self.roles.remove(role)


class Guild:
    def __init__(self, gid):
        self.id, self.member = gid, Member(gid)

    def get_member(self, uid):
        return self.member if uid == PLAYER else None

    def get_role(self, rid):
        return f"pass of {self.id}" if rid == PASS_ROLE else None


class Response:
    def __init__(self):
        self.done, self.modal, self.said = False, None, []

    def is_done(self):
        return self.done

    async def defer(self, **kwargs):
        self.done = True

    async def send_message(self, content=None, **kwargs):
        self.done = True
        self.said.append(content)

    async def send_modal(self, modal):
        self.done, self.modal = True, modal


def press(custom_id, guild_id=None):
    """One click on a button with this id, in a DM or in a server."""
    row = _component_factory({"type": 1, "components": [{"type": 2, "style": 3, "label": "x", "custom_id": custom_id}]})
    response = Response()
    interaction = types.SimpleNamespace(
        data={"custom_id": custom_id, "component_type": 2}, guild_id=guild_id, guild=None, response=response,
        user=types.SimpleNamespace(id=PLAYER), type=discord.InteractionType.component,
        message=types.SimpleNamespace(id=5, components=[row], flags=types.SimpleNamespace(components_v2=False)),
    )

    async def followup(content=None, **kwargs):
        response.said.append(content)
    interaction.followup = types.SimpleNamespace(send=followup)
    return interaction


async def click(store, custom_id, guild_id=None):
    interaction = press(custom_id, guild_id)
    store.dispatch_view(2, custom_id, interaction)
    while tasks:
        await tasks.pop()
    return interaction.response


async def submit(modal):
    """The form's own submit from a DM: no server, only the form's random id."""
    response = Response()
    interaction = types.SimpleNamespace(data={"custom_id": modal.custom_id}, guild_id=None, guild=None, response=response,
                                        user=types.SimpleNamespace(id=PLAYER), message=None)

    async def followup(content=None, **kwargs):
        response.said.append(content)
    interaction.followup = types.SimpleNamespace(send=followup)
    await asyncio.create_task(modal._scheduled_task(interaction, [], {}))  # its own task, as in discord.py
    return response


async def nothing(*args, **kwargs):
    return None


tasks, saved, guilds = [], [], {}


async def save(key, game, rewrite_reservations=False):
    saved.append((gm.cur_gid(), key))


gm.bot.get_guild = lambda gid: guilds.setdefault(gid, Guild(gid))
gm.save_single_game = save
gm._disable_participation_buttons = nothing
gm.record_attendance_event = lambda *a, **k: None
gm.schedule_participation_tracker_update = lambda *a, **k: None


def fresh():
    saved.clear()
    guilds.clear()
    game = {"mode": "Roleplay", "status": "announced", "game_started": True, "logging_mode": "Casual", "temp_gamer_pass_role": PASS_ROLE,
            "reservation_vc_map": {}}
    gm._set_games_cache({
        HOME_GAME: {**game, "guild_id": str(HOME), "reservations": {"Mexico": PLAYER}},
        OTHER_GAME: {**game, "guild_id": str(OTHER), "reservations": {"Argentina": PLAYER}},
    })


async def run():
    store = discord.ui.view.ViewStore(None)
    store.add_task = tasks.append
    classes = [
        cls for cls in vars(gm).values()
        if isinstance(cls, type) and issubclass(cls, discord.ui.DynamicItem) and cls not in (discord.ui.DynamicItem, gm.ModReviewButton)
    ]
    store.add_dynamic_items(*classes)

    for where, gid, game, nation in (("another server", OTHER, OTHER_GAME, "Argentina"), ("the home server", HOME, HOME_GAME, "Mexico")):
        fresh()
        answer = await click(store, f"gpass:yes:{game}")
        record = gm._all_games()[game]
        check(f"Yes in the DM of a game on {where} is recorded", record.get("confirmed_ids") == [PLAYER] and saved == [(gid, game)], (answer.said, saved))
        check("... with the Gamer Pass of that server only", gm.bot.get_guild(gid).member.roles == [f"pass of {gid}"] and len(guilds) == 1, guilds)
        check("... and the player hears so", f"confirmed for **{nation}**" in str(answer.said), answer.said)

        fresh()
        answer = await click(store, f"gpass:no:{game}")
        check(f"No on {where} opens the form", isinstance(answer.modal, gm.ParticipationDeclineModal), answer.said)
        if answer.modal:
            answer.modal.reason._value = "sick"
            sent = await submit(answer.modal)
            record = gm._all_games()[game]
            check("... and sending it is recorded there", record.get("dropped_out") == [PLAYER] and record["drop_reasons"] == {str(PLAYER): "sick"}
                  and saved and saved[0] == (gid, game), (sent.said, saved))

    fresh()
    answer = await click(store, "gpass:yes:1599999999999999999")
    check("a game that is really gone still says so", answer.said == ["❌ This game no longer exists."], answer.said)

    # Every restart-proof button, whatever it does: its server while it runs.
    seen = []

    async def note(self, interaction):
        seen.append(gm.cur_gid())
    ids = {
        "ParticipationButton": "gpass:yes:{game}", "VipHostPresenceButton": "viphost:{game}:1", "HotJoinButton": "hotjoin:approve:{game}:1",
        "CrashReportButton": "crash_report:panel:{game}", "GameFeedbackButton": "feedback:rate:{game}:5",
        "ModerationFeedbackButton": "modfb:ack{suffix}", "ValorTrustedChoiceButton": "valortr:rp:1{suffix}",
        "ValorTrustedDecisionButton": "valortrdec:ok:rp:1", "VipNoticeButton": "vipn:remove:" + "a" * 32,
        "VipNotMeButton": "vipnotme:" + "a" * 32 + "{suffix}", "HostPanelReopenButton": "host_reopen:" + "a" * 32,
        "GameRatingButton": "gmrate:{gid}:{game}:5", "CoopRequestButton": "gmcoop:{gid}:accept:{game}:1", "FillerRequestButton": "gmfill:{gid}:accept:{game}:1",
    }
    in_servers_only = {"ValorTrustedDecisionButton", "VipNoticeButton", "HostPanelReopenButton"}
    fresh()
    for cls in classes:
        cls.callback = note
        template = ids.get(cls.__name__) or ("crash_report:panel:{game}" if "crash" in cls.__discord_ui_compiled_template__.pattern else None)
        check(f"{cls.__name__} is covered here", bool(template))
        if not template:
            continue
        for gid, game in ((OTHER, OTHER_GAME), (HOME, HOME_GAME)):
            cid = template.format(gid=gid, game=game, suffix="" if gid == HOME else f":g{gid}")
            for spot in ([gid] if cls.__name__ in in_servers_only else [gid, None]):
                seen.clear()
                await click(store, cid, spot)
                check(f"{cls.__name__} in {'a DM' if spot is None else 'its server'}, {'home' if gid == HOME else 'another server'}", seen == [gid], seen)

    # A plain button (random id) in a DM: the server its view was made for.
    class Plain(discord.ui.View):
        @discord.ui.button(label="x")
        async def x(self, interaction, button):
            seen.append(gm.cur_gid())
    for gid in (OTHER, HOME):
        with gm.guild_scope(gid):
            view = Plain()
        seen.clear()
        await asyncio.create_task(view._scheduled_task(view.children[0], press(view.children[0].custom_id)))
        check(f"a plain DM button made for {'home' if gid == HOME else 'another server'}", seen == [gid], seen)
    with gm.guild_scope(HOME):
        view = Plain()
    seen.clear()
    await asyncio.create_task(view._scheduled_task(view.children[0], press(view.children[0].custom_id, OTHER)))
    check("pressed in a server, that server counts", seen == [OTHER], seen)
    check("nothing leaks out of a click", gm.cur_gid() == HOME, gm.cur_gid())


asyncio.run(run())
print("\n".join(results))
failed = sum(1 for line in results if line.startswith("FAIL"))
print(f"\n{len(results) - failed}/{len(results)} passed")
raise SystemExit(1 if failed else 0)
