/**
 * Replays library (index.html): every game (the repo's games/index.json plus games saved on the save
 * service, through js/game-index.js) as cards to search and filter by army, player and year, a page at a
 * time. A card opens the game in the replay viewer (replay.html?game=<id>). Filters live in the URL so a
 * filtered list can be shared. The index holds only summaries, so this stays quick as games pile up.
 */
(function () {
  'use strict';

  const $ = s => document.querySelector(s);
  const PAGE = 12; // cards per "page"; Show more adds another
  const SIM_KEY = 'battle-projector-sim'; // the simulator's last game (js/sim-page.js)
  const esc = s =>
    String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const st = { all: [], shown: PAGE };
  const FILTERS = ['q', 'army', 'player', 'year', 'sort'];

  /** Distinct, sorted, non-empty values. */
  const uniq = xs => [...new Set(xs.filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const fill = (sel, label, values) =>
    ($(sel).innerHTML = `<option value="">${label}</option>` + values.map(v => `<option>${esc(v)}</option>`).join(''));

  /** Does a game match the search words and filters? */
  function matches(g, f) {
    const hay = [g.title, g.mission, g.deployment, ...(g.factions || []), ...(g.players || []), ...(g.detachments || [])]
      .join(' ')
      .toLowerCase();
    return (
      f.q
        .toLowerCase()
        .split(/\s+/)
        .every(w => !w || hay.includes(w)) &&
      (!f.army || (g.factions || []).includes(f.army)) &&
      (!f.player || (g.players || []).includes(f.player)) &&
      (!f.year || String(g.date).startsWith(f.year))
    );
  }

  /** One game as a card: armies and score (winner first in bold), date, mission, players. */
  function card(g) {
    const s = g.score || [];
    const side = (k, i) => `<div class="side${g.winner === k ? ' won' : ''}">
      <span class="army">${esc((g.factions || [])[i] || '?')}</span><span class="vp">${s[i] ?? ''}</span>
      <span class="who">${esc([(g.players || [])[i], (g.detachments || [])[i]].filter(Boolean).join(' · '))}</span></div>`;
    return `<a class="game" href="replay.html?game=${encodeURIComponent(g.id)}">
      <span class="date">${esc(g.date)}${g.source === 'saved' ? ' · <span class="tag">saved</span>' : ''}</span>
      ${side('a', 0)}${side('b', 1)}
      <span class="mission">${esc([g.mission, g.deployment].filter(Boolean).join(' · '))}</span></a>`;
  }

  function current() {
    const f = {};
    for (const k of FILTERS) f[k] = $('#' + k).value;
    return f;
  }

  function render() {
    const f = current();
    const list = st.all.filter(g => matches(g, f));
    if (f.sort === 'old') list.reverse();
    const n = Math.min(st.shown, list.length);
    $('#games').innerHTML = list.slice(0, n).map(card).join('') || '<p class="hint">No games match.</p>';
    $('#count').textContent = `${list.length} game${list.length === 1 ? '' : 's'}${list.length < st.all.length ? ` of ${st.all.length}` : ''}`;
    $('#more').hidden = n >= list.length;
    $('#more').textContent = `Show more (${list.length - n} left)`;
    // Keep the filters in the URL.
    const u = new URL(location.href);
    for (const k of FILTERS) {
      if (f[k] && !(k === 'sort' && f[k] === 'new')) u.searchParams.set(k, f[k]);
      else u.searchParams.delete(k);
    }
    history.replaceState(null, '', u);
  }

  /** A card for the simulator's last game, if this browser has one. */
  function simCard() {
    let g = null;
    try {
      g = JSON.parse(localStorage.getItem(SIM_KEY));
    } catch {}
    if (!g || !g.meta) return;
    $('#sim').innerHTML = `<a class="game sim" href="replay.html?sim=1"><span class="date">Your last simulated game</span>
      <span class="army">${esc(g.meta.title)}</span><span class="mission">From the Simulator, in this browser only</span></a>`;
  }

  async function load() {
    st.all = await GameIndex.list();
    fill('#army', 'All armies', uniq(st.all.flatMap(g => g.factions || [])));
    fill('#player', 'All players', uniq(st.all.flatMap(g => g.players || [])));
    fill('#year', 'All years', uniq(st.all.map(g => String(g.date).slice(0, 4))).reverse());
    const q = new URLSearchParams(location.search);
    for (const k of FILTERS) if (q.get(k)) $('#' + k).value = q.get(k);
    render();
  }

  for (const k of FILTERS)
    $('#' + k).addEventListener(k === 'q' ? 'input' : 'change', () => {
      st.shown = PAGE;
      render();
    });
  $('#more').onclick = () => {
    st.shown += PAGE;
    render();
  };
  // Logging in or out changes which saved games are listed.
  window.addEventListener('account-changed', load);
  simCard();
  load().catch(e => ($('#games').innerHTML = `<p class="msg err">Couldn't load the replays: ${esc(e.message)}</p>`));
})();
