# Architecture

Battle Projector is a static site: plain HTML, CSS and JavaScript, no build step and no dependencies to install.
Any web server (GitHub Pages, your own hosting) can serve it as it is.

## Folders

| Path | Concern |
| --- | --- |
| `index.html` | Page markup only |
| `css/projector.css` | All styling |
| `js/` | Viewer scripts, one concern per file (below) |
| `games/` | One JSON file per game, plus `index.json` listing them ([format](game-format.md)) |
| `photos/<game id>/` | That game's table photos, already straightened onto the board |
| `tools/` | Node scripts for maintenance (no dependencies) |
| `docs/` | This page and the file format |

## Scripts

The scripts are classic `<script>` tags that share top-level names, so **order matters**: each file may use
anything defined by the files above it at load time, and anything at all once the page is running.

| Order | File | Concern |
| --- | --- | --- |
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
- Every file starts with a comment saying what it is for.
- Anything that reads or writes game files goes through `js/format.js`, so the browser and the tools agree.
- Before pushing game files: `node tools/validate.js`.
