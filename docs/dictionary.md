# Dictionary

A reference of the game's rules in our own short wording: armies, their detachments, enhancements and
stratagems; the core stratagems; weapon and unit rules; and key terms. It powers the
[Dictionary page](../dictionary.html) and the commentators' rules corner ([commentator.md](commentator.md)).

## Files

| File | What's in it |
| --- | --- |
| `data/dictionary/index.json` | Every 40k faction, and which ones have a file yet |
| `data/dictionary/core-stratagems.json` | The 10 core stratagems everyone can use |
| `data/dictionary/glossary.json` | Key terms: hit rolls, cover, engagement range, battle-shock… |
| `data/dictionary/factions/<id>.json` | One army: army rules, then detachments with rule, enhancements, stratagems |
| `data/rules.json` | Weapon and unit rules (shared with the Rules page and the simulator) |
| `js/dictionary.js` | Loads the files, finds entries by name, searches, and checks the files |
| `tools/dictionary.js` | `node tools/dictionary.js` checks everything (CI runs it); `--notes`, `--index`, `--find` |

Done so far: Death Guard, Emperor's Children, Adeptus Custodes (11th edition faction packs).

## How entries are written

Every effect follows the same shorthand so they read alike:

- **Stratagems:** `name`, `cp`, `type`, `phase`, `turn` (`yours` / `opponent's` / `either`), `when`, `target`,
  `effect`, optional `limits`. Effect first says what changes, e.g. "Attacks against it: -1 Damage."
- **Enhancements:** `name`, `points`, `effect`, optional `restriction` (who can take it).
- **Detachments:** `id` (slug of the name), `name`, `dp` (detachment points), `rule {name, effect}`,
  `enhancements`, `stratagems`, optional `note`.
- Numbers and dice stay exact (`+1 to hit`, `D3 MW`, `6"`); abbreviations: MW mortal wounds, CP, DP, A, S, AP, D.
  Weapon abilities in square brackets: `[Sustained Hits 1]`.
- At most 70 words per effect (the checker enforces it). Short is the point.
- `"check": true` marks an entry whose details were hard to confirm; the page shows a "check" tag.

## Copyright

Nothing is copied from rulebooks, apps or sites. Each entry is our own rewording, cross-checked against several
sources (the official app and core rules, Wahapedia, community references) and recorded in the file's
`source`. No datasets are imported or scraped. See [content-rules.md](content-rules.md).

## Adding an army

1. Write `data/dictionary/factions/<id>.json` by hand (copy the shape of an existing one).
2. `node tools/dictionary.js --index` to list it in the index, then `node tools/dictionary.js --notes`.
