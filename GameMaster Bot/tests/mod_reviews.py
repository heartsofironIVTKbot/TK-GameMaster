"""Mod updates that wait for GameMaster's owner (2026-12-25).

The DM and its limits, the two buttons, and the loop that asks the owners and
tells the host. Discord and the database are faked; nothing is connected.

Run from the repo root with the bot's packages installed:
  python "GameMaster Bot/tests/mod_reviews.py"
"""
import asyncio
import contextlib
import importlib.util
import io
import json
import os
import types

BOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(BOT)
for key in ("MYSQL_HOST", "MYSQL_USER", "MYSQL_PASSWORD", "MYSQL_DATABASE", "DISCORD_BOT_TOKEN"):
    os.environ[key] = ""  # loading the bot file must not reach the real database
spec = importlib.util.spec_from_file_location("gm", os.path.join(BOT, "bot.py.py"))
gm = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gm)

results = []


def check(name, ok, detail=""):
    results.append(f"{'PASS' if ok else 'FAIL'}  {name}{'  (' + repr(detail) + ')' if detail != '' and not ok else ''}")


OWNER, SECOND, HOST, SERVER = 1200000000000000001, 1200000000000000002, 1200000000000000003, 1434977277115891725
ID = "ab" * 32


def review(**changes):
    return {
        "review_id": ID, "mod_name": "The Road to 56", "workshop_id": "820260968", "is_new": 0,
        "reasons": json.dumps(["It is much smaller than the copy we have."]), "news": json.dumps(["Siam: 1 more state."]),
        "added_by": str(HOST), "added_by_name": "Host", "guild_id": str(SERVER), "guild_name": "Test server",
        "created_at": 1, "status": "pending", "asked_at": None, "decided_by": None, "decided_at": None, "told_at": None, **changes,
    }


# ————— The DM —————
embed = gm._mod_review_embed(review())
fields = {field.name: field.value for field in embed.fields}
check("the title names the mod", embed.title == "Update waiting for you: The Road to 56", embed.title)
check("who added it, and the Workshop link", "**Host** from **Test server**" in embed.description and "?id=820260968)" in embed.description, embed.description)
check("the reasons and the news", fields == {"Why I'm asking": "• It is much smaller than the copy we have.", "What changed": "• Siam: 1 more state."}, fields)
other = gm._mod_review_embed(review(is_new=1, news=b"[]", workshop_id=None, guild_name=None))
check("a new mod without news, server name or Workshop page", other.title.startswith("New mod waiting for you: ")
      and other.fields[1].value == "Nothing the map shows has changed." and "http" not in other.description, other.to_dict())
check("news that can't be read is not called no news", gm._mod_review_embed(review(news="{")).fields[1].value == "This list could not be read.")

evil = gm._untrusted_line("[ok](https://bad.example) [b](https://bad.example)\n# **x** <@123456789012345678> @everyone \u202e")
check("a host's text can't format, link or mention", "\\[ok\\](https:\u200b//" in evil and " \\[b\\]" in evil and "\\*\\*x" in evil
      and "\\<@\u200b123" in evil and "@everyone" not in evil and "\n" not in evil and "\u202e" not in evil, evil)
check("a long line is cut", len(gm._untrusted_line("a" * 500)) == 200)
worst = gm._mod_review_embed(review(mod_name="*" * 200, added_by_name="_" * 64, guild_name="`" * 100,
                                    reasons=json.dumps(["*" * 400] * 50), news=json.dumps(["://" * 100] * 50)))
check("Discord's limits hold", len(worst.title) <= 256 and all(len(field.value) <= 1024 for field in worst.fields) and len(worst) <= 6000, len(worst))
short = gm._mod_review_embed(review(news=json.dumps([f"Nation {i}" for i in range(40)]))).fields[1].value
check("at most 12 lines, the rest counted", short.count("•") == 12 and short.endswith("…and 28 more"), short)


# ————— The database: one row, and what the statements would do to it —————
row, owners, statements, audits = {}, {OWNER, SECOND}, [], []


def query(sql, params=(), *, fetch=None, commit=False):
    statements.append(sql)
    if "FROM bot_owners WHERE" in sql:
        return {"user_id": params[0]} if int(params[0]) in owners else None
    if "FROM bot_owners" in sql:
        return [{"user_id": str(uid)} for uid in sorted(owners)]
    if sql.startswith("UPDATE mod_update_reviews SET status"):
        assert "AND status = 'pending'" in sql and fetch == "rowcount" and commit
        if row.get("status") != "pending":
            return 0
        row.update(status=params[0], decided_by=params[1], decided_at=params[2])
        return 1
    if sql.startswith("UPDATE mod_update_reviews SET"):
        if params[1:] == (row["review_id"], row["created_at"]):
            row["asked_at" if "asked_at" in sql else "told_at"] = params[0]
        return None
    if "WHERE review_id" in sql:
        return dict(row) if row else None
    if "status = 'pending'" in sql:
        return [dict(row)] if row.get("status") == "pending" and row["asked_at"] is None else []
    if "status IN" in sql:
        return [dict(row)] if row.get("status") in ("approved", "declined") and row["told_at"] is None else []
    assert sql == gm._MOD_REVIEWS_DDL, sql


async def io_now(func, *args, label=""):
    return func(*args)


