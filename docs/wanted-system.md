# Wanted system

*Planned 2026-12-13. Status: **v1 built** 2026-12-13 (setup switch, stars, the
map, Record a kill, Adjust, Set stars, Reverse); **v2 built** 2026-12-13
(posters, the Great Game top bar and music, Discord posts); **v3 built**
2026-12-13 (the Hall of Fame).* A special game mode
for TommyKay's HOI4 Sunday games, about once a month. Every player has a
public bounty on their head. Killing someone pays commendation points outside
the game, and stars move up and down with every kill, so strong players become
targets and the field balances itself over time. There is nothing inside
the game itself: no mods, no in-game rewards. Everything is on the website.

## The rules

### Stars

A nation's **Wanted rating** = **nation stars** + **the main player's stars** + **1 per co-op**.

| Nation | Nation stars |
|---|---|
| Germany, Soviet Union, U.S.A., United Kingdom, France | 5 |
| Japan, Italy | 4 |
| Strong minors (Casino's `MINORS_STRONG`) | 3 |
| Medium minors (`MINORS_MEDIUM`) | 2 |
| Weak minors (`MINORS_WEAK`) | 1 |

| Player stars | Tier (hosts only) |
|---|---|
| 0 | Newbie |
| 1 | Decent |
| 2 | Good |
| 3 | Pro |
| 4+ | Legendary |

- A player's stars are **one number that moves**: the host sets where it
  starts, and kills and deaths move it from there. There is no upper limit,
  and it never goes below 0.
- **Co-ops** add +1 each to the nation's rating, whatever their own stars.
  At most 2 co-ops, so a normal maximum is 5 + 3 + 2 = **10★**, and more with
  a Legendary main player.
- **Tier names are only shown to hosts.** Players see nation stars and the
  total, so anyone can work out a player's stars by subtracting. That is accepted.
- Nations in none of the Casino groups (fillers, released nations, mod extras)
  default to **1★** (changing it per preset is planned, not built).

### Bounties

- **Bounty = the nation's Wanted rating ÷ 2, rounded down**, in commendation
  points. So 8★ pays 4 and 1★ pays 0. A 1★ kill still moves stars.
- A **kill** is any peace deal where the Wanted nation loses, whether it's
  annexed, puppeted or only loses land. A nation can be killed **more than
  once** in a game, for example by Japan taking Vladivostok and later by
  Germany taking Ukraine and Belarus.
- **The bounty is a total for the whole game, not per kill.** An 8★ Soviet
  Union pays at most 4 commends across all its kills in one game. If Japan
  takes 1, at most 3 are left for Germany. Stars still move on every kill.
  The Wanted rating used is the nation's rating at the game's start.
- **Only enemies collect.** The website can't see in-game factions, so this is
  a rule for the host to apply.
- Commends go to the commend track of the game's category (Roleplay or
  Historical). These games need the Verified role, so Trusted inflation is acceptable.

### Stars after a kill (the website's suggestions, all editable)

- **Killer:** + the victim's player stars. Killing a Pro gives +3, and killing
  a Newbie gives +0, so newbies aren't punished. A Newbie who kills a Pro still
  gains +3.
- **Helpers** (allies who took part): **+1 each**, or +0 if the victim was a
  Newbie. *My default. Change it if you want something else.*
- **Victim:** −1, never below 0.
- **The victim's co-ops:** −1 each, never below 0.
- **Others on the losing side:** −1 each, if the host adds them.

### Winners

There is no separate "winner" button. Winning shows up through the kills that
are recorded. A Pro who keeps winning climbs into Legendary.

## The host flow

Everything is on **player profiles**. It works during a live game and on any
ended game, for as long as needed. The live map only *shows* stars.

### Record a kill (from the killer's profile)

1. **Record a kill**. Pick the game (live or ended), then the victim nation
   from that game's roster. The site shows the victim's rating, for example
   "Soviet Union: 8★ (5 nation + 3 Pro, no co-ops), bounty **4 commends**".
2. **"Did anyone help [Germany]?"** If **Yes**, the host picks Austria, Hungary
   and so on from the roster, and each one gets **its own tab**. A banner stays
   on top: "**Soviet Union: 4 commends this game, 1 paid already, 3 left for
   this kill.** Used: 2 of 3." Reversing an earlier kill gives its commends
   back to what's left.
   - The suggested split gives the killer half, and the helpers share the
     rest, in the order the host lists them. 4 commends with two helpers is 2 / 1 / 1.
   - The form won't confirm more than what's left. Anything extra is a separate
     manual adjustment with its own reason.
