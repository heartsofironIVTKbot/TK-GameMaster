"""The Player Panel (2026-12-25): exactly one pinned post in every channel where
games are announced, whatever happens in between (restarts, a deleted or
unpinned panel, a second copy, a failed save, Discord not answering).

Run from the repo root with the bot's packages installed:
  python "GameMaster Bot/tests/player_panel.py"
"""
import asyncio
import importlib.util
import os
import types

import discord

BOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(BOT)
HOME = 341585283881631744
os.environ["HOME_GUILD_ID"] = str(HOME)  # read when the bot loads
spec = importlib.util.spec_from_file_location("gm", os.path.join(BOT, "bot.py.py"))
gm = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gm)

results = []


def check(name, ok, detail=""):
    results.append(f"{'PASS' if ok else 'FAIL'}  {name}{'  (' + repr(detail) + ')' if detail != '' and not ok else ''}")


ME, SOMEONE = types.SimpleNamespace(id=1), types.SimpleNamespace(id=2)
RP, HIST, TFR = 501, 502, 503
_ids = iter(range(9000, 99999))


def gone(kind=discord.NotFound, status=404):
    return kind(types.SimpleNamespace(status=status, reason="no"), "no")


class Message:
    def __init__(self, channel, author, embeds=(), view=None, type_=discord.MessageType.default, silent=False):
        self.id, self.channel, self.author, self.type = next(_ids), channel, author, type_
        self.embeds, self.view, self.silent, self.pinned, self.edits = list(embeds), view, silent, False, 0

    async def delete(self):
        if self not in self.channel.messages:
            raise gone()
        self.channel.messages.remove(self)

    async def edit(self, *, embed, view):
        self.embeds, self.view, self.edits = [embed], view, self.edits + 1

    async def pin(self, reason=None):
        if not self.channel.may_pin:
            raise gone(discord.Forbidden, 403)
        self.pinned = True
        self.channel.messages.append(Message(self.channel, ME, type_=discord.MessageType.pins_add))


class Channel:
    def __init__(self, cid):
        self.id, self.name, self.messages, self.may_pin, self.down = cid, f"channel-{cid}", [], True, False

    async def send(self, *, embed, view, silent):
        self.messages.append(Message(self, ME, [embed], view, silent=silent))
        return self.messages[-1]

    async def fetch_message(self, mid):
        if self.down:
            raise gone(discord.DiscordServerError, 503)
        found = next((m for m in self.messages if m.id == mid), None)
        if found is None:
            raise gone()
        return found

    def get_partial_message(self, mid):
        async def delete():
            await (await self.fetch_message(mid)).delete()
        return types.SimpleNamespace(delete=delete)

    async def pins(self):
        for message in [m for m in self.messages if m.pinned]:
            yield message

    async def history(self, limit, after):
        for message in [m for m in self.messages if m.id > after.id][:limit]:
            yield message

    def panels(self):
        return [m for m in self.messages if m.embeds and m.embeds[0].title == gm.PLAYER_PANEL_TITLE]


saved: dict = {}
save_fails = False


async def read_json(_name):
    return saved


async def write_json(_name, data):
    if save_fails:
        raise RuntimeError("database away")


gm.read_json, gm.write_json = read_json, write_json


