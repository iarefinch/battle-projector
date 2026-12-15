# Game file format (`battle-replay`, version 2)

One game is one JSON file in `games/`, named `<meta.id>.json`, with its photos in `photos/<meta.id>/`.
Everything that records, replays, simulates or comments on a game reads and writes this file.

The rules in code live in [`js/format.js`](../js/format.js) (`migrate` and `validate`); keep this page and that file in step.
Check all games with `node tools/validate.js`.

Units of measure: positions and sizes are **inches** on the board, with `(0, 0)` at the top-left corner of the board as
seen in the photos, `x` to the right and `y` down. Sides are always `"a"` and `"b"`; `a` is usually the person filing the report.

## Top level

| Key | Type | Required | Meaning |
| --- | --- | --- | --- |
| `format` | `"battle-replay"` | yes | Identifies the file |
| `version` | `2` | yes | Format version; older files are upgraded on load |
| `meta` | object | yes | Title, date, mission, result ([meta](#meta)) |
| `sides` | object | yes | `a` and `b`: who played what ([sides](#sides)) |
| `board` | object | yes | Size, deployment zones, objectives, terrain ([board](#board)) |
| `units` | array | yes | Every unit in the game, with its starting state ([units](#units)) |
| `frames` | array | yes | The game, one frame per phase or step ([frames](#frames)) |
| `rounds` | array | no | Score per round, split into primary and secondary ([rounds](#rounds)) |
| `damage` | array | no | `{ by, t, w }` damage records (dealt by, to, wounds), used only when events carry no `dmg` |

## meta

| Key | Type | Meaning |
| --- | --- | --- |
| `id` | string | Lowercase id, letters, digits and dashes; equals the file name. Example: `2026-12-07-death-guard-vs-emperors-children` |
| `title` | string | Example: `Death Guard vs Emperor's Children` |
| `date` | `YYYY-MM-DD` | Day played |
| `system` | string | Example: `Warhammer 40,000 (11th edition)` |
| `mission` | string | Primary mission(s), as shown in the subtitle |
| `deployment` | string | Deployment map, e.g. `Crucible of Battle` |
| `layout` | string | Terrain layout name, or `as played` |
| `source` | string | How the file was made and how accurate it is |
| `result` | object | `{ winner: "a" \| "b" \| "draw", score: [a, b], note }` |
| `first` | `"a"` \| `"b"` | Optional: who took the first turn |
| `deployed_first` | `"a"` \| `"b"` | Optional: who deployed first |

## sides

`sides.a` and `sides.b` each hold:

| Key | Type | Meaning |
| --- | --- | --- |
| `player` | string | Name shown for that side |
| `faction` | string | Required. Example: `Death Guard` |
| `detachment` | string | Example: `Virulent Vectorium` |
| `color` | hex string | Side colour in the viewer |
| `secondaries` | string[] | Secondary missions drawn or chosen |
| `list` | object | The army list played, as read from an export ([army list format](army-list-format.md)), with the points paid on the day |
| `snapshot` | object | Optional: the rules as they were for this game, so a replay doesn't change when GW updates points or rules. `{ taken, note?, datasheets: [datasheet…], army: { name, armyRules, detachments }, rules: [rule…] }`: copies of the datasheets the list uses, the army rules and chosen detachment (with its enhancements), and the weapon and unit rule summaries they mention. Added by `node tools/snapshot.js`, and when a game is saved or downloaded from the replay page or opened from the simulator ([js/game-snapshot.js](../js/game-snapshot.js)) |

A snapshot taken after a points or rules update can be corrected by hand to the values of the day, with a `note`
saying so (the 7 Dec 2026 game was played before the 9 Dec balance update).

Why snapshots: the board, moves and dice in `frames` are a record and never change, but anything shown from
the datasheet library (stats, weapons, points, what an ability does) would otherwise be today's version. The
replay's unit card reads datasheets only from the snapshot; a game without one says no datasheets were saved
with it.

## board

| Key | Type | Meaning |
| --- | --- | --- |
| `w`, `h` | number | Board size in inches (usually 60 × 44) |
| `zones` | object | `{ a: [[x,y]…], b: [[x,y]…] }` deployment zone polygons |
| `objectives` | array | `{ x, y, name }`; the index is used by `frames[].obj` |
| `terrain` | array | `{ poly: [[x,y]…], kind: "ruin" \| "wall" \| "light", h, label }`; `h` is height in inches |
| `solid` | array | Polygons that block line of sight (ruin walls) |
| `image` | object | Optional background `{ src }` used when no frame has a photo |

## units

One entry per unit, in its starting state. A unit is what moves on the board as one token, so a leader and the
unit they joined are one entry here, linked to both of their army list entries through `list`.
Link them with `node tools/link-lists.js games/<id>.json --write`, or by attaching a list in the viewer.

| Key | Type | Meaning |
| --- | --- | --- |
| `id` | string | Short unique id used everywhere else, e.g. `LOC` |
| `name` | string | Full name, e.g. `Lord of Contagion + 6 Deathshroud` |
| `label` | string | Text on the token (up to about 5 characters) |
| `side` | `"a"` \| `"b"` | Owner |
| `w` | number | Starting wounds, whole unit |
| `m` | number | Starting models |
| `pts` | number | Points cost |
| `r` | number | Token radius in inches (footprint of the unit) |
| `list` | number[] | Optional link to the army list: indexes into `sides.<side>.list.units` of the entries fielded as this unit, e.g. `[0, 1]` for Lord of Contagion + Deathshroud Terminators. Each entry is used by one unit at most; the entries' points should add up to `pts` |
| `datasheet` | string | Optional key into the datasheet library, e.g. `death-guard/deathshroud-terminators` |

## frames

The game is a list of frames, in order. Each frame is one phase (or a step such as Scout moves) and holds the
state **at the end** of it; the viewer animates from the previous frame to this one.

| Key | Type | Meaning |
| --- | --- | --- |
| `round` | integer | `0` before the game (deployment), then 1–5 |
| `turn` | `"a"` \| `"b"` \| `""` | Whose turn it is |
| `phase` | string | `Deployment`, `Command`, `Movement`, `Shooting`, `Charge`, `Fight`, `End of turn`, or any label |
| `vp` | `[a, b]` | Total victory points after this frame |
| `obj` | array | Who controls each objective, by index: `"a"`, `"b"` or `""` |
| `units` | object | `{ <unit id>: { x, y, w, m, r } }`: position, wounds and models left, `r: 1` while in reserve |
| `events` | array | What happened in this frame ([events](#events)) |
| `say` | string[] | Commentary lines; when empty the viewer writes its own from the events |
| `image` | string | Photo for this frame, a path such as `photos/<id>/frame-03.jpg`, already straightened onto the board |

A unit missing from `units` is not on the table yet; `w: 0` means destroyed.

### events

Every event has `k` (kind) and usually `u` (the unit doing it).

| `k` | Extra keys | Example |
| --- | --- | --- |
| `move` | `from`, `to` `[x, y]` | `{ "k": "move", "u": "SKR", "from": [40, 15], "to": [33, 18] }` |
| `arrive` | | A unit arriving from reserve |
| `shoot` | `t` target, `dmg` wounds | `{ "k": "shoot", "u": "NM", "t": "TYP", "dmg": 6 }` |
| `charge` | `t`, `roll`, `ok`, `hi` (Heroic Intervention), `from`, `to` | `{ "k": "charge", "u": "INFA", "t": "PX", "roll": 7, "ok": true }` |
| `fight` | `t`, `dmg` | |
| `kill` | `by` | `{ "k": "kill", "u": "PX", "by": "DMN" }` |
| `strat` | `name`, `cp`, `side` | `{ "k": "strat", "u": "TYP", "name": "Disgustingly Resilient", "side": "a" }` |
| `ability` | `name` | A named ability used |
| `explode` | | A vehicle or monster exploding |
| `leave` | | A unit leaving the battlefield |
| `note` | `name` | Free text shown in the commentary |

## rounds

Optional score split per battle round, used by the Report tab. When absent the report falls back to the `vp`
of each round's last frame.

```json
{ "round": 2, "a": { "primary": 8, "secondary": 5 }, "b": { "primary": 10, "secondary": 3 } }
```

## Versions

| Version | Change |
| --- | --- |
| 2 | Added `meta.id` (matches the file name); `sides.*.secondaries` became a list; per-round `scores` pairs became `rounds` with named `primary` and `secondary`; added `sides.*.list` (army list) and `units[].datasheet` |
| 1 | First format, written by the original single-page Projector |

To change the format: bump `VERSION` in `js/format.js`, add a migration step for the old version, update
`validate`, update this page, then run `node tools/validate.js --migrate`.
