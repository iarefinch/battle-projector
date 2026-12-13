/**
 * Rule cards: HTML for stratagems, enhancements, army rules, detachments and terms, shared by the
 * Rules page (core stratagems, terms) and the Armies page (army rules, detachments). Pure functions of
 * the data in data/rules/ and data/armies/<army>/army.json; styles in css/rule-cards.css.
 */
const RuleCards = (() => {
  'use strict';

  const esc = s =>
    String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const check = x => (x && x.check ? ' <span class="tag warn" title="Hard to confirm: check the app">check</span>' : '');
  const cp = v => `<span class="cp">${esc(v)}CP</span>`;
  const turn = t => (t === 'yours' ? 'your turn' : t === 'either' ? 'either turn' : "opponent's turn");

  /** A stratagem (core or from a detachment). */
  const stratagem = s => `<div class="card" id="strat-${esc(Dictionary.slug(s.name))}">
    <h3>${esc(s.name)} ${cp(s.cp)}${check(s)}</h3>
    <p class="when">${esc(s.type)} · ${esc(s.phase)} · ${turn(s.turn)}</p>
    <p><b>When:</b> ${esc(s.when)}. <b>Target:</b> ${esc(s.target)}.</p>
    <p>${esc(s.effect)}</p>${s.limits ? `<p class="when">${esc(s.limits)}</p>` : ''}</div>`;

  /** An enhancement. */
  const enhancement = e => `<div class="card">
    <h3>${esc(e.name)} <span class="tag">${esc(e.points)} pts</span>${check(e)}</h3>
    ${e.restriction ? `<p class="when">${esc(e.restriction)}</p>` : ''}<p>${esc(e.effect)}</p></div>`;

  /** An army rule, with its options (e.g. Plagues, Ka'tah stances). */
  const armyRule = r => `<div class="card"><h3>${esc(r.name)}</h3><p>${esc(r.effect)}</p>${
    r.options ? `<ul>${r.options.map(o => `<li><b>${esc(o.name)}:</b> ${esc(o.effect)}</li>`).join('')}</ul>` : ''
  }</div>`;

  /** A detachment as a summary card; `href` links to its full page. */
  const detachmentSummary = (d, href) => `<div class="card"><h3><a href="${esc(href)}">${esc(d.name)}</a>
    <span class="tag">${d.dp} DP</span></h3><p><b>${esc(d.rule.name)}:</b> ${esc(d.rule.effect)}</p>
    <p class="when">${d.enhancements.length} enhancements · ${d.stratagems.length} stratagems</p></div>`;

  /** A detachment in full: rule, enhancements, stratagems. */
  const detachment = d => `<div class="card"><h3>${esc(d.name)} <span class="tag">${d.dp} DP</span></h3>
    <p><b>${esc(d.rule.name)}:</b> ${esc(d.rule.effect)}</p>${d.note ? `<p class="when">${esc(d.note)}</p>` : ''}</div>
    <h2 class="section-title">Enhancements</h2><div class="cards">${d.enhancements.map(enhancement).join('')}</div>
    <h2 class="section-title">Stratagems</h2><div class="cards">${d.stratagems.map(stratagem).join('')}</div>`;

  /** A glossary term. */
  const term = x => `<div class="card" id="term-${esc(x.id)}"><h3>${esc(x.term)}</h3><p>${esc(x.short)}</p>${
    x.detail ? `<p class="when">${esc(x.detail)}</p>` : ''
  }${x.changed ? `<p class="when">${esc(x.changed)}</p>` : ''}</div>`;

  /** Where a dictionary entry lives on the site. */
  function link(e) {
    if (e.faction)
      return `armies.html?army=${e.faction}&view=${e.detachment ? 'detachments&det=' + Dictionary.slug(e.detachment) : 'army'}`;
    if (e.kind === 'rule') return `rules.html#rule-${e.id}`;
    if (e.kind === 'core-stratagem') return `rules.html?tab=core#strat-${e.id}`;
    return `rules.html?tab=terms#term-${e.id}`;
  }
  const KIND = {
    'core-stratagem': 'Core stratagem',
    stratagem: 'Stratagem',
    enhancement: 'Enhancement',
    'detachment-rule': 'Detachment rule',
    'army-rule': 'Army rule',
    rule: 'Weapon / unit rule',
    term: 'Term',
  };
  /** A search result: name, where it's from, its text, a link to it. */
  const result = e => `<div class="card"><h3><a href="${esc(link(e))}">${esc(e.name)}</a>${
    e.cp !== undefined ? ' ' + cp(e.cp) : ''
  }${e.pts !== undefined ? ` <span class="tag">${e.pts} pts</span>` : ''}</h3>
    <p class="when">${KIND[e.kind]}${e.factionName ? ` · ${esc(e.factionName)}` : ''}${e.detachment ? ` · ${esc(e.detachment)}` : ''}</p>
    <p>${esc(e.text)}</p></div>`;

  /** "checked 2026-12-13 · sources" line for an army. */
  const source = f =>
    f.source && !f.fictional
      ? `<p class="src">${esc(f.source.version || '')} · checked ${esc(f.source.checked)} · ${esc((f.source.sources || []).join(', '))}</p>`
      : '';

  return { esc, stratagem, enhancement, armyRule, detachmentSummary, detachment, term, result, link, source };
})();
