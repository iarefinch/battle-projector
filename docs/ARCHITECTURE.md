# Architecture

Battle Projector is a static site: plain HTML, CSS and JavaScript, no build step and no dependencies to install.
Any web server (GitHub Pages, your own hosting) can serve it as it is.

## Folders

| Path | Concern |
| --- | --- |
| `index.html` | Replay viewer: page markup only |
| `changelog.html` | Changelog page, rendered from `data/changelog.json` |
| `align.html` | Photo alignment: straighten a table photo from its mat corners, read unit positions |
| `sim.html` | Simulator: run many games between two lists, see the odds, watch any game ([simulator](simulator.md)) |
| `js/sim/` | Simulator modules (no DOM; browser, worker and Node) |
| `data/datasheets/` | Datasheet library ([format](datasheet-format.md)) |
| `data/samples/` | Sample army lists (fictional test factions) |
| `css/base.css` | Shared by every page: colour tokens, type, layout wrapper, form controls |
| `css/site-nav.css` | The link bar at the top of every page |
| `css/projector.css` | Replay viewer styling |
| `css/changelog.css` | Changelog page styling |
| `css/align.css` | Photo alignment page styling |
| `css/sim.css` | Simulator page styling (chart colours validated for colour-blind readers) |
| `js/` | Scripts, one concern per file (below) |
| `data/changelog.json` | What has been built, newest first |
| `games/` | One JSON file per game, plus `index.json` listing them ([format](game-format.md)) |
| `photos/<game id>/` | That game's table photos, already straightened onto the board |
| `tools/` | Node scripts: `validate.js` (games), `datasheets.js` (library check and index), `parse-list.js` (army lists), `link-lists.js` (unit ↔ list links), `sim.js` (simulator); no dependencies |
| `tests/` | `node --test tests/*.test.js`; real exports in `tests/fixtures/` |
| `docs/` | This page, the content rules, and the game, army list and datasheet formats, and the simulator |

## Shared across pages

Every page loads `css/base.css`, `css/site-nav.css` and `css/site-footer.css`; has an empty `<nav class="site-nav">`
at the top of `<body>` and an empty `<footer class="site-footer">` at the bottom; and loads `js/site-nav.js` (links)
and `js/site-footer.js` (the fan-made disclaimer). Change links or the disclaimer in those two files only.

`changelog.html` uses `js/changelog.js` and `css/changelog.css`; `align.html` uses `js/homography.js` (perspective maths,
no DOM, tested) and `js/align.js`; `sim.html` uses `js/sim/*` (see [simulator](simulator.md)), `js/sim-page.js` and
`js/sim-results.js`. None of them use the viewer's scripts. A simulated game reaches the viewer through
localStorage (`index.html?sim=1`, read by `js/games.js`).

## Viewer scripts

The viewer's scripts are classic `<script>` tags that share top-level names, so **order matters**: each file may use
anything defined by the files above it at load time, and anything at all once the page is running.

| Order | File | Concern |
| --- | --- | --- |
| 0 | `site-nav.js` | Link bar (independent of the rest) |
| 1 | `format.js` | File format: version, `migrate`, `validate`. Also used by Node tools |
| 2 | `core.js` | Small helpers (`$`, `esc`, `clone`) and the shared state (`G`, `U`, `fi`, `p`, `view`…) |
| 3 | `model.js` | `normalize` (migrate + defaults) and `load` |
| 4 | `commentary.js` | Automatic commentary from events |
| 5 | `board.js` | 2D drawing: board, units, effects, scoreboard, feed, rosters |
| 6 | `playback.js` | Animation loop and frame navigation |
| 7 | `controls.js` | Buttons, scrubber, tab switching |
| 8 | `map-interaction.js` | Selecting and dragging units on the map |
| 9 | `builder.js` | Builder tab |
| 10 | `report.js` | Report tab |
| 11 | `data-io.js` | Import / export tab and local drafts |
| 11a | `list-gwapp.js` | Reads 40k app list exports. No DOM; also used by Node tools and tests |
| 11b | `list-link.js` | Links game units to army list entries. No DOM; also used by Node tools and tests |
| 11c | `list-panel.js` | Army lists panel on the Import / export tab |
| 12 | `view3d.js` | 3D view (loads three.js from cdnjs on first use) |
| 13 | `games.js` | Reads `games/index.json`, opens games, `?game=` links |
| 14 | `boot.js` | Starts the page |

Shared state lives in `core.js` and is changed through `load`, `go` and `setView`; drawing functions only read it.

## Data flow

```
games/index.json ──► games.js ──► games/<id>.json ──► model.normalize (format.migrate + defaults) ──► G
                                                                                                    │
                     board.js / view3d.js / report.js / builder.js ◄───────── render on each tick ──┘
```

## Conventions

- New features get their own file; a file that grows past one concern gets split.
- Code is formatted with Prettier using `.prettierrc.json` (`prettier --write js tests tools css`).
- Every function has a short comment saying what it does; non-obvious steps get a line of why.
- Every file starts with a comment saying what it is for.
- Anything that reads or writes game files goes through `js/format.js`, so the browser and the tools agree.
- Readers that don't touch the page (`format.js`, `list-gwapp.js`, `list-link.js`) work in both the browser and Node, and have tests.
- Before pushing: `node --test tests/*.test.js`, `node tools/validate.js` and `node tools/datasheets.js` (GitHub runs all three on every push).
- Every change that's pushed gets an entry in `data/changelog.json` (date, area, title, items).
- New pages: start from `changelog.html` (base styles, link bar, disclaimer) and add their own CSS and JS file.
- Rules text is always paraphrased, never copied: see [content-rules.md](content-rules.md).