async def main():
    global save_fails
    channels = {cid: Channel(cid) for cid in (RP, HIST, TFR)}
    guild = types.SimpleNamespace(id=HOME, name="Test", me=ME, get_channel=channels.get)
    with gm.guild_scope(HOME):
        for mode, cfg in gm.MODE_CONFIG.items():
            cfg["enabled"] = True
            cfg["announcement_channel_id"] = HIST if mode.startswith("Historical") else TFR if mode == "TFR" else RP
        gm.SERVER_FEATURES["player_panel"] = True
    everywhere = lambda: [len(c.panels()) for c in channels.values()]
    run = lambda: gm._ensure_player_panels(guild)

    await run()
    panel = channels[RP].panels()[0]
    check("one panel in every announcement channel, shared ones once", everywhere() == [1, 1, 1], everywhere())
    check("all of them pinned", all(c.panels()[0].pinned for c in channels.values()))
    check("posted without a notification", panel.silent is True)
    check("Discord's 'pinned a message' line is removed", all(len(c.messages) == 1 for c in channels.values()))

    buttons = panel.view.children
    check("three buttons", [b.label for b in buttons] == ["Explore maps", "Scheduled games", "My profile"], [b.label for b in buttons])
    check("they are links, which no restart can break", all(b.style is discord.ButtonStyle.link and b.custom_id is None for b in buttons))
    check("they lead to this server's pages",
          [b.url for b in buttons] == [f"{gm.WEB_SITE_URL}/{page}?guild={HOME}" for page in ("explore", "map", "profile")], [b.url for b in buttons])

    first = {c.id: c.panels()[0].id for c in channels.values()}
    await run()
    await asyncio.gather(run(), run(), run())
    check("restarts and checks at the same moment post nothing new", {c.id: c.panels()[0].id for c in channels.values()} == first and everywhere() == [1, 1, 1], everywhere())

    await panel.delete()
    await run()
    check("a deleted panel comes back, pinned", everywhere() == [1, 1, 1] and channels[RP].panels()[0].pinned, everywhere())
    channels[RP].panels()[0].pinned = False
    await run()
    check("an unpinned one is pinned again", channels[RP].panels()[0].pinned and everywhere() == [1, 1, 1])

    copy = Message(channels[HIST], ME, [gm._player_panel_embed()])
    copy.pinned = True
    other = Message(channels[HIST], SOMEONE, [gm._player_panel_embed()])
    other.pinned = True
    announcement = Message(channels[HIST], ME)
    announcement.pinned = True
    channels[HIST].messages += [copy, other, announcement]
    await run()
    check("a second copy is removed, the saved one stays", copy not in channels[HIST].messages and channels[HIST].panels()[0].id == first[HIST])
    check("other people's and other pinned posts stay", other in channels[HIST].messages and announcement in channels[HIST].messages)
    await other.delete()

    saved.clear()
    before = {c.id: c.panels()[0].id for c in channels.values()}
    await run()
    check("lost its notes: finds its pinned panels again", {c.id: c.panels()[0].id for c in channels.values()} == before and everywhere() == [1, 1, 1], everywhere())

    channels[RP].down = True
    await run()
    check("Discord not answering: no second one", len(channels[RP].panels()) == 1)
    channels[RP].down = False

    old = channels[RP].panels()[0]
    saved[gm.PLAYER_PANELS_KEY] = {**saved[gm.PLAYER_PANELS_KEY], str(RP): {"message_id": old.id, "version": 0}}
    edits = old.edits
    await run()
    check("a new version changes the same post", old.edits == edits + 1 and channels[RP].panels() == [old])

    with gm.guild_scope(HOME):
        gm.MODE_CONFIG["TFR"]["announcement_channel_id"] = RP
    await run()
    check("a channel no longer used loses its panel", everywhere() == [1, 1, 0], everywhere())
    with gm.guild_scope(HOME):
        gm.MODE_CONFIG["TFR"]["announcement_channel_id"] = TFR
    channels[TFR].may_pin = False
    await run()
    await run()
    check("without the right to pin: still one", everywhere() == [1, 1, 1], everywhere())

    with gm.guild_scope(HOME):
        gm.SERVER_FEATURES["player_panel"] = False
    await run()
    check("switched off: all removed", everywhere() == [0, 0, 0] and saved[gm.PLAYER_PANELS_KEY] == {}, everywhere())

    # The save fails once and pinning isn't allowed: the post can't be found again later.
    with gm.guild_scope(HOME):
        gm.SERVER_FEATURES["player_panel"] = True
    save_fails = True
    kept = dict(saved)
    try:
        await run()
    except RuntimeError:
        pass
    save_fails = False
    saved.clear()
    saved.update(kept)
    await run()
    check("a failed save doesn't end in two", everywhere() == [1, 1, 1], everywhere())

    normal = gm._normalize_guild_settings({"features": {}})["features"]["player_panel"]
    off = gm._normalize_guild_settings({"features": {"player_panel": False}})["features"]["player_panel"]
    check("on for a server saved before the switch, off when switched off", normal is True and off is False, (normal, off))


asyncio.run(main())
for line in results:
    print(line)
passed = sum(line.startswith("PASS") for line in results)
print(f"{passed}/{len(results)} passed")
raise SystemExit(0 if passed == len(results) else 1)
