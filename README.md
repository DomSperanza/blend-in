# Blend In

A party game for 3–12 players, each on their own phone. Everyone sees a topic
card of 16 words, and everyone except one player (the **Imposter**) also sees the
secret word. Players take turns giving one clue each, then vote on who they
think the Imposter is. A caught Imposter gets one guess at the word.

Live at **https://blend.dvssolutionsllc.com**.

## Playing

1. One person taps **Start a room** and shares the 5-letter code (or the Invite link).
2. Everyone joins on their own phone. New players can join between rounds.
3. The host turns card themes on or off, then starts with a random card or picks
   one. The secret word and the Imposter are chosen at random, and the turn
   order is shuffled every round.
4. Every phone starts on a cover screen. Each player taps **Show my word**,
   sees the word (or "you're the Imposter"), and taps **Got it, hide it**.
5. Then it depends on the mode:
   - **Live** (in person): once everyone has checked, every phone shows who
     goes first. Clues, discussion and accusations happen out loud. The host
     taps **Reveal the Imposter** at the end, and can record who won for scores.
   - **Typed** (e.g. video calls): players type one clue each in turn, vote in
     the app, and a caught Imposter guesses the word.

**Secrecy:** the main screen is the same 16 words on every phone, with nothing
highlighted and no role shown, so nobody can tell who the Imposter is by glancing
at a screen. **Peek at my word** shows it for 3 seconds with a countdown, then
hides it. Leaving the app (or locking the phone) hides it at once, so it never
appears in the app switcher.

**Scoring:** Imposter escapes (or the vote ties): Imposter +2. Caught but
guesses the word: Imposter +1. Caught and guesses wrong: everyone else +1.

**Custom cards:** anyone can make a card (a topic plus 8–16 words) from the
home page or the lobby. Cards are saved on that phone and can be added to any
room.

## How it works

- [cards.mjs](cards.mjs): the built-in topic cards (9 themes, 36 cards, all
  original content).
- [game.mjs](game.mjs): the rules, with no I/O: phases, turns, votes, scoring,
  and **each player's private view**. The Imposter's view never contains the
  secret word, and nobody sees who the Imposter is until the vote.
- [server.mjs](server.mjs): Node 22 with no dependencies. Each phone holds its
  own Server-Sent Events stream and receives only its own view. Rooms are kept
  in memory and saved to SQLite (`node:sqlite`), so games survive redeploys.
  Rooms idle for a week are deleted.
- `public/`: plain HTML, CSS and JavaScript modules. No build step.

Players are identified by a secret token stored on their phone. Rejoining with
the same name works only while that player isn't connected, so nobody can take
over someone else's seat mid-game.

## Develop

```bash
make dev    # http://localhost:3000, restarts on changes (data in ./data)
make test   # rules and API tests
```

## Deploy

Pushing to `main` deploys automatically: the home server checks GitHub every
minute and rebuilds. The container joins the shared `edge` network, and its
Traefik labels claim `blend.dvssolutionsllc.com`. The Cloudflare tunnel's
wildcard route already sends every subdomain to Traefik, so no Cloudflare
change is needed (see the server-infra repo).

```bash
git push          # live within about a minute
make deploy       # push and deploy right away
make deploy-log   # recent deploys
make backup       # download a copy of the live database to backups/
```