3. **"Anyone else on the losing side?"** The victim and its co-ops are filled
   in already (−1 each). If **Yes**, the host adds more losers in tabs, the same way.
4. **Review.** A plain summary lists who gains or loses which commends and
   stars, with every number editable.
5. **Reason** (required, no screenshot needed). For example: "Germany + Austria +
   Hungary forced the Soviet capitulation, Germany led."
6. **Confirm.** Commends are paid and stars change. Everything goes to the audit
   log, a profile history entry is written for each player, and the bot posts
   "**BOUNTY COLLECTED**".

### Other actions

- **Manual adjustment** (any profile, any time): add or remove stars and/or
  commends. A reason is required.
- **Reverse** on any entry writes a counter-entry (with a reason), so the
  history is never deleted.
- **Set starting stars:** on the Database page or profile, with a reason.
  Players without a rating show as **Unrated** to hosts, until they're set.

Who can do this: **any host** on the server, from the Database page, the same
hosts who can give commends there today. Nobody can change their own record or
record a kill they took part in: another host has to.

## What players see

Built in v1:

- **Wanted switch** in the game setup (Calendar → Extras → Wanted). It can't be
  combined with House of Secrets for now. The Review tab shows it.
- **The live map:** every reserved nation's row in the reservations list shows
  its ★ rating (hover: the bounty and what's left).
- **Most Wanted** panel at the top of the map's reservations list: every
  reserved nation, highest rating first, with its player, co-ops and the
  commends left on it. Clicking one shows it on the map. It refreshes every
  30 seconds.

Built in v2:

- **Wanted poster** at the top of a player's record (their own profile, the
  map's player pop-up and the Database record), in Great Game retro-Miami style.
  It appears only once they've been in Wanted:
  - Discord avatar and name (the in-game nickname first, like the rest of the site).
  - The player's current ★ (player stars only, without a tier name).
  - Bounties collected (commends), kills, assists, times killed, kills by
    nation and the last kill. Reversed kills and refused payouts don't count.
- **Great Game look on Wanted maps:** the steel top bar with the neon notch.
  The notch shows the #1 Most Wanted (nation, player, ★ rating, commends left;
  click to show it on the map) and the commends left on the whole board.
  Next to the avatar is the Great Game's 12-track music player. On Wanted maps
  the music stays **off until the viewer turns it on**; their choice is then
  remembered. Phones get the steel band only (the list is in the drawer).
- **Discord posts:** every kill posts "🎯 Bounty collected" (killer, helpers
  and the losing side with their commends and stars, how much of the bounty
  is paid, the reason, a link to the map) and every kill reversal posts
  "↩️ Bounty reversed". While the game runs the post goes in its thread;
  afterwards in the mode's "Live game posts" channel. Mentions show names but
  never ping.

Built in v3:

- **Hall of Fame** at `/wanted` (in the menu under Play as "Wanted", and linked
  from every poster and the map's Most Wanted panel). Public, for the viewer's
  current server, in the Great Game style:
  - **Totals:** Wanted games, kills and commends paid.
  - **Records:** the biggest bounty collected in one kill, the most kills in
    one game, and the longest time at #1 Most Wanted (from replaying every star
    change).
  - **Leaderboards (top 10):** Most Wanted (own stars now), bounty hunters
    (commends collected), most kills, best helpers, most killed.
  - **Wanted games** (the latest 30, cancelled ones left out): the #1 Most
    Wanted at the start, the top bounty hunter, and every kill in order.
  - Clicking any player opens their Wanted poster.
  - Reversed kills and refused payouts never count.

## How it works (technical)

- **The flag.** `wanted: true` travels from the setup form
  (`components/schedule/setup/model.ts`, validated in `lib/scheduleValidation.ts`)
  to the bot, which keeps it on the schedule slot (`_build_web_schedule_fields`)
  and copies it into the announced game's `game_data.wanted`. That is the bot's
  only part. `/api/games` passes it to the map as `wanted`.
