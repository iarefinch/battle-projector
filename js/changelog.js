/**
 * Changelog page: renders data/changelog.json as a timeline grouped by month,
 * with a summary line and filter buttons per area. The area filter is kept in ?area=.
 */
(function () {
  'use strict';

  const $ = s => document.querySelector(s);
  const esc = s =>
    String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const day = d => new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  const month = d =>
    new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });

  let data = null;
  let area = new URLSearchParams(location.search).get('area') || 'all';

  function renderSummary() {
    const e = data.entries;
    const items = e.reduce((n, x) => n + x.items.length, 0);
    const first = e[e.length - 1].date;
    $('#summary').textContent =
      `${e.length} milestones and ${items} changes since ${day(first)} ${first.slice(0, 4)}, newest first.`;
  }

  function renderFilters() {
    const counts = {};
    data.entries.forEach(x => {
      counts[x.area] = (counts[x.area] || 0) + 1;
    });
    const opts = [
      ['all', 'All', data.entries.length],
      ...Object.keys(counts).map(k => [k, data.areas[k] || k, counts[k]]),
    ];
    $('#filters').innerHTML = opts
      .map(
        ([k, label, n]) =>
          `<button type="button" data-area="${esc(k)}" aria-pressed="${k === area}">${esc(label)} <span>${n}</span></button>`,
      )
      .join('');
    $('#filters')
      .querySelectorAll('button')
      .forEach(
        b =>
          (b.onclick = () => {
            area = b.dataset.area;
            const u = new URL(location.href);
            area === 'all' ? u.searchParams.delete('area') : u.searchParams.set('area', area);
            history.replaceState(null, '', u);
            renderFilters();
            renderLog();
          }),
      );
  }

  function renderLog() {
    const shown = data.entries.filter(x => area === 'all' || x.area === area);
    let html = '',
      lastMonth = '';
    for (const x of shown) {
      const m = month(x.date);
      if (m !== lastMonth) {
        html += `${lastMonth ? '</ol>' : ''}<h2>${esc(m)}</h2><ol class="timeline">`;
        lastMonth = m;
      }
      html += `<li class="entry area-${esc(x.area)}">
        <div class="meta"><time datetime="${esc(x.date)}">${esc(day(x.date))}</time><span class="tag">${esc(data.areas[x.area] || x.area)}</span></div>
        <h3>${esc(x.title)}</h3>
        <ul>${x.items.map(i => `<li>${esc(i)}</li>`).join('')}</ul>
      </li>`;
    }
    $('#log').innerHTML = html ? html + '</ol>' : '<p class="sub">Nothing in this area yet.</p>';
  }

  fetch('data/changelog.json', { cache: 'no-cache' })
    .then(r => {
      if (!r.ok) throw new Error(`data/changelog.json (${r.status})`);
      return r.json();
    })
    .then(d => {
      data = d;
      data.entries.sort((a, b) => b.date.localeCompare(a.date));
      if (area !== 'all' && !data.entries.some(x => x.area === area)) area = 'all';
      renderSummary();
      renderFilters();
      renderLog();
    })
    .catch(e => {
      $('#log').innerHTML = `<p class="sub">Couldn't load the changelog: ${esc(e.message)}</p>`;
    });
})();
