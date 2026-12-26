# Great Game bets

Players back a team of The Great Game with their points on `/greatgame/bets`. Decided 26 December 2026.

## The rules

- One bet per person, on one team, with one kind of points: Roleplay commends, Historical commends or Merit. From 1 to 10 points, and never more than they have.
- **Win:** commends pay 2×, Merit pays 4×. The bet is part of what comes back (5 commends → 10 back, so 5 more than before).
- **Lose:** the points are gone. A bet over 5 also costs **one warning**, in the mode of the commends (Merit: Roleplay). Someone with 2 warnings gets none, so a bet can never cause the 3-warning game ban.
- Commends falling under 5 cost Trusted in that mode; Merit falling under 25 costs Hearts of Valor and the Trusted that came with it. VIPs and a Hearts of Valor holder's own pick keep Trusted, as everywhere else. The page warns before the bet is placed and asks for a tick.
- Great Game players can only bet on their own team. Someone who joins a team after betting on another one (a stand-in) has that bet called off when the winner is named.
- Game-banned players and people outside TommyKay's server can't bet.
- Kickoff is 27 December 2026, 16:00 CET. Bets stay open for the first hour and close at 17:00 CET. Until then a bet can be changed or taken back.
- Points stay with the player until the winner is named. If hosts took points away in the meantime, only what is left counts, both ways.

## Running it (organizers)

The "For organizers" part at the bottom of the page is visible to the event's organizers and GameMaster's owners, unless they play in the event themselves.

1. Bets close by themselves. "Close bets now" and "Give 30 more minutes" are there if the game starts late or you want to stop sooner.
2. After the game: pick the winner and "Pay out the bets". "No winner" calls every bet off.
3. For two minutes the winner can be taken back. Then the bot pays: first everyone's points, then roles and one DM each. A summary goes to the host log.

Every organizer step is in the audit trail.

## How it is built

| Part | Where |
| --- | --- |
| Rules, and what the page may show | `web/src/lib/greatGame/bets.ts` |
| Tables `gg_bets`, `gg_bet_rounds` | `web/src/lib/greatGame/betStore.ts` (the bot creates the same ones) |
| Requests | `web/src/app/api/greatgame/bets/route.ts` |
| Page | `web/src/components/greatgame/bets/`, `web/src/app/greatgame/bets/` |
| Payout | `GameMaster Bot/bot.py.py`, "GREAT GAME BETS" (checks every 30 seconds) |
| Tests | `web/tests/greatGameBets.test.mjs`, `GameMaster Bot/tests/great_game_bets.py`, both on `web/tests/fixtures/gg-bets.json` |

The website never changes points: the bot keeps its own copy of everyone's record. A bet is marked settled in the same database transaction that changes the points, so a restart in the middle of the payout can't pay anyone twice.

Preview mode (`gg_as` cookie, see `betsDemo.ts`) has a player with Trusted, one with Hearts of Valor, one without points, a banned one, a stranger and a logged-out visitor.
