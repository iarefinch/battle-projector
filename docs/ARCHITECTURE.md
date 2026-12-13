# Architecture

Battle Projector is a static site: plain HTML, CSS and JavaScript, no build step and no dependencies to install.
Any web server (GitHub Pages, your own hosting) can serve it as it is. On our own hosting a small PHP save service
(`api/`, [server](server.md)) adds logins and saving for everyone; without it the pages fall back to the browser.

## Folders

| Path | Concern |
| --- | --- |
| `index.html` | Replay viewer: page markup only |
| `changelog.html` | Changelog page, rendered from `data/changelog.json` |
| `align.html` | Photo alignment: straighten a table photo from its mat corners, read unit positions |
| `sim.html` | Simulator: run many games between two lists, see the odds, watch any game ([simulator](simulator.md)) |
| `armies.html` | Armies: each army's rules, detachments (enhancements, stratagems) and unit datasheets; edit units, add armies |
| `rules.html` | Rules: weapon and unit rules (edit and add), core stratagems, terms; search across everything |
| `units.html` | Redirects to Armies (old links) |
| `js/sim/` | Simulator modules (no DOM; browser, worker and Node) |
| `data/armies/` | One folder per army: `army.json` (army rules, detachments) + unit datasheets ([format](datasheet-format.md), [rules data](rules-data.md)) |
| `data/rules/` | Game-wide rules: weapon and unit rules (`rules.json`), core stratagems, terms ([rules data](rules-data.md)) |
| `api/` | Save service (PHP + SQLite): `session.php`, `games.php`, `photos.php`, `changes.php`, `export.php`; libraries in `api/lib/` (config, db, http, auth, validate); accounts via `api/bin/users.php` |
| `data/samples/` | Sample army lists (fictional test factions) |
| `css/base.css` | Shared by every page: colour tokens, type, layout wrapper, form controls |
| `css/site-nav.css` | The link bar at the top of every page |
| `css/projector.css` | Replay viewer styling |
| `css/changelog.css` | Changelog page styling |
| `css/align.css` | Photo alignment page styling |
| `css/sim.css` | Simulator page styling (chart colours validated for colour-blind readers) |
| `css/editor.css` | Shared by the Units and Rules pages: forms, chips, tags, the unsaved-changes bar |
| `css/units-page.css`, `css/rules-page.css` | Those pages' own layout |
| `js/` | Scripts, one concern per file (below) |
| `data/changelog.json` | What has been built, newest first |
| `games/` | One JSON file per game, plus `index.json` listing them ([format](game-format.md)) |
| `photos/<game id>/` | That game's table photos, already straightened onto the board |
| `tools/` | Node scripts: `validate.js` (games), `datasheets.js` (library check and index), `parse-list.js` (army lists), `link-lists.js` (unit ↔ list links), `sim.js` (simulator), `apply-changes.js` (write exported edits); no dependencies |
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

### Talking to the save service

| File | Concern |
| --- | --- |
| `js/api.js` | All requests to `api/`; detects whether the service is there |
| `js/site-account.js` (+ `css/site-account.css`) | Log in / account menu in the link bar, on every page |
| `js/store.js` | Where Units/Rules edits go: the server when logged in, else this browser |
| `js/game-index.js` | Repo games plus saved games, for the viewer, Simulator and Align pages |
| `js/server-panel.js` | "Saved games" panel on the viewer's Import / export tab |

### Editing data in the browser

| File | Concern |
| --- | --- |
| `js/rules.js` | Reads and writes rule text against the catalogue (no DOM; also Node) |
| `js/datasheet-check.js` | Checks for datasheets, factions and the catalogue (no DOM; also used by `tools/armies.js`) |
| `js/drafts.js` | Unsaved changes kept in this browser, by repo path; exports the changes bundle |
| `js/dictionary.js` | Loads every rule (data/rules/ + each army.json) into one searchable book; checks them (also Node) |
| `js/rule-cards.js` | HTML cards for stratagems, enhancements, detachments, terms (Rules and Armies pages) |
| `js/commentator/` | Booth commentary and match report ([commentator.md](commentator.md)) |
| `js/unit-card.js` | Viewer: card for the tapped unit (list entry, enhancement, detachment) |
| `js/library.js` | Loads the library and catalogue: repo files, then shared edits from the server, then this browser's changes (Armies, Rules, Simulator pages) |
| `js/changes-bar.js` | The "unsaved changes · Export · Discard" bar |
| `js/rule-picker.js` | Rule chips with an add control and value prompts |
| `js/unit-editor.js` | The datasheet form |
| `js/armies-page.js`, `js/army-view.js` | Armies page: units tab; army rules and detachments tabs |
| `js/rules-page.js`, `js/rules-reference.js` | Rules page: weapon and unit rules tab; core stratagems, terms and search |

Logged in on our own hosting, edits are saved for everyone on the server; otherwise they stay in the browser until
exported. Either way `tools/apply-changes.js` writes an exported bundle into the repo.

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
- Before pushing: `node --test tests/*.test.js`, `node tools/validate.js`, `node tools/armies.js` and `node tools/rules.js` (GitHub runs all of them on every push, with PHP 8.4 for the save service's tests, then deploys to our hosting).
- Every change that's pushed gets an entry in `data/changelog.json` (date, area, title, items).
- New pages: start from `changelog.html` (base styles, link bar, disclaimer) and add their own CSS and JS file.
- Rules text is always paraphrased, never copied: see [content-rules.md](content-rules.md).
