/**
 * Rules page (rules.html), the reference half: the Core stratagems and Terms tabs, switching tabs, and
 * search across everything (armies included) through js/dictionary.js. The Weapon & unit rules tab
 * (browse and edit data/rules/rules.json) is js/rules-page.js; both listen to the one search box.
 * Tabs: rules.html?tab=core | terms (default: weapon & unit rules).
 */
(function () {
  'use strict';

  const $ = s => document.querySelector(s);
  const C = RuleCards;
  const TABS = ['rules', 'core', 'terms'];
  const st = { book: null, tab: 'rules', q: '' };
  const getJson = p =>
    fetch(p, { cache: 'no-cache' }).then(r => (r.ok ? r.json() : Promise.reject(new Error(`${p}: ${r.status}`))));

  const has = (q, ...texts) => !q || texts.join(' ').toLowerCase().includes(q);

  function renderCore() {
    const c = st.book.parts.core,
      q = st.q.toLowerCase();
    const shown = c.stratagems.filter(s => has(q, s.name, s.effect, s.when, s.target));
    $('#tab-core').innerHTML = `${q ? '' : `<div class="card"><h3>Using stratagems</h3><ul>${c.general.map(g => `<li>${C.esc(g)}</li>`).join('')}</ul></div>`}
      <div class="cards">${shown.map(C.stratagem).join('') || '<p class="hint">No core stratagems match.</p>'}</div>`;
  }

  function renderTerms() {
    const t = st.book.parts.glossary.terms.filter(x => has(st.q.toLowerCase(), x.term, x.short, x.detail || ''));
    $('#tab-terms').innerHTML =
      [...new Set(t.map(x => x.category))]
        .map(
          c =>
            `<h2 class="section-title">${C.esc(c)}</h2><div class="cards">${t
              .filter(x => x.category === c)
              .map(C.term)
              .join('')}</div>`,
        )
        .join('') || '<p class="hint">No terms match.</p>';
  }

  /** While searching: matches outside the current tab (other tabs and every army). */
  function renderElsewhere() {
    const here = { rules: 'rule', core: 'core-stratagem', terms: 'term' }[st.tab];
    const r = st.q.trim() ? st.book.search(st.q).filter(e => e.kind !== here) : [];
    $('#elsewhere').innerHTML = r.length
      ? `<h2 class="section-title">Also found (${r.length})</h2><div class="cards">${r.slice(0, 40).map(C.result).join('')}</div>`
      : '';
  }

  function render() {
    for (const t of TABS) $(`#tab-${t}`).classList.toggle('hide', t !== st.tab);
    document.querySelectorAll('#tabs button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.tab === st.tab)));
    if (!st.book) return;
    renderCore();
    renderTerms();
    renderElsewhere();
  }

  document.querySelectorAll('#tabs button').forEach(
    b =>
      (b.onclick = () => {
        st.tab = b.dataset.tab;
        const u = new URL(location.href);
        if (st.tab === 'rules') u.searchParams.delete('tab');
        else u.searchParams.set('tab', st.tab);
        u.hash = '';
        history.replaceState(null, '', u);
        render();
      }),
  );
  // The weapon & unit rules list filters itself (js/rules-page.js); this filters the rest.
  $('#q').addEventListener('input', e => {
    st.q = e.target.value;
    render();
  });

  const want = new URLSearchParams(location.search).get('tab');
  if (TABS.includes(want)) st.tab = want;
  render();
  Dictionary.load(getJson)
    .then(book => {
      st.book = book;
      render();
      if (location.hash) document.querySelector(location.hash)?.scrollIntoView();
    })
    .catch(e => ($('#elsewhere').innerHTML = `<p class="msg err">Couldn't load the rules: ${C.esc(e.message)}</p>`));
})();
