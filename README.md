# Battle Projector

Replays of our Warhammer 40,000 games: a top-down board with units moving round by round, shots, charges and fights, a play-by-play feed, table photos and a 3D view.

**Live:** https://iarefinch.github.io/battle-projector/

## How it's organised

```
index.html            the viewer (built once, shared by every game)
games/index.json      the list of games
games/<id>.json       one file per game: board, units, round-by-round frames
photos/<id>/          table photos for that game
```

Open a specific game with `?game=<id>`, for example
`?game=2026-12-07-death-guard-vs-emperors-children`.
With more than one game, a picker appears under the title.

## Adding a game

1. Add `games/<date>-<name>.json` (format `battle-replay`, version 1).
2. Put its photos in `photos/<same id>/` and point each frame's `image` at them.
3. Add an entry to `games/index.json`.

The page reads files from the `games` folder, so it has to be served by a web
server (GitHub Pages or any host). Opening `index.html` straight from disk won't load the games.
