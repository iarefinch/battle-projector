'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const Dictionary = require('../js/dictionary.js');
const Commentator = require('../js/commentator/commentator.js');
const Insight = require('../js/commentator/insight.js');
const Voices = require('../js/commentator/voices.js');

const ROOT = path.join(__dirname, '..');
const read = p => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
const GAME = 'games/2026-12-07-death-guard-vs-emperors-children.json';
const book = () => Dictionary.load(async p => read(p));

test('insight: 2D6 odds and short names', () => {
  assert.equal(Insight.atLeast2d6(2), 1);
  assert.equal(Insight.atLeast2d6(7), 21 / 36);
  assert.equal(Insight.atLeast2d6(12), 1 / 36);
  assert.equal(Insight.atLeast2d6(13), 0);
  assert.equal(Insight.shortName('Lord of Contagion + 6 Deathshroud'), "Lord of Contagion's Deathshroud");
  assert.equal(Insight.shortName('Typhus + 10 Poxwalkers'), "Typhus' Poxwalkers");
  assert.equal(Insight.shortName('7 Plague Marines + Putrifier'), 'Plague Marines');
  assert.equal(Insight.shortName('Lord Exultant + Infractors (A)'), "Lord Exultant's Infractors A");
  assert.equal(Insight.shortName('Allarus (his expansion side)'), 'Allarus');
});

test('insight: totals match the game', () => {
  const g = read(GAME);
  const I = Insight.analyse(g);
  assert.deepEqual(I.records.final, g.frames[g.frames.length - 1].vp);
  assert.equal(I.records.winner, 'b');
  assert.equal(I.records.firstBlood.u, '10 Poxwalkers' === g.units.find(u => u.id === I.records.firstBlood.u).name ? I.records.firstBlood.u : null);
  assert.ok(I.records.warlords.length >= 1, 'a warlord falls in this game');
  assert.equal(I.rounds.length, 4);
});

test('voices: seeded picks and verb agreement', () => {
  assert.equal(Voices.pick(['a', 'b', 'c'], 'x'), Voices.pick(['a', 'b', 'c'], 'x'));
  const t = '{u} {v:are|is} gone, {t} {vt:shrug|shrugs}';
  assert.equal(Voices.fill(t, { u: 'Mortarion', plural: false, t: 'Seekers', pluralT: true }), 'Mortarion is gone, Seekers shrug');
});

test('commentator: lines for every frame, the same every time', async () => {
  const g = read(GAME),
    b = await book();
  const c1 = Commentator.create(g, { book: b }),
    c2 = Commentator.create(g, { book: b });
  g.frames.forEach((_, i) => {
    const L = c1.frame(i);
    assert.ok(L.length > 0, `frame ${i} has lines`);
    assert.deepEqual(L, c2.frame(i));
    for (const x of L) {
      assert.ok(['caller', 'analyst', 'rules'].includes(x.who));
      assert.ok(!/\{|\}|undefined|NaN/.test(x.text), `clean text: ${x.text}`);
    }
  });
});

test('commentator: rules corner explains each topic once, and never coaches', async () => {
  const g = read(GAME);
  const c = Commentator.create(g, { book: await book() });
  const all = g.frames.flatMap((_, i) => c.frame(i));
  const rules = all.filter(x => x.who === 'rules').map(x => x.text);
  assert.equal(new Set(rules).size, rules.length);
  assert.ok(rules.some(t => t.startsWith('Disgustingly Resilient (2CP)')));
  assert.ok(!all.some(x => /\b(should|coach|you need to|better to)\b/i.test(x.text)));
  // Without a dictionary there's no rules corner, and nothing breaks.
  const plain = Commentator.create(g);
  assert.ok(!g.frames.flatMap((_, i) => plain.frame(i)).some(x => x.who === 'rules'));
});

test('commentator: match report', async () => {
  const g = read(GAME);
  const r = Commentator.create(g, { book: await book() }).report();
  assert.match(r.headline, /^Emperor's Children win 45–33/);
  assert.ok(r.story.length >= 3);
  assert.ok(r.awards.some(a => a.title === 'Player of the match'));
});
