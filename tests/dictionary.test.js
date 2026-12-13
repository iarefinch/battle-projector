'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const Dictionary = require('../js/dictionary.js');

const DATA = path.join(__dirname, '..', 'data');
const getJson = async p => JSON.parse(fs.readFileSync(path.join(DATA, p.replace(/^data\//, '')), 'utf8'));

test('dictionary: files pass the checker', async () => {
  const book = await Dictionary.load(getJson);
  const { errors } = Dictionary.check(book.parts);
  assert.deepEqual(errors, []);
  assert.equal(book.parts.core.stratagems.length, 10);
});

test('dictionary: finds stratagems by name, preferring the right faction', async () => {
  const book = await Dictionary.load(getJson);
  const dr = book.find('Disgustingly Resilient', { faction: 'Death Guard' });
  assert.equal(dr.kind, 'stratagem');
  assert.equal(dr.cp, 2);
  assert.equal(book.find('crushing impact').kind, 'core-stratagem');
  // Same-named stratagem in two Custodes detachments: the given detachment wins.
  const sf = book.find('Superhuman Focus', { faction: 'adeptus-custodes', detachment: "Emperor's Chosen" });
  assert.equal(sf.detachment, "Emperor's Chosen");
  // Another faction's entry isn't offered.
  assert.equal(book.find("Martial Ka'tah", { faction: 'death-guard' }), null);
  assert.ok(book.find("Martial Ka'tah", { faction: 'Adeptus Custodes' }));
  // Extra words after a known name still match.
  assert.equal(book.find('Heavy (moved 2")').kind, 'rule');
});

test('dictionary: search and detachment lookup', async () => {
  const book = await Dictionary.load(getJson, 'data/', ['death-guard']);
  assert.ok(book.search('plague').length > 3);
  assert.equal(book.detachment('Death Guard', 'virulent vectorium').rule.name, 'Worldblight');
  assert.equal(book.faction("Emperor's Children"), null, 'only the asked faction is loaded');
});

test('dictionary: checker catches long text and bad CP', () => {
  const bad = {
    index: { factions: [] },
    core: { stratagems: [{ name: 'X', cp: 9, phase: 'Any', turn: 'yours', when: 'a', target: 'b', effect: 'word '.repeat(90) }] },
    glossary: { terms: [] },
    factions: {},
  };
  const { errors } = Dictionary.check(bad);
  assert.ok(errors.some(e => /CP/.test(e)));
  assert.ok(errors.some(e => /words/.test(e)));
});
