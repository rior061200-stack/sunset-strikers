[![make.fun · best-soccer-game-20261207-1600](https://make.fun/badge/best-soccer-game-20261207-1600.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600?utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600)
[![rank](https://make.fun/badge/best-soccer-game-20261207-1600/rior061200-stack/sunset-strikers/rank.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600)
[![reward](https://make.fun/badge/best-soccer-game-20261207-1600/rior061200-stack/sunset-strikers/reward.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600?utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600)

Bounty: https://make.fun/bounty/best-soccer-game-20261207-1600

# Sunset Strikers — 5-a-side soccer

An original 5-a-side soccer game built for the make.fun bounty
**"Make the best soccer game"**
(https://make.fun/bounty/best-soccer-game-20261207-1600).

![Kickoff](screenshots/1-start.jpg)

## The game

You are **Ember FC** (orange), attacking the goal on the right against
**Tide FC** (blue). A full match on a striped pitch with two goals, two
teams of five (goalkeeper + 2 defenders + 2 forwards), a ball with real
physics, a scoreboard and a clock — and a match that can end.

**Match:** 2 minutes. A draw at full time goes to **golden goal** — the
next goal wins. Goals trigger a celebration with confetti; the conceding
team kicks off again.

**Controls:** WASD / arrows to move, hold **Space** to charge a shot
(release to strike — a full charge is powerful but less accurate),
**X** or click to pass, **Shift** to sprint, **P** pause, **M** mute,
**R** restart, **Enter** to kick off.

**The other nine players think:** teammates hold formation, make runs
ahead of the ball and press when you lose it; opponents chase, cut
passing lanes, dribble, pass and shoot; goalkeepers track the ball along
their line, rush loose balls and parry fast shots. The player you control
(auto-switches to the Ember player nearest the ball) is ringed in gold.

**Sound:** everything is synthesized WebAudio — kick thump, referee
whistle, goal cheer. No audio files.

**Tech:** plain HTML + canvas JS. All art is drawn in code — no
copyrighted assets, no external dependencies, no network requests at all
(verified: 2 local requests while playing). Opens straight from disk or
any static server.

## Play it

```sh
# Option A — open the file (no server needed):
#   open game/index.html in desktop Chrome

# Option B — local server (Node 22+):
node serve.ts
#   then open http://localhost:8080
```

## Files

```
.
├── game/
│   ├── index.html     # page + canvas
│   └── game.js        # the whole game: physics, AI, rendering, sound
├── screenshots/       # 4 real renders of this code (title, play, goal, full time)
├── main.ts            # hands game/ + screenshots/ to the judge as /output/dossier.json
├── serve.ts           # tiny static server for local play
└── vendor/
    └── makefun-game.ts  # kit library, unchanged
```

## Screenshot scenes

The screenshots are real renders of `game.js`, staged deterministically
with `?shot=` so the judge sees the same game a player sees:

- `?shot=start` — title screen
- `?shot=play` — Ember forward driving into the box, 1–0, 01:07 left
- `?shot=goal` — GOAL! celebration with confetti
- `?shot=end` — full time, Ember FC win 2–1
