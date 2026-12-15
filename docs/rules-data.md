# Rules data

Every rule we use is written down once, in our own short wording, and everything else reads it from there:
the [Rules](../rules.html) and [Armies](../armies.html) pages, the simulator, the replay's unit card and the
commentators' rules corner ([commentator.md](commentator.md)). `js/dictionary.js` loads it all into one
searchable book.

## Where it lives

| File | What's in it | Shown on |
| --- | --- | --- |
| `data/rules/rules.json` | Weapon and unit rules (Lethal Hits, Feel No Pain…): how they're written on datasheets, what they do, a one-line shorthand, whether the simulator applies them | Rules (editable) |
| `data/rules/core-stratagems.json` | The 10 core stratagems everyone can use | Rules |
| `data/rules/glossary.json` | Key terms: hit rolls, cover, engagement range, battle-shock… (never a rule that's already in rules.json) | Rules |
| `data/armies/index.json` | Every 40k army, which have an `army.json` yet, and their unit files | Armies |
| `data/armies/<army>/army.json` | One army: army rules, then detachments with their rule, enhancements and stratagems | Armies |
| `data/armies/<army>/<unit>.json` | Unit datasheets ([format](datasheet-format.md)) | Armies (editable) |

Done so far: Death Guard, Emperor's Children, Adeptus Custodes (11th edition faction packs). Two fictional test
armies have units only.

Checks (GitHub runs both on every push):

- `node tools/rules.js` checks `data/rules/` (`--notes` lists entries to check; `--find "Name"` looks anything up)
- `node tools/armies.js` checks every army and its datasheets (`--index` rebuilds the index)

## How entries are written

Every effect follows the same shorthand so they read alike:

- **Stratagems:** `name`, `cp`, `type`, `phase`, `turn` (`yours` / `opponent's` / `either`), `when`, `target`,
  `effect`, optional `limits`. Effect first says what changes, e.g. "Attacks against it: -1 Damage."
- **Enhancements:** `name`, `points`, `effect`, optional `restriction` (who can take it).
- **Detachments:** `id` (slug of the name), `name`, `dp` (detachment points), `rule {name, effect}`,
  `enhancements`, `stratagems`, optional `note`. Army rules, their options, detachment rules and stratagems can
  carry a `sim` description for the simulator ([simulator](simulator.md#army-effects)); the text is still what people read.
- **Army rules:** `name`, `effect`, optional `options` (e.g. the Plagues, the Ka'tah stances).
- Numbers and dice stay exact (`+1 to hit`, `D3 MW`, `6"`); abbreviations: MW mortal wounds, CP, DP, A, S, AP, D.
  Weapon abilities in square brackets: `[Sustained Hits 1]`.
- At most 70 words per effect (the checks enforce it). Short is the point.
- `"check": true` marks an entry whose details were hard to confirm; the pages show a "check" tag.
- Each thing is written once: a term that is also a weapon or unit rule is refused by the check.

## Copyright

Nothing is copied from rulebooks, apps or sites. Each entry is our own rewording, cross-checked against several
sources (the official app and core rules, Wahapedia, community references) and recorded in the army's `source`.
No datasets are imported or scraped. See [content-rules.md](content-rules.md).

## Adding an army

1. Write `data/armies/<id>/army.json` by hand (copy the shape of an existing one; `id` = the folder name).
2. `node tools/armies.js --index`, then `node tools/armies.js --notes` and `node tools/rules.js`.
3. Units: add them on the Armies page (Units tab) and export, or write the files by hand.
