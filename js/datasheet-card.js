/**
 * Datasheet card: a unit's datasheet to read (not edit).
 *
 *   DatasheetCard.html(ds, { catalogue, carried, granted, attached, list })
 *     carried:  { gearName: count } from an army list: weapons not carried are dimmed, carried ones counted
 *     granted:  what this unit gains in its list (js/grants.js), each with `from`
 *     attached: the unit is part of an attached unit in the list (its leader abilities are active)
 *     list:     true inside an army list: points and unit-building details are left out (the list is built)
 *
 * Layout: points (not in lists) · keywords · stats · Unit Abilities (every rule and ability as a tag:
 * unit, shooting, melee; ✦ = gained in this list) · weapons (gained weapon rules marked) · abilities in
 * full (gained ones marked with their source, active ones highlighted, dice rolls as tables, key numbers
 * in bold, choices and dice results as tables) · unit make-up and wargear options (not in lists).
 *
 * Every rule tag shows what it does on hover and on tap (js/rule-tip.js reads data-tip-*).
 * Needs js/rules.js, js/datasheet-model.js, js/grants.js; styles in css/datasheet-card.css.
 */
const DatasheetCard = (() => {
  'use strict';

  const esc = s =>
    String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const plus = v => (v === undefined || v === null || v === '' ? '–' : `${v}+`);
  const ap = v => (v === undefined || v === null ? '–' : v ? String(v) : '0');
  /** A number, or a dash while it's still to be typed in (unfinished datasheets). */
  const num = (v, unit = '') => (v === undefined || v === null || v === '' ? '–' : `${esc(v)}${unit}`);
  const M = () => DatasheetModel;
  const G = () => (typeof Grants !== 'undefined' ? Grants : null);
  const low = s => String(s || '').toLowerCase();

  /** An ability of this unit giving something to its leader or bodyguard: active while attached. */
  const gives = a => (a.grants || []).some(g => g.to !== 'self');

  /** Did this unit give itself this grant with one of its own abilities? (Then it isn't "gained".) */
  const ownGrant = (ds, g) =>
    g.from.kind === 'ability' && (ds.abilities || []).some(a => a.name === g.from.name) && M().same(g.from.unit, ds.name);
  const sourceOf = g => G().sourceText(g.from, g.to === 'self');
  /** Who an ability came from, when its name is already shown: "Typhus", "enhancement on Typhus". */
  const giver = g =>
    g.from.kind === 'enhancement' ? (g.to === 'self' ? 'enhancement' : `enhancement on ${g.from.unit}`) : g.from.unit;
  const cap = s => String(s).charAt(0).toUpperCase() + String(s).slice(1);

  /** A tag for a rule or ability; hover or tap shows what it does (and where a gained one came from). */
  function tag(text, { what = '', from = '', kind = 'rule' } = {}) {
    const title = [what, from && `Gained from ${from}`].filter(Boolean).join(' · ');
    return `<button type="button" class="tag ${kind}${from ? ' granted' : ''}" data-tip-title="${esc(text)}" data-tip-text="${esc(
      what,
    )}" data-tip-from="${esc(from)}" title="${esc(title)}">${from ? '✦ ' : ''}${esc(text)}</button>`;
  }
  /** A rule tag, explained from the rules catalogue. */
  function ruleTag(text, catalogue, from) {
    const r = Rules.parse(text, catalogue);
    const rule = r.id && Rules.byId(catalogue, r.id);
    return tag(text, { what: rule ? rule.shorthand || rule.summary : '', from });
  }

  /** Points per unit size (left out in lists). */
  function pointsLine(ds) {
    const s = M().sizes(ds);
    if (!s.length) return '<span class="hint">Points not typed in yet</span>';
    const one = x => `${x.models === 1 && s.length === 1 ? '' : `${x.models} models · `}<b>${x.points}</b> pts`;
    const later = M().laterPrices(ds);
    return (
      s.map(x => `<span class="pts">${one(x)}</span>`).join('') +
      (later.length ? `<span class="pts later">From unit #${later[0].from}: ${later.map(one).join(', ')}</span>` : '')
    );
  }

  function statsTable(ds) {
    const rows = ds.profiles || [];
    const inv = rows.some(p => p.inv);
    // Profiles with identical numbers (a Champion and his squad) show once.
    const same =
      rows.length > 1 && rows.every(p => ['M', 'T', 'Sv', 'W', 'Ld', 'OC', 'inv'].every(k => p[k] === rows[0][k]));
    const show = same ? [{ ...rows[0], name: rows.map(p => p.name).join(', ') }] : rows;
    return `<div class="tablewrap"><table class="ds-stats"><thead><tr><th>Model</th><th>M</th><th>T</th><th>Sv</th><th>W</th><th>Ld</th><th>OC</th>${
      inv ? '<th>Inv</th>' : ''
    }</tr></thead>
      <tbody>${show
        .map(
          p =>
            `<tr><td>${esc(p.name)}</td><td>${num(p.M, '"')}</td><td>${num(p.T)}</td><td>${plus(p.Sv)}</td><td>${num(p.W)}</td><td>${plus(
              p.Ld,
            )}</td><td>${num(p.OC)}</td>${inv ? `<td>${p.inv ? plus(p.inv) : '–'}</td>` : ''}</tr>`,
        )
        .join('')}</tbody></table></div>`;
  }

  /** A weapon characteristic with any gained change: "9" for S 8 +1, marked, with the source on hover. */
  function modded(v, k, gs) {
    const ch = gs.filter(g => g.mods && g.mods[k]);
    if (!ch.length) return null;
    const by = ch.reduce((t, g) => t + g.mods[k], 0);
    const n = Number(v);
    const shown = Number.isFinite(n) ? n + by : `${v}${by > 0 ? '+' : ''}${by}`;
    return `<span class="mod" title="${esc(`${k} ${v} ${by > 0 ? '+' : ''}${by}, gained from ${ch.map(sourceOf).join(', ')}`)}">${esc(
      shown,
    )}</span>`;
  }

  /** The weapon rules a weapon gains (not ones it already has), as [{ text, from, what? }]; crits included. */
  function gainedOnWeapon(w, granted) {
    const own = (w.keywords || []).map(low);
    const out = [];
    for (const g of G() ? G().forWeapon(granted, w) : []) {
      for (const r of g.rules || []) if (!own.includes(low(r))) out.push({ text: r, from: sourceOf(g) });
      if (g.crit) out.push({ text: `Crits on ${g.crit}+`, from: sourceOf(g), what: `Critical hits on unmodified ${g.crit}+` });
    }
    return out.filter((x, i) => out.findIndex(y => y.text === x.text) === i);
  }
  const gainedTag = (x, catalogue) => (x.what ? tag(x.text, { what: x.what, from: x.from }) : ruleTag(x.text, catalogue, x.from));

  function weaponsTable(ds, catalogue, carried, granted) {
    const rows = type =>
      (ds.weapons || [])
        .filter(w => (w.type || '') === type)
        .map(w => {
          const n = carried ? Object.entries(carried).find(([g]) => M().same(g, w.name) || M().same(g, M().base(w.name))) : null;
          const cls = carried ? (n ? 'carried' : 'unused') : '';
          const gs = G() ? G().forWeapon(granted, w) : [];
          const tags = [...(w.keywords || []).map(k => ruleTag(k, catalogue)), ...gainedOnWeapon(w, granted).map(x => gainedTag(x, catalogue))];
          const cell = (k, v) => modded(v, k, gs) || num(v);
          return `<tr class="${cls}"><td>${n && n[1] > 1 ? `<b>${n[1]}×</b> ` : ''}${esc(w.name)}${
            tags.length ? `<div class="wk">${tags.join('')}</div>` : ''
          }</td><td>${type === 'melee' ? 'Melee' : num(w.range, '"')}</td><td>${cell('A', w.A)}</td><td>${plus(w.skill)}</td><td>${cell(
            'S',
            w.S,
          )}</td><td>${modded(w.AP, 'AP', gs) || ap(w.AP)}</td><td>${cell('D', w.D)}</td></tr>`;
        })
        .join('');
    const r = rows('ranged'),
      m = rows('melee'),
      open = rows(''); // unfinished datasheets: not yet marked ranged or melee
    if (!r && !m && !open) return '';
    const head = label =>
      `<tr class="wt"><th>${label}</th><th>Range</th><th>A</th><th>${label === 'Ranged' ? 'BS' : 'WS'}</th><th>S</th><th>AP</th><th>D</th></tr>`;
    return `<div class="tablewrap"><table class="ds-weapons">${r ? `<thead>${head('Ranged')}</thead><tbody>${r}</tbody>` : ''}${
      m ? `<thead>${head('Melee')}</thead><tbody>${m}</tbody>` : ''
    }${open ? `<thead>${head('Ranged or melee?')}</thead><tbody>${open}</tbody>` : ''}</table></div>`;
  }

  /**
   * Unit Abilities: every rule and ability at a glance, as tags in three rows (unit, shooting, melee).
   * Weapon rows only count weapons the unit carries (in a list). ✦ = gained in this list.
   */
  function unitAbilities(ds, catalogue, carried, granted, list, attached) {
    const others = granted.filter(g => !ownGrant(ds, g));
    const unit = [
      ...(ds.rules || []).map(t => ruleTag(t, catalogue)),
      ...(ds.abilities || []).map(a => tag(a.name, { what: a.summary || 'Not written up yet.', kind: attached && gives(a) ? 'abil active' : 'abil' })),
      ...others.flatMap(g => (g.unitRules || []).map(t => ruleTag(t, catalogue, sourceOf(g)))),
      ...others.filter(g => g.note).map(g => tag(g.from.name, { what: cap(g.note), from: giver(g), kind: 'abil' })),
    ];
    const carries = w => !carried || Object.keys(carried).some(g => M().same(g, w.name) || M().same(g, M().base(w.name)));
    const forType = type => {
      const seen = new Map();
      for (const w of (ds.weapons || []).filter(x => x.type === type && carries(x))) {
        for (const k of w.keywords || []) if (!seen.has(low(k))) seen.set(low(k), ruleTag(k, catalogue));
        // A rule gained by some weapons shows marked unless every weapon of this type has it already.
        for (const x of gainedOnWeapon(w, granted)) seen.set(low(x.text), gainedTag(x, catalogue));
      }
      return [...seen.values()];
    };
    const row = (label, tags) =>
      tags.length ? `<div class="ua-row"><span class="ua-label">${label}</span><span class="ua-tags">${tags.join('')}</span></div>` : '';
    const body = row('Unit', unit) + row('Shooting', forType('ranged')) + row('Melee', forType('melee'));
    const anyGained = list && granted.some(g => !ownGrant(ds, g) || g.rules || g.crit || g.mods);
    return body ? `<div class="ds-ua"><h4>Unit Abilities</h4>${body}${anyGained ? '<p class="hint">✦ gained in this list · tap a tag for what it does</p>' : ''}</div>` : '';
  }

  /** Make the important bits of an ability pop: distances, dice, modifiers, rolls needed, mortal wounds. */
  const pop = text =>
    esc(text).replace(
      /(\d+(?:–\d+)?&quot;|\bD\d+(?:\+\d+)?\b|[+-]\d+ (?:to hit|to wound|Damage|OC|Toughness|Leadership|Move|Attacks?)|\b\d\+(?=[\s.,:;)]|$)|\bmortal wounds?\b|\bFeel No Pain \d\+)/g,
      '<b>$1</b>',
    );

  /**
   * An ability's choices or dice results as a two-column table:
   * ability.table = { intro, rows: [{ key, effect }] }, key = "2–5" for a roll or "Boon of Death" for an option.
   */
  const abilityTable = t =>
    t && (t.rows || []).length
      ? `<table class="ds-table"><tbody>${t.rows.map(x => `<tr><th scope="row"${String(x.key).length <= 6 ? ' class="short"' : ''}>${esc(x.key)}</th><td>${pop(x.effect)}</td></tr>`).join('')}</tbody></table>`
      : '';

  /** Abilities in full: own ones (highlighted when active in the list), then general ones gained from others. */
  function abilitiesList(ds, catalogue, granted, attached) {
    const own = (ds.abilities || []).map(a => {
      const active = attached && gives(a);
      return `<li class="${active ? 'active' : ''}"><b>${esc(a.name)}</b>${active ? ' <span class="tag on">Active in this list</span>' : ''}<br>${pop(
        a.table && a.table.intro ? a.table.intro : a.summary || 'Not written up yet.',
      )}${(a.rules || []).length ? ` ${a.rules.map(t => ruleTag(t, catalogue)).join('')}` : ''}${abilityTable(a.table)}</li>`;
    });
    // From others: general abilities (notes) and unit rules; weapon rules show on the weapons instead.
    const gained = granted
      .filter(g => !ownGrant(ds, g) && (g.note || (g.unitRules || []).length))
      .map(
        g =>
          `<li class="gained"><b>✦ ${esc(g.from.name)}</b> <span class="hint">from ${esc(giver(g))}</span><br>${pop(
            cap([...(g.unitRules || []), g.note].filter(Boolean).join('; ')),
          )}</li>`,
      );
    const all = [...own, ...gained];
    return all.length ? `<h4>Abilities</h4><ul class="ds-abilities">${all.join('')}</ul>` : '';
  }

  /** Unit make-up, default wargear, options and who it can lead (left out in lists). */
  function composition(ds) {
    const parts = [];
    const ms = M().models(ds);
    if (ms.length)
      parts.push(`<p><b>Unit:</b> ${ms.map(m => `${m.min === m.max ? m.min : `${m.min}–${m.max}`} ${esc(m.profile)}`).join(', ')}</p>`);
    if ((ds.loadout || []).length)
      parts.push(
        `<p><b>Equipped with:</b> ${ds.loadout
          .map(l => `${ds.loadout.length > 1 ? `${esc(l.profile)}: ` : ''}${esc(l.gear.join(', '))}`)
          .join('; ')}</p>`,
      );
    if ((ds.options || []).length)
      parts.push(
        `<p><b>Wargear options</b></p><ul class="ds-options">${ds.options
          .map(o => `<li>${esc(o.summary)} <span class="hint">(${esc(M().limitText(o))})</span></li>`)
          .join('')}</ul>`,
      );
    if (ds.leader && (ds.leader.canLead || []).length) parts.push(`<p><b>Can lead:</b> ${esc(ds.leader.canLead.join(', '))}</p>`);
    return parts.join('');
  }

  function html(ds, { catalogue, carried, granted = [], attached = false, list = false } = {}) {
    const left = M().gaps(ds).length;
    return `<div class="ds-card">
      ${left ? `<p class="ds-unfinished">Unfinished: ${left} number${left === 1 ? '' : 's'} still to fill in. The simulator can't use it yet.</p>` : ''}
      ${list ? '' : `<div class="ds-points">${pointsLine(ds)}</div>`}
      ${(ds.keywords || []).length || ds.abbr ? `<p class="ds-kw">${ds.abbr ? `<span class="tag ds-abbr" title="Label on the board in replays and simulations">${esc(ds.abbr)}</span>` : ''}${(ds.keywords || []).map(k => `<span class="tag">${esc(k)}</span>`).join('')}</p>` : ''}
      ${statsTable(ds)}
      ${unitAbilities(ds, catalogue, carried, granted, list, attached)}
      ${weaponsTable(ds, catalogue, carried, granted)}
      ${abilitiesList(ds, catalogue, granted, attached)}
      ${list ? '' : composition(ds)}
    </div>`;
  }

  return { html };
})();
