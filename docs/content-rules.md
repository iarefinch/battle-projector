# Content rules

Battle Projector is an unofficial, free, fan-made tool. These rules apply to everything in this repository:
code, data files, game files, commentary, docs and the site. They exist to respect Games Workshop's rights
and to keep the project safe to publish.

## Rules text: always paraphrase

- **Never copy Games Workshop rules text word for word**: not abilities, stratagems, enhancements, detachment
  rules, weapon abilities, mission cards or FAQs. Not even a sentence.
- **Write rules in your own words**, as short as possible, saying what the rule does in play
  (for example: "+1 to wound rolls for attacks against units below half strength"). Use the plain summary,
  not GW's wording rearranged.
- Machine-readable effects (`{ stat, change, applies to }`) are preferred over prose; the prose summary is for people.
- **Names are fine**: unit, weapon, ability, stratagem, detachment and faction names, and keywords, are needed to
  refer to things and are kept as they appear in the official app.
- **Numbers are fine**: characteristics, weapon profiles, points and unit sizes, typed in by hand from a source you own.

## Where data comes from

- Data is **typed in by hand** by players from their own official sources (the Warhammer 40,000 app, codexes),
  then paraphrased as above.
- Don't import, scrape or copy datasets that contain GW's rules text (for example old BattleScribe/BSData files,
  which were taken down by a DMCA notice in November 2026), and don't extract data from GW's apps or websites
  by automated means.
- **Reading a player's own army list** (40k app or New Recruit export, pasted on the Armies page) is fine for names and
  numbers only. The readers in `js/import/` drop all rules text: abilities arrive as a name with an empty summary, to be
  written in our own words. `tests/import.test.js` checks that no description gets through. Exports themselves are never
  committed when they contain rules text.
- Each faction file records where its numbers were checked and against which app data version.

## Pictures and branding

- No Games Workshop artwork, logos, box art, codex scans, screenshots of rules or official fonts on the site
  or in the repository. Screenshots sent to help type in data are used for reference only and never committed.
- Photos of our own painted models and our own tables are fine.
- The site must not look official: no GW branding, and every page carries the fan-made disclaimer
  (`js/site-footer.js`).

## Checking a contribution

Before pushing data or text, ask: could this line be pasted back into the app and read the same? If so, rewrite it.
