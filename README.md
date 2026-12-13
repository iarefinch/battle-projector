# Battle Projector

Replays of our Warhammer 40,000 games: a top-down board with units moving round by round, shots, charges and
fights, a play-by-play feed, table photos, a post-game report and a 3D view.

**Live:** https://iarefinch.github.io/battle-projector/ · [Changelog](https://iarefinch.github.io/battle-projector/changelog.html) · **Roadmap:** kept in the Battle Projector roadmap doc

## Layout

```
index.html          replay viewer (markup only)
changelog.html      what has been built, from data/changelog.json
align.html          straighten a table photo and read unit positions
sim.html            simulator: many games between two lists, odds, watch any game
units.html          edit each army's units: stats, weapons, rules, abilities
rules.html          the universal rules (Lethal Hits, Feel No Pain…), editable
dictionary.html     armies, detachments, stratagems, core stratagems, rules and terms in short reworded form
css/                styling: base.css shared, one file per page
js/                 scripts, one concern per file
data/               changelog, rules catalogue, datasheet library, sample lists
games/              one JSON file per game + index.json
photos/<game id>/   table photos for that game
tools/              maintenance scripts (Node, no dependencies)
tests/              tests and real list exports (node --test tests/*.test.js)
api/                save service for our own hosting (PHP + SQLite): logins, saved games, photos, shared edits
docs/               architecture and the game file format
```

- [docs/server.md](docs/server.md): running on our own hosting: deploy over SSH, accounts, backups
- [docs/content-rules.md](docs/content-rules.md): rules text is always paraphrased; data is typed in by hand
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): how the code is split and loaded
- [docs/game-format.md](docs/game-format.md): the game file format (version 2)
- [docs/army-list-format.md](docs/army-list-format.md): army lists, and how 40k app exports are read
- [docs/datasheet-format.md](docs/datasheet-format.md): the datasheet library (typed in by hand)
- [docs/simulator.md](docs/simulator.md): what the simulator models, and what it doesn't yet
- [docs/dictionary.md](docs/dictionary.md): the dictionary and how entries are written
- [docs/commentator.md](docs/commentator.md): the booth commentators on replays and reports

## Opening a game

`?game=<id>` opens a specific game, e.g. `?game=2026-12-07-death-guard-vs-emperors-children`.
With more than one game, a picker appears under the title.

The page reads files from `games/`, so it must be served by a web server; opening `index.html` straight from disk
won't load the games. Locally: `python3 -m http.server` in this folder, then open http://localhost:8000.

## Adding a game

1. Save it as `games/<id>.json` (see the [format](docs/game-format.md)); `meta.id` must equal `<id>`.
2. Straighten each photo on the [Align photo](https://iarefinch.github.io/battle-projector/align.html) page (tap the four
   mat corners), download it into `photos/<id>/` and point that frame's `image` at it. Tapping units there gives
   their positions in inches for the frame's `units`.
3. Add `{ "id", "title", "date", "file" }` to `games/index.json`.
4. Run `node tools/validate.js`; fix anything it reports.

## Saving edits from the Units and Rules pages

Edits stay in the browser that made them (and the simulator uses them there). To keep them: **Export changes**
on either page, then `node tools/apply-changes.js battle-projector-changes-<date>.json`, check with
`node tools/datasheets.js`, and push.

## Disclaimer

Battle Projector is an unofficial, free, fan-made tool, not affiliated with, endorsed or approved by Games Workshop.
Warhammer 40,000 and all associated names and marks are trademarks of Games Workshop Limited, used without permission;
no challenge to their status is intended. Rules and unit data are typed in by hand and rules are always paraphrased,
never copied (see [content rules](docs/content-rules.md)). Check the official Warhammer 40,000 app or your codex.
