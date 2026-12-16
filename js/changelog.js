/**
 * Changelog page, for admins: renders data/changelog.json (through api/changelog.php) as a timeline grouped by month,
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

  /** Instead of the log: why there's nothing to see. */
  function message(text) {
    data = null;
    $('#summary').textContent = '';
    $('#filters').innerHTML = '';
    $('#log').innerHTML = `<p class="sub">${esc(text)}</p>`;
  }

  /** The service only hands the changelog to an admin (api/changelog.php). Runs again on login and logout. */
  async function load() {
    const { available, user } = await Api.status();
    if (!available) return message("The changelog is for the site's admin, on the site where they can log in.");
    if (!user) return message("The changelog is for the site's admin. Log in to see it.");
    if (user.role !== 'admin') return message("The changelog is for the site's admin.");
    try {
      data = await Api.changelog();
      data.entries.sort((a, b) => b.date.localeCompare(a.date));
      if (area !== 'all' && !data.entries.some(x => x.area === area)) area = 'all';
      renderSummary();
      renderFilters();
      renderLog();
    } catch (e) {
      message(`Couldn't load the changelog: ${e.message}`);
    }
  }
  window.addEventListener('account-changed', load);
  load();
})();
