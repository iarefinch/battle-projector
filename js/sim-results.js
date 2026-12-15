/**
 * Simulator results view (sim.html): headline, score cards, win split (overall and by who went
 * first), margin histogram, unit survival table and "watch a game" buttons.
 *
 * Pure rendering from the stats SimBatch.run returns; the page wires up the buttons.
 * Colours come from css/sim.css (validated pair); every mark also carries a text label or tooltip.
 */
const SimResults = (() => {
  'use strict';

  const esc = s =>
    String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const fmt = n => (Math.round(n * 10) / 10).toLocaleString('en-GB');

  /** One segmented bar: A wins | draws | B wins, with labels underneath. */
  function split(r, names) {
    const seg = (cls, v, label) =>
      v > 0 ? `<span class="${cls}" style="flex:${v}" data-tip="${esc(label)}: ${fmt(v)}%"></span>` : '';
    return `<div class="split" role="img" aria-label="${esc(names.a)} ${fmt(r.a)}%, draws ${fmt(r.draw)}%, ${esc(names.b)} ${fmt(r.b)}%">
      ${seg('a', r.a, names.a + ' wins')}${seg('d', r.draw, 'Draws')}${seg('b', r.b, names.b + ' wins')}</div>
      <div class="split-labels"><span><span class="key a"></span> ${esc(names.a)} ${fmt(r.a)}%</span>
      <span>Draws ${fmt(r.draw)}%</span><span>${esc(names.b)} ${fmt(r.b)}% <span class="key b"></span></span></div>`;
  }

  /** Histogram of final margins in 10-point buckets, B's big wins on the left, A's on the right. */
  function histogram(stats, names) {
    const max = Math.max(1, ...stats.margin.buckets.map(b => b.count));
    const label = b =>
      (b.from >= 0 ? `${names.a} by ${b.from}–${b.to - 1}` : `${names.b} by ${-b.to + 1}–${-b.from}`)
        .replace(/by 50–59/, 'by 50+')
        .replace(/by -?60.*/, 'by 50+');
    const bars = stats.margin.buckets
      .map(b => {
        const pct = (100 * b.count) / stats.n;
        return `<div class="bar ${b.from >= 0 ? 'a' : 'b'}" tabindex="0" data-tip="${esc(label(b))}: ${b.count} games (${fmt(pct)}%)">
        <i style="height:${(100 * b.count) / max}%"></i></div>`;
      })
      .join('');
    const axis = stats.margin.buckets
      .map(b => `<span>${b.from === -60 ? '−50+' : b.from === 50 ? '50+' : b.from}</span>`)
      .join('');
    return `<div class="hist" role="img" aria-label="Final score margins">${bars}</div><div class="hist-axis">${axis}</div>
      <p class="hint">Final margin (${esc(names.a)} minus ${esc(names.b)}). Left: ${esc(names.b)} won; right: ${esc(names.a)} won. Median ${stats.margin.median > 0 ? '+' : ''}${stats.margin.median}.</p>`;
  }

  /** Table of how often each unit survived the game. */
  function survival(stats, units) {
    const rows = units
      .map(u => {
        const s = stats.survival[u.id] ?? 0;
        return `<tr><td><span class="key ${u.side}"></span> ${esc(u.name)}</td><td class="n">${u.pts}</td>
        <td class="n">${fmt(s)}%<span class="meter"><i style="width:${s}%;background:var(--side-${u.side})"></i></span></td></tr>`;
      })
      .join('');
    return `<table><thead><tr><th>Unit</th><th class="n">Points</th><th class="n">Survives</th></tr></thead><tbody>${rows}</tbody></table>`;
  }

  /** VP each side scored per game with each secondary card (Chapter Approved); nothing with simple scoring. */
  function cards(stats, names) {
    const sides = ['a', 'b'].filter(s => ((stats.cards || {})[s] || []).length);
    if (!sides.length) return '';
    const rows = sides
      .flatMap(s => stats.cards[s].slice(0, 8).map(x => `<tr><td>${esc(names[s])}</td><td>${esc(x.name)}</td><td class="n">${fmt(x.perGame)}</td></tr>`))
      .join('');
    return `<h3 style="margin-top:18px">Secondary cards</h3>
      <table><thead><tr><th>Side</th><th>Card</th><th class="n">VP per game</th></tr></thead><tbody>${rows}</tbody></table>`;
  }

  /** Stratagems each side used, on average per game (js/sim/effects.js); nothing when neither side has any. */
  function strats(stats, names) {
    const sides = ['a', 'b'].filter(s => ((stats.strats || {})[s] || []).length);
    if (!sides.length) return '';
    const rows = sides
      .flatMap(s => stats.strats[s].map(x => `<tr><td>${esc(names[s])}</td><td>${esc(x.name)}</td><td class="n">${fmt(x.perGame)}</td></tr>`))
      .join('');
    return `<h3 style="margin-top:18px">Stratagems used</h3>
      <table><thead><tr><th>Side</th><th>Stratagem</th><th class="n">Per game</th></tr></thead><tbody>${rows}</tbody></table>
      <p class="hint">Used by simple rules when they pay off. Only stratagems written up for the simulator are used.</p>`;
  }

  /**
   * Render into `el`. ctx: { names: {a, b}, units: [all sim units], seconds }.
   * Watch buttons carry data-seed / data-first for the page to handle.
   */
  function render(el, stats, ctx) {
    const { names } = ctx;
    const lead =
      stats.wins.a === stats.wins.b
        ? 'Dead even'
        : stats.wins.a > stats.wins.b
          ? `${names.a} wins ${fmt(stats.wins.a)}%`
          : `${names.b} wins ${fmt(stats.wins.b)}%`;
    const watch = [
      ['typical', 'A typical game'],
      ['bestA', `${names.a}'s best win`],
      ['bestB', `${names.b}'s best win`],
    ]
      .filter(([k]) => stats.watch[k] != null)
      .map(
        ([k, label]) =>
          `<button class="btn" data-seed="${stats.watch[k]}" data-first="${stats.firstOf[stats.watch[k]]}">${esc(label)}</button>`,
      )
      .join('');
    const byFirst = ['a', 'b']
      .filter(s => stats.byFirst[s].n)
      .map(
        s =>
          `<div class="split-row"><h4>${esc(names[s])} first (${stats.byFirst[s].n} games)</h4>${split(stats.byFirst[s], names)}</div>`,
      )
      .join('');

    el.innerHTML = `
      <h2>Results</h2>
      <p class="headline">${esc(lead)} of ${stats.n.toLocaleString('en-GB')} games</p>
      ${ctx.mission ? `<p class="hint">${esc(ctx.mission)}</p>` : ''}
      <div class="cards">
        <div class="card"><div class="v">${fmt(stats.avgVP[0])} – ${fmt(stats.avgVP[1])}</div><div class="l">Average score</div></div>
        <div class="card"><div class="v">${fmt(stats.avgPrimary[0])} – ${fmt(stats.avgPrimary[1])}</div><div class="l">Average primary</div></div>
        <div class="card"><div class="v">${fmt(stats.avgSecondary[0])} – ${fmt(stats.avgSecondary[1])}</div><div class="l">Average ${ctx.mission && /^Chapter/.test(ctx.mission) ? 'secondary' : 'kill points'}</div></div>
        <div class="card"><div class="v">${stats.margin.median > 0 ? '+' : ''}${stats.margin.median}</div><div class="l">Median margin for ${esc(names.a)}</div></div>
      </div>
      <h3>Who wins</h3>
      ${split(stats.wins, names)}
      ${byFirst ? `<h3 style="margin-top:18px">By who goes first</h3>${byFirst}` : ''}
      <h3 style="margin-top:18px">How close the games are</h3>
      ${histogram(stats, names)}
      <h3 style="margin-top:18px">Watch a game</h3>
      <p class="hint">Opens that exact game in the replay viewer, phase by phase.</p>
      <div class="watch">${watch}</div>
      <h3 style="margin-top:18px">Unit survival</h3>
      ${survival(stats, ctx.units)}
      ${cards(stats, names)}
      ${strats(stats, names)}
      <p class="hint">${stats.n.toLocaleString('en-GB')} games, seeds ${stats.seedStart}–${stats.seedStart + stats.n - 1}${ctx.seconds ? `, ${fmt(ctx.seconds)} s` : ''}.</p>`;
  }

  /** One tooltip for every element with data-tip (charts), following the pointer or focus. */
  function tooltips() {
    const tip = document.createElement('div');
    tip.className = 'tip hide';
    document.body.append(tip);
    const showAt = (t, x, y) => {
      tip.textContent = t;
      tip.classList.remove('hide');
      tip.style.left = `${Math.min(x + 12, innerWidth - 250)}px`;
      tip.style.top = `${y + 14}px`;
    };
    document.addEventListener('pointermove', e => {
      const t = e.target.closest && e.target.closest('[data-tip]');
      if (t) showAt(t.dataset.tip, e.clientX, e.clientY);
      else tip.classList.add('hide');
    });
    document.addEventListener('focusin', e => {
      const t = e.target.closest && e.target.closest('[data-tip]');
      if (t) {
        const r = t.getBoundingClientRect();
        showAt(t.dataset.tip, r.left, r.top - 40);
      } else tip.classList.add('hide');
    });
  }

  return { render, tooltips };
})();
