/**
 * Reads a New Recruit roster saved as a web page (.html, the card layout): one card per unit with its
 * models and their gear, stat lines, weapons, rule names, abilities and categories.
 *
 *   RosterHtml.looksLike(text)
 *   RosterHtml.read(text, { catalogue, army, name }) → as RosterJson.read; `name` is the list's name,
 *                                                      which the page itself doesn't hold
 *
 * The cards are turned into the same tree as New Recruit's JSON and read by js/import/roster-json.js, so
 * both formats follow the same rules. Descriptions are left behind here: only names and numbers go on.
 *
 * Shared by browser and Node (global `RosterHtml`). No DOM: a small parser below reads the tags, so the
 * page's scripts and styles are never run or loaded.
 */
(function (root) {
  'use strict';

  const node = typeof module === 'object' && module.exports;
  const P = node ? require('./sheet-parts.js') : root.SheetParts;
  const M = node ? require('../datasheet-model.js') : root.DatasheetModel;
  const RosterJson = node ? require('./roster-json.js') : root.RosterJson;

  // ---------- tags → tree ----------

  const VOID = /^(area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/;
  const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  const decode = s =>
    s.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (all, e) => {
      if (e[0] !== '#') return ENTITIES[e.toLowerCase()] ?? all;
      const code = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    });

  /** HTML → { tag, classes, kids: [node | text] }. Unclosed tags close with their parent. */
  function tree(html) {
    const top = { tag: '', classes: [], kids: [] };
    const stack = [top];
    const clean = html
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<(style|script|svg)\b[\s\S]*?<\/\1\s*>/gi, '');
    for (const m of clean.matchAll(/<(\/?)([a-z][\w-]*)((?:"[^"]*"|'[^']*'|[^"'>])*)>|[^<]+|</gi)) {
      const here = stack[stack.length - 1];
      if (!m[2]) {
        here.kids.push(decode(m[0]));
        continue;
      }
      const tag = m[2].toLowerCase();
      if (m[1]) {
        const i = stack.map(n => n.tag).lastIndexOf(tag);
        if (i > 0) stack.length = i;
        continue;
      }
      const cls = m[3].match(/\bclass\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
      const n = { tag, classes: cls ? (cls[1] ?? cls[2]).split(/\s+/) : [], kids: [] };
      here.kids.push(n);
      if (!VOID.test(tag) && !/\/\s*$/.test(m[3])) stack.push(n);
    }
    return top;
  }

  /** Every node under n for which test is true, outermost first (not looking inside a match). */
  function find(n, test) {
    return n.kids.flatMap(k => (typeof k === 'string' ? [] : test(k) ? [k] : find(k, test)));
  }
  const cls =
    (...names) =>
    n =>
      names.every(c => n.classes.includes(c));
  const text = n => (typeof n === 'string' ? n : n.kids.map(text).join(''));
  const words = n => (n ? P.name(text(n)) : '');
  const first = (n, ...names) => find(n, cls(...names))[0];

  // ---------- card → roster selection ----------

  /** "A, B and C (C, D), E" → [{ name, inside: ["C", "D"] }]: commas inside brackets don't split. */
  function options(line) {
    const out = [];
    let depth = 0,
      cur = '';
    for (const ch of `${line},`) {
      if (ch === '(') depth++;
      if (ch === ')') depth--;
      if (ch === ',' && depth <= 0) {
        if (cur.trim()) out.push(cur.trim());
        cur = '';
      } else cur += ch;
    }
    return out.map(x => {
      const m = x.match(/^(.*?)\s*\((.*)\)$/);
      return m
        ? { name: m[1], whole: x, inside: options(m[2]).map(o => o.whole || o.name) }
        : { name: x, inside: [] };
    });
  }

  /** The table's rows as profiles: { name, typeName, characteristics }. Ability text is left behind. */
  function profiles(table) {
    const rows = find(table, n => n.tag === 'tr');
    const cells = r => find(r, n => n.tag === 'td' || n.tag === 'th').map(words);
    if (!rows.length) return [];
    const [typeName, ...heads] = cells(rows[0]);
    const keep = !/abilit/i.test(typeName);
    return rows.slice(1).map(r => {
      const [name, ...values] = cells(r);
      return {
        name: P.uncounted(name),
        typeName,
        characteristics: keep
          ? heads.map((h, i) => ({ name: h, $text: values[i] || '' })).filter(c => c.$text)
          : [],
      };
    });
  }

  const names = (card, section) =>
    find(card, cls(section)).flatMap(s =>
      find(s, cls('secondaries')).flatMap(x => find(x, cls('name')).map(words)),
    );

  /** Read one card. */
  function readCard(card) {
    const header = first(card, 'card-header');
    const name = words(header && first(header, 'name'));
    const cost = words(header && first(header, 'costs'));
    const table = first(card, 'card-models');
    return {
      name,
      points: /pts|points?$/i.test(cost) && !/detachment/i.test(cost) ? Number(cost.replace(/\D/g, '')) : 0,
      copies: Number(words(header && first(header, 'count')).replace(/\D/g, '')) || 1,
      rows: (table ? find(table, cls('model', 'profile')) : [])
        .filter(r => !r.classes.includes('header'))
        .map(r => ({
          count: Number(words(first(r, 'count')).replace(/\D/g, '')) || 1,
          name: words(first(r, 'name')),
          gear: options(words(first(r, 'options'))),
        })),
      profiles: find(card, cls('profile-group')).flatMap(profiles),
      rules: names(card, 'card-rules'),
      keywords: names(card, 'card-keywords'),
    };
  }

  /** A card as a roster selection (the shape RosterJson reads). */
  function selection(card, enhancements) {
    const weapons = card.profiles.filter(p => /weapon/i.test(p.typeName));
    const isWeapon = g => weapons.some(p => M.same(M.base(P.weaponName(p.name)), g));
    const taken = [];
    const gearNode = (g, count) => {
      const m = g.match(/^(\d+)x\s+(.+)$/i);
      const name = m ? m[2] : g;
      const n = m ? Number(m[1]) * count : count;
      if (/^warlord$/i.test(name)) return { name: 'Warlord', type: 'upgrade', number: 1 };
      const enh = enhancements.find(e => M.same(e.name, name));
      if (enh) {
        taken.push(enh);
        return {
          name,
          type: 'upgrade',
          number: 1,
          group: 'Enhancements',
          costs: [{ name: 'pts', value: enh.points || 0 }],
        };
      }
      return {
        name,
        type: 'upgrade',
        number: n,
        profiles: weapons.filter(p => M.same(M.base(P.weaponName(p.name)), name)),
      };
    };
    // "Pistol and blade (Blade, Pistol)" is a bundle: what's in the brackets is the gear.
    const gearOf = row =>
      row.gear.flatMap(o => {
        if (!o.inside.length) return [gearNode(o.name, row.count)];
        if (o.inside.some(isWeapon))
          return [...(isWeapon(o.name) ? [o.name] : []), ...o.inside].map(g => gearNode(g, row.count));
        return [gearNode(o.whole, row.count)];
      });

    const single = card.rows.length === 1 && card.rows[0].count === 1 && M.same(card.rows[0].name, card.name);
    const inner = single
      ? gearOf(card.rows[0])
      : card.rows.map(r => ({ name: r.name, type: 'model', number: r.count, selections: gearOf(r) }));
    // Weapons no model row mentions (a crossed-out one, say) still belong on the datasheet.
    const mentioned = JSON.stringify(inner);
    const extra = weapons.filter(p => !mentioned.includes(JSON.stringify(p.name)));
    return {
      name: card.name,
      type: single ? 'model' : 'unit',
      number: 1,
      costs: [{ name: 'pts', value: card.points - taken.reduce((n, e) => n + (e.points || 0), 0) }],
      categories: card.keywords.map(k => ({ name: k, primary: /^(battleline|character)$/i.test(k) })),
      rules: card.rules.map(r => ({ name: r })),
      profiles: card.profiles.filter(p => !weapons.includes(p) && !taken.some(e => M.same(e.name, p.name))),
      selections: inner,
      sheetOnly: extra,
    };
  }

  // ---------- page → roster ----------

  const looksLike = html =>
    /^\s*<(!doctype|html|div|head|body)\b/i.test(html) && /class="[^"]*\bcard-header\b/.test(html);

  function read(html, opts = {}) {
    const page = tree(String(html));
    const cards = find(page, cls('card-wrapper')).map(readCard);
    const units = cards.filter(c => c.profiles.length);
    if (!units.length)
      throw new Error(
        'No unit cards found. In New Recruit, export the list with its unit cards (stats) shown.',
      );
    const dets = (opts.army && opts.army.detachments) || [];

    // The army is the warlord's faction, else the one most units have (allies have another).
    const factionOf = c => (c.keywords.find(k => /^faction:/i.test(k)) || '').replace(/^faction:\s*/i, '');
    const lord = units.find(c => c.rows.some(r => r.gear.some(g => /^warlord$/i.test(g.name))));
    const tally = {};
    units.forEach(c => (tally[factionOf(c)] = (tally[factionOf(c)] || 0) + c.copies));
    const faction =
      (lord && factionOf(lord)) || Object.keys(tally).sort((a, b) => tally[b] - tally[a])[0] || '';

    // The detachment isn't named on its card; its stratagems and its rule say which one it is.
    const detCard = cards.find(c => /^detachment/i.test(c.name));
    const groups = find(page, cls('stratagem-group-name'))
      .map(words)
      .filter(x => !/^core\b/i.test(x));
    const byRule = dets
      .filter(d => detCard && detCard.rules.some(r => d.rule && M.same(r, d.rule.name)))
      .map(d => d.name);
    const detachments = byRule.length ? byRule : groups;

    const enhancements = dets.flatMap(d => d.enhancements || []);
    const roster = {
      name: opts.name || 'New Recruit list',
      forces: [
        {
          catalogueName: faction,
          selections: [
            {
              name: 'Detachment',
              type: 'upgrade',
              selections: detachments.map(name => ({ name, type: 'upgrade' })),
            },
            ...units.flatMap(c => Array.from({ length: c.copies }, () => selection(c, enhancements))),
          ],
        },
      ],
    };
    return RosterJson.readRoster(roster, opts);
  }

  const api = { looksLike, read };
  if (node) module.exports = api;
  else root.RosterHtml = api;
})(this);