- **Tables** (the website creates them on first use, `lib/wanted.ts`):
  - `wanted_stars (guild_id, user_id, stars)`: no row = Unrated.
  - `wanted_ledger`: one row per player per change, with the role (killer /
    helper / victim / coop / loser / manual / set / reversal), Δstars, the stars
    after, Δcommends, the reason, the host, the game, a `kill_id` grouping a
    kill's rows, and `reverses_id` / `reversed_by`.
- **Ratings** use each main player's stars at the game's start: their stars now
  minus every change recorded since `game_started_at`. Co-ops come from the
  roster (`game_reservations`). Nation stars: `lib/wantedTypes.ts`, copied from
  the Casino's groups. Every nation in no group is 1★, and presets can't change
  that yet.
- **The bounty cap** is the sum of `delta_commends` on a nation's rows in that
  game (reversals count back). A kill takes a MySQL `GET_LOCK` per server, so two
  hosts can't both spend the last of a bounty.
- **Commends** are paid by the bot: each payout or take-back is an ordinary
  `moderation` request in `web_schedule_requests` (the same as the Database
  page), so Trusted roles and the Discord moderation log work as usual. The
  ledger row keeps the request id, and the Wanted history shows "waiting for
  the bot", "paid" or the bot's refusal. The bot ties a commend to a game only
  once that game has ended, so payouts during the game go in untied (their
  reason names the game) and tied afterwards. A refused payout doesn't use up
  the bounty, and reversing it takes nothing back.
- **Audit:** every kill, adjustment, star setting and reversal goes into the
  audit log under the new **Wanted** category, with its reason.
- **Discord posts:** after a kill or a kill's reversal the website queues a
  `wanted_post` request (payload: kind, game, victim nation, rating, bounty,
  paid so far, everyone's commends and stars, reason). The bot's
  `_process_web_wanted_post` checks the host, finds the game and posts the
  embed (`AllowedMentions.none()`): the game thread while the game runs and
  the thread is open, else `_live_post_channel_id(game)`, else nothing. The
  website writes the audit row, so the bot doesn't (`_AUDIT_SELF_RECORDED`).
  A post that can't be queued never undoes the kill.
- **API:** `GET /api/wanted/games/<id>` (the board; public like the map, and
  hosts also get players' stars and the roster), `GET /api/wanted/players/<id>`
  (hosts), `GET /api/wanted/posters/<id>[?game=<id>]` (the poster; public;
  that game's server, else the viewer's), `GET /api/wanted/hall` (the Hall of
  Fame; public; the viewer's server; built from the whole ledger and cached
  30 seconds per server) and `POST /api/wanted` with
  `kill` / `adjust` / `set` / `reverse` (hosts).
- **UI:** `components/wanted/` (the Database tab `WantedPanel`, `KillDialog`,
  the map's `MostWantedPanel`, the map header's `WantedTopBar` + `WantedMusic`,
  and `WantedPoster` / `WantedPosterSlot` in `PortfolioBody`). The top bar
  reuses the Great Game styles (`app/greatgame/[slug]/greatgame.css`, all
  scoped to `.gg-*`) through two slots on the site `TopBar` (`skin`,
  `extraRight`); both load only on Wanted maps.
- **Preview mode** (`SCHEDULER_DEMO=1`): two sample Wanted games (the running
  "Roleplay #87" and the ended "Historical #41", from the Games page), and the
  map's "Already Running" lobby. Players have sample stars.

## Deploy

1. Restart the bot (Apollo picks up `bot.py.py` from `main`). Until it runs the
   new code, a Wanted switch saved in the Calendar is dropped and the game is
   announced as a normal one, and (v2) bounty posts fail as an unknown request
   (the kill and its commends still go through).
2. Redeploy the website. The two tables are created the first time they're used.

## Build order

1. **v1 (built):** the setup switch, starting stars, ratings on the map, the
   Most Wanted panel, and **Record a kill** (helpers, losers, cap, reason).
   v1 also includes manual adjustment, Reverse, commend payout and the audit log.
2. **v2 (built):** posters on profiles, the Great Game top bar and music, Discord posts.
3. **v3 (built):** a Hall of Fame across all Wanted games.

## Future

- **Making an announced game Wanted** (from the Games page), for games
  scheduled before the switch existed.
- **Nation stars per preset**, for nations in none of the Casino's groups.
- **Wanted + House of Secrets:** sealed nations with bounties revealed at the start.
- **The Bank (League of Nations):** colony auctions, and later loans. Defaulting
  on a loan would raise a player's stars.

