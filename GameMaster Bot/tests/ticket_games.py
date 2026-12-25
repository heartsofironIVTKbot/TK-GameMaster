"""Tickets: "Which game is this about?" answers at once (2026-12-26).

Discord gives a bot 3 seconds to answer a click. The game buttons loaded every
game from the database first, and players got "GameMaster didn't respond in
time". Discord and the database are faked: here the database never answers.

Run from the repo root with the bot's packages installed:
  python "GameMaster Bot/tests/ticket_games.py"
"""
import asyncio
import importlib.util
import os
import time

BOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(BOT)
spec = importlib.util.spec_from_file_location("gm", os.path.join(BOT, "bot.py.py"))
gm = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gm)

results = []


def check(name, ok, detail=""):
    results.append(f"{'PASS' if ok else 'FAIL'}  {name}{'  (' + repr(detail) + ')' if detail and not ok else ''}")


NOW = time.time()
games = {
    "1": {"mode": "Roleplay", "thread_name": "Older Reservations", "status": "ended", "start_timestamp": NOW - 9 * 86400, "host_id": "77"},
    "2": {"mode": "Roleplay", "thread_name": "Running", "game_started": True, "game_started_at": NOW - 600, "host_id": "78"},
    "3": {"mode": "Roleplay", "thread_name": "Not started", "start_timestamp": NOW + 600},
    "4": {"mode": "Roleplay", "thread_name": "Long ago", "status": "ended", "start_timestamp": NOW - 40 * 86400},
    "5": {"mode": "Historical (Vanilla)", "thread_name": "Historical one", "status": "ended", "start_timestamp": NOW - 86400},
}
held = games


async def never():
    await asyncio.sleep(60)


gm._read_games_fresh = never
gm.get_cached_games_data = lambda: held


class Response:
    def __init__(self):
        self.sent = []

    async def send_message(self, text, *, view=None, ephemeral=False):
        self.sent.append((text, view, ephemeral))


class Interaction:
    def __init__(self):
        self.response = Response()


async def click(label):
    """→ (what was answered, what the ticket went on with), within Discord's 3 seconds."""
    went_on = []

    async def next_step(_interaction, game):
        went_on.append(game)

    view, interaction = gm.TicketGameRouter(next_step), Interaction()
    button = next(item for item in view.children if item.label == label)
    await asyncio.wait_for(button.callback(interaction), 3)
    return interaction.response.sent, went_on


async def main():
    global held
    try:
        sent, went_on = await click("Roleplay game")
        text, view, ephemeral = sent[0]
        names = [option.label for option in view.children[0].options]
        check("the list comes although the database doesn't answer", text == "Pick the game:" and ephemeral and not went_on)
        check("played games of the last 30 days, newest first", names == ["Running", "Older"], names)
        sent, _ = await click("Historical game")
        check("the other branch has its own", [option.label for option in sent[0][1].children[0].options] == ["Historical one"])
        held = {}
        sent, went_on = await click("Roleplay game")
        check("without any game the ticket goes on", sent == [] and went_on == [None], (sent, went_on))
    except asyncio.TimeoutError:
        check("answers within Discord's 3 seconds", False)


asyncio.run(main())
print("\n".join(results))
raise SystemExit(any(line.startswith("FAIL") for line in results))
