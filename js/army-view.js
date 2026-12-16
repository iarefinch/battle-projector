/**
 * Armies page (armies.html), the army half: tabs for an army's rules, its detachments (rule,
 * enhancements, stratagems) and its units, from data/armies/<army>/army.json. The Units tab (browse and
 * edit datasheets) is js/armies-page.js, which calls ArmyView.show() whenever the army changes.
 * URL: armies.html?army=death-guard&view=army | detachments | units | lists[&det=…][&list=…]
 * (the Lists tab is js/army-lists.js)
 */
const ArmyView = (() => {
  'use strict';

  const $ = s => document.querySelector(s);
  const C = RuleCards;
  const VIEWS = ['army', 'detachments', 'units', 'lists'];
  const q = new URLSearchParams(location.search);
  const st = { view: VIEWS.includes(q.get('view')) ? q.get('view') : null, det: q.get('det') || '', meta: null, id: '' };

  /** Keep the place in the URL so links and reloads come back to it. */
  function remember() {
    const u = new URL(location.href);
    u.searchParams.set('army', st.id);
    u.searchParams.set('view', st.view);
    if (st.view === 'detachments' && st.det) u.searchParams.set('det', st.det);
    else u.searchParams.delete('det');
    history.replaceState(null, '', u);
  }

  const todo = name => `<p class="hint">${C.esc(name)}'s army rules, detachments and stratagems aren't written up yet.
    They're added by hand in our own words<span class="admin-only"> (<a href="https://github.com/iarefinch/battle-projector/blob/main/docs/rules-data.md" target="_blank" rel="noopener">how</a>)</span>.</p>`;

  function renderArmy() {
    const m = st.meta;
    $('#army-rules').innerHTML =
      (m.armyRules || []).length
        ? `<div class="cards">${m.armyRules.map(C.armyRule).join('')}</div>`
        : m.fictional
          ? '<p class="hint">A fictional test army: units only, for the simulator.</p>'
          : todo(m.name);
  }

  function renderDetachments() {
    const m = st.meta,
      ds = m.detachments || [];
    if (!ds.length) {
      $('#view-detachments').innerHTML = m.fictional ? '<p class="hint">No detachments: a fictional test army.</p>' : todo(m.name);
      return;
    }
    const d = ds.find(x => x.id === st.det);
    $('#view-detachments').innerHTML = `<div class="row"><label class="f">Detachment<select id="det">
      <option value="">All detachments</option>${ds
        .map(x => `<option value="${x.id}" ${x.id === st.det ? 'selected' : ''}>${C.esc(x.name)} (${x.dp} DP)</option>`)
        .join('')}</select></label></div>
      ${d ? C.detachment(d) : `<div class="cards">${ds.map(x => C.detachmentSummary(x, `armies.html?army=${st.id}&view=detachments&det=${x.id}`)).join('')}</div>`}
      `;
    $('#det').onchange = e => {
      st.det = e.target.value;
      remember();
      renderDetachments();
    };
    // Detachment links on this page switch in place.
    $('#view-detachments')
      .querySelectorAll('h3 a')
      .forEach(a =>
        a.addEventListener('click', e => {
          e.preventDefault();
          st.det = new URL(a.href).searchParams.get('det');
          remember();
          renderDetachments();
          window.scrollTo({ top: $('#views').offsetTop - 8 });
        }),
      );
  }

  function render() {
    for (const v of VIEWS) $(`#view-${v}`).classList.toggle('hide', v !== st.view);
    document.querySelectorAll('#views button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === st.view)));
    const m = st.meta;
    const n = (m && m.detachments && m.detachments.length) || 0;
    $('#views [data-view=detachments]').textContent = `Detachments${n ? ` (${n})` : ''}`;
    const nl = st.lists || 0;
    $('#views [data-view=lists]').textContent = `Lists${nl ? ` (${nl})` : ''}`;
    if (!m) return;
    renderArmy();
    renderDetachments();
  }

  /** Show an army (its army.json, or the stand-in from the index). unitCount picks the first tab. */
  function show(meta, id, unitCount = 0, listCount = 0) {
    st.lists = listCount;
    const changed = id !== st.id;
    if (changed && st.id) st.det = '';
    st.meta = meta;
    st.id = id;
    if (!st.view || (changed && st.id && !q.get('view')))
      st.view = (meta.armyRules || []).length ? 'army' : unitCount ? 'units' : 'army';
    q.delete('view');
    remember();
    render();
  }

  document.querySelectorAll('#views button').forEach(
    b =>
      (b.onclick = () => {
        st.view = b.dataset.view;
        remember();
        render();
      }),
  );

  return { show };
})();
