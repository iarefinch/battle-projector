/**
 * Dictionary page (dictionary.html): browse armies → detachments (rule, enhancements, stratagems),
 * core stratagems, weapon and unit rules, and glossary terms; or search across all of them.
 * Read-only: the data lives in data/dictionary/ and data/rules.json (see docs/dictionary.md).
 * The URL hash keeps the place: #armies/death-guard/virulent-vectorium, #core, #rules, #terms, #q=…
 */
(function () {
  'use strict';

  const $ = s => document.querySelector(s);
  const esc = s =>
    String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const getJson = p =>
    fetch(p).then(r => {
      if (!r.ok) throw new Error(`${p}: ${r.status}`);
      return r.json();
    });

  const st = { book: null, tab: 'armies', faction: 'death-guard', det: '', q: '' };

  const check = x => (x && x.check ? ' <span class="tag warn">check</span>' : '');
  const cp = v => `<span class="cp">${esc(v)}CP</span>`;

  /** One stratagem card (core or faction). */
  const stratCard = s => `<div class="card">
    <h3>${esc(s.name)} ${cp(s.cp)}${check(s)}</h3>
    <p class="when">${esc(s.type)} · ${esc(s.phase)} · ${s.turn === 'yours' ? 'your turn' : s.turn === 'either' ? 'either turn' : "opponent's turn"}</p>
    <p><b>When:</b> ${esc(s.when)}. <b>Target:</b> ${esc(s.target)}.</p>
    <p>${esc(s.effect)}</p>${s.limits ? `<p class="when">${esc(s.limits)}</p>` : ''}</div>`;

  const enhCard = e => `<div class="card">
    <h3>${esc(e.name)} <span class="tag">${esc(e.points)} pts</span>${check(e)}</h3>
    ${e.restriction ? `<p class="when">${esc(e.restriction)}</p>` : ''}<p>${esc(e.effect)}</p></div>`;

  function armies() {
    const b = st.book,
      idx = b.index.factions;
    const f = b.faction(st.faction);
    const groups = [...new Set(idx.map(x => x.group))];
    const options = groups
      .map(
        g =>
          `<optgroup label="${esc(g)}">${idx
            .filter(x => x.group === g)
            .map(
              x =>
                `<option value="${x.id}" ${x.id === st.faction ? 'selected' : ''} ${x.file ? '' : 'disabled'}>${esc(x.name)}${x.file ? '' : ' (to do)'}</option>`,
            )
            .join('')}</optgroup>`,
      )
      .join('');
    let h = `<div class="pick"><select id="fac" aria-label="Army">${options}</select>`;
    if (!f) return h + '</div>';
    const d = f.detachments.find(x => x.id === st.det);
    h += `<select id="det" aria-label="Detachment"><option value="">Army rules and all detachments</option>${f.detachments
      .map(x => `<option value="${x.id}" ${x.id === st.det ? 'selected' : ''}>${esc(x.name)} (${x.dp} DP)</option>`)
      .join('')}</select></div>`;
    if (!d) {
      h += `<h2 class="section-title">Army rules</h2>${f.armyRules
        .map(
          r => `<div class="card"><h3>${esc(r.name)}</h3><p>${esc(r.effect)}</p>${
            r.options ? `<ul>${r.options.map(o => `<li><b>${esc(o.name)}:</b> ${esc(o.effect)}</li>`).join('')}</ul>` : ''
          }</div>`,
        )
        .join('')}<h2 class="section-title">Detachments</h2><div class="cards">${f.detachments
        .map(
          x => `<div class="card"><h3><a href="#armies/${f.id}/${x.id}">${esc(x.name)}</a> <span class="tag">${x.dp} DP</span></h3>
          <p><b>${esc(x.rule.name)}:</b> ${esc(x.rule.effect)}</p>
          <p class="when">${x.enhancements.length} enhancements · ${x.stratagems.length} stratagems</p></div>`,
        )
        .join('')}</div>`;
    } else {
      h += `<div class="card"><h3>${esc(d.name)} <span class="tag">${d.dp} DP</span></h3>
        <p><b>${esc(d.rule.name)}:</b> ${esc(d.rule.effect)}</p>${d.note ? `<p class="when">${esc(d.note)}</p>` : ''}</div>
        <h2 class="section-title">Enhancements</h2><div class="cards">${d.enhancements.map(enhCard).join('')}</div>
        <h2 class="section-title">Stratagems</h2><div class="cards">${d.stratagems.map(stratCard).join('')}</div>`;
    }
    return h + `<p class="src">${esc(f.source.version)} · checked ${esc(f.source.checked)} · ${esc(f.source.sources.join(', '))}</p>`;
  }

  const core = () => {
    const c = st.book.parts.core;
    return `<div class="card"><h3>Using stratagems</h3><ul>${c.general.map(g => `<li>${esc(g)}</li>`).join('')}</ul></div>
      <div class="cards">${c.stratagems.map(stratCard).join('')}</div>`;
  };

  const rules = () =>
    ['weapon', 'unit']
      .map(
        k => `<h2 class="section-title">${k === 'weapon' ? 'Weapon rules' : 'Unit rules'}</h2><div class="cards">${st.book.parts.rules.rules
          .filter(r => r.appliesTo === k)
          .map(
            r => `<div class="card"><h3>${esc(r.name)} <span class="tag">${esc(r.shorthand || '')}</span>${check(r)}</h3>
            <p class="when">Written as <code>${esc(r.pattern)}</code>${r.use ? ` · ${esc(r.use)}` : ''}</p>
            <p>${esc(r.summary)}</p>${r.changed ? `<p class="when">${esc(r.changed)}</p>` : ''}</div>`,
          )
          .join('')}</div>`,
      )
      .join('') + '<p class="hint">Edit these on the <a href="rules.html">Rules</a> page.</p>';

  const terms = () => {
    const t = st.book.parts.glossary.terms;
    return [...new Set(t.map(x => x.category))]
      .map(
        c => `<h2 class="section-title">${esc(c)}</h2><div class="cards">${t
          .filter(x => x.category === c)
          .map(
            x => `<div class="card" id="term-${x.id}"><h3>${esc(x.term)}</h3><p>${esc(x.short)}</p>${
              x.detail ? `<p class="when">${esc(x.detail)}</p>` : ''
            }${x.changed ? `<p class="when">${esc(x.changed)}</p>` : ''}</div>`,
          )
          .join('')}</div>`,
      )
      .join('');
  };

  const KIND = {
    'core-stratagem': 'Core stratagem',
    stratagem: 'Stratagem',
    enhancement: 'Enhancement',
    'detachment-rule': 'Detachment rule',
    'army-rule': 'Army rule',
    rule: 'Weapon / unit rule',
    term: 'Term',
  };
  function results() {
    const r = st.book.search(st.q).slice(0, 60);
    if (!r.length) return '<p class="hint">Nothing found.</p>';
    return `<div class="cards">${r
      .map(
        e => `<div class="card"><h3>${esc(e.name)}${e.cp !== undefined ? ' ' + cp(e.cp) : ''}${e.pts !== undefined ? ` <span class="tag">${e.pts} pts</span>` : ''}</h3>
        <p class="when">${KIND[e.kind]}${e.factionName ? ` · ${esc(e.factionName)}` : ''}${e.detachment ? ` · <a href="#armies/${e.faction}/${Dictionary.slug(e.detachment)}">${esc(e.detachment)}</a>` : ''}</p>
        <p>${esc(e.text)}</p></div>`,
      )
      .join('')}</div>`;
  }

  function render() {
    document.querySelectorAll('#tabs button').forEach(b => b.setAttribute('aria-pressed', String(!st.q && b.dataset.tab === st.tab)));
    $('#view').innerHTML = st.q ? results() : { armies, core, rules, terms }[st.tab]();
    const fac = $('#fac'),
      det = $('#det');
    if (fac) fac.onchange = () => (location.hash = `armies/${fac.value}`);
    if (det) det.onchange = () => (location.hash = `armies/${st.faction}${det.value ? '/' + det.value : ''}`);
  }

  /** Read the place from the URL hash. */
  function fromHash() {
    const h = decodeURIComponent(location.hash.slice(1));
    if (h.startsWith('q=')) {
      st.q = h.slice(2);
      $('#q').value = st.q;
    } else {
      st.q = '';
      $('#q').value = '';
      const [tab, f, d] = h.split('/');
      st.tab = ['armies', 'core', 'rules', 'terms'].includes(tab) ? tab : 'armies';
      if (f) st.faction = f;
      st.det = d || '';
    }
    if (st.book) render();
  }

  document.querySelectorAll('#tabs button').forEach(b => (b.onclick = () => (location.hash = b.dataset.tab)));
  let timer;
  $('#q').oninput = e => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const v = e.target.value.trim();
      history.replaceState(null, '', v ? `#q=${encodeURIComponent(v)}` : `#${st.tab}`);
      st.q = v;
      render();
    }, 150);
  };
  window.addEventListener('hashchange', fromHash);
  fromHash();
  Dictionary.load(getJson)
    .then(book => {
      st.book = book;
      render();
    })
    .catch(err => ($('#view').innerHTML = `<p class="hint">Couldn't load the dictionary: ${esc(err.message)}</p>`));
})();