gm._guild_settings_query_mysql, gm._run_mysql_io = query, io_now
gm.audit_event = lambda category, action, summary, **more: audits.append((gm.cur_gid(), category, action, summary, more["actor_id"]))


# ————— The buttons —————
def press(choice, user):
    done = []

    async def defer(**kwargs):
        done.append("deferred")

    async def edit(**message):
        done.append(message)

    async def followup(text, ephemeral=False):
        done.append((text, ephemeral))
    interaction = types.SimpleNamespace(
        user=types.SimpleNamespace(id=user, display_name=f"User {user % 10}"), edit_original_response=edit,
        response=types.SimpleNamespace(defer=defer, is_done=lambda: True), followup=types.SimpleNamespace(send=followup),
    )
    asyncio.run(gm.ModReviewButton(choice, ID).callback(interaction))
    return done


async def found_after_restart():
    pattern = gm.ModReviewButton.__discord_ui_compiled_template__
    item = await gm.ModReviewButton.from_custom_id(None, None, pattern.fullmatch(f"modreview:decline:{ID}"))
    return item.choice, item.review_id


check("a button is recognised from its id", asyncio.run(found_after_restart()) == ("decline", ID))
row.update(review())
done = press("approve", HOST)
check("only an owner may press", row["status"] == "pending" and done[0] == "deferred" and done[1][1] is True and len(done) == 2 and not audits, done)
done = press("approve", OWNER)
check("an owner approves", row["status"] == "approved" and row["decided_by"] == str(OWNER) and row["decided_at"] > 0, row)
check("the DM says so and loses its buttons", len(done) == 2 and done[1]["view"] is None and done[1]["embed"].title == "Approved: The Road to 56", done)
check("it is in the log of the server that added it", len(audits) == 1 and audits[0][:3] == (SERVER, "maps", "mod_approved") and audits[0][4] == OWNER, audits)
done = press("decline", SECOND)
check("the second owner is too late", row["status"] == "approved" and row["decided_by"] == str(OWNER) and len(audits) == 1
      and done[1]["embed"].title.startswith("Approved") and "already approved" in done[2][0], done)
row.clear()
check("an update that is gone", press("approve", OWNER)[1] == ("This update no longer exists.", True))


# ————— The loop —————
inbox, closed = [], set()


class User:
    def __init__(self, uid):
        self.id = uid

    async def send(self, **message):
        if self.id in closed:
            raise RuntimeError("closed")
        inbox.append((self.id, message))


async def ready():
    return None


gm.bot = types.SimpleNamespace(wait_until_ready=ready, get_user=User)


def run_loop():
    said = io.StringIO()
    with contextlib.redirect_stdout(said):
        asyncio.run(gm.mod_update_review_loop.coro())
    return said.getvalue()


row.update(review())
closed.update((OWNER, SECOND))
statements.clear()
said = run_loop()
check("the table is made before it is read", statements[0] == gm._MOD_REVIEWS_DDL and "SELECT" in statements[1], statements)
check("no owner reached: one warning, still waiting", said.count("\n") == 1 and row["asked_at"] is None, said)
check("the next runs are quiet", run_loop() == "" and gm._mod_reviews_retry_at > 0)
gm._mod_reviews_retry_at = 1.0
check("a later try that fails is quiet too", run_loop() == "" and gm._mod_reviews_retry_at > 1.0)
gm._mod_reviews_retry_at = 1.0
closed.discard(SECOND)
run_loop()
check("one owner reached is enough", [uid for uid, _ in inbox] == [SECOND] and row["asked_at"] and gm._mod_reviews_retry_at == 0, inbox)
buttons = [(button.item.label, button.custom_id) for button in inbox[0][1]["view"].children]
check("the DM has both buttons", buttons == [("Approve", f"modreview:approve:{ID}"), ("Decline", f"modreview:decline:{ID}")], buttons)
run_loop()
check("asked once", len(inbox) == 1)

row.update(asked_at=None)
mark = gm._mark_mod_review_mysql


def broken(*args):
    raise RuntimeError("database is away")


gm._mark_mod_review_mysql = broken
check("a failed write is printed, never raised", "database is away" in run_loop() and len(inbox) == 2)
gm._mark_mod_review_mysql = mark
run_loop()
check("... and doesn't send the DM again", len(inbox) == 2 and row["asked_at"], len(inbox))

# Decided before the write got through, then added again: the website reuses the row.
row.update(asked_at=None)
gm._mark_mod_review_mysql = broken
run_loop()
gm._mark_mod_review_mysql = mark
row.update(created_at=2)
run_loop()
check("the same files added again are a new question", len(inbox) == 4 and row["asked_at"], len(inbox))
old = review(created_at=1)
row.update(told_at=None)
gm._mark_mod_review_mysql(old, "told_at")
check("an old answer doesn't mark the new question", row["told_at"] is None)

inbox.clear()
row.update(status="approved")
run_loop()
check("the host hears it is live", [(uid, message["content"]) for uid, message in inbox]
      == [(HOST, "Your update of The Road to 56 is live for everyone now.")] and row["told_at"], inbox)
row.update(status="declined", told_at=None)
closed.add(HOST)
check("a closed DM is no error and tried once", run_loop() == "" and row["told_at"] and len(inbox) == 1)

print("\n".join(results))
failed = sum(1 for line in results if line.startswith("FAIL"))
print(f"\n{len(results) - failed}/{len(results)} passed")
raise SystemExit(1 if failed else 0)
