/**
 * Report tab: post-game statistics (damage, kills, points, round scores).
 */
function stats() {
  const lastF = G.frames[G.frames.length - 1],
    A = {},
    kills = [],
    strats = [];
  G.units.forEach(u => (A[u.id] = { u, dmg: 0, kills: 0, ptsK: 0, fate: 'Survived', when: '', by: '' }));
  const evD = G.frames.some(f => f.events.some(e => e.dmg));
  G.frames.forEach(f =>
    f.events.forEach(e => {
      if (evD && e.dmg && A[e.u]) A[e.u].dmg += e.dmg;
      if (e.k === 'kill' && A[e.u]) {
        kills.push({ f, e });
        const v = A[e.u];
        v.fate = 'Destroyed';
        v.when = 'R' + f.round;
        v.by = e.by || '';
        const k = A[e.by];
        if (k) {
          k.kills++;
          k.ptsK += v.u.pts || 0;
        }
      }
      if (e.k === 'strat') strats.push({ f, e });
    }),
  );
  if (!evD)
    G.damage.forEach(d => {
      if (A[d.by]) A[d.by].dmg += d.w;
    });
  G.units.forEach(u => {
    const s = lastF.units[u.id];
    if (s && s.w <= 0 && A[u.id].fate !== 'Destroyed') {
      A[u.id].fate = 'Destroyed';
      A[u.id].when = 'by the end';
    }
  });
  const rounds =
    G.rounds && G.rounds.length
      ? G.rounds.map(s => ({
          r: s.round,
          a: (s.a.primary || 0) + (s.a.secondary || 0),
          b: (s.b.primary || 0) + (s.b.secondary || 0),
          ap: s.a.primary,
          as: s.a.secondary,
          bp: s.b.primary,
          bs: s.b.secondary,
        }))
      : [...new Set(G.frames.map(f => f.round))]
          .filter(r => r > 0)
          .map(r => {
            const f = [...G.frames].reverse().find(x => x.round === r);
            return { r, a: f.vp[0], b: f.vp[1] };
          });
  const fin = (G.meta.result && G.meta.result.score) || [lastF.vp[0], lastF.vp[1]];
  const side = s => {
    const mine = Object.values(A).filter(x => x.u.side === s),
      theirs = Object.values(A).filter(x => x.u.side !== s);
    return {
      mine,
      lost: mine.filter(x => x.fate === 'Destroyed'),
      ptsLost: mine.filter(x => x.fate === 'Destroyed').reduce((t, x) => t + (x.u.pts || 0), 0),
      ptsDes: theirs.filter(x => x.fate === 'Destroyed').reduce((t, x) => t + (x.u.pts || 0), 0),
      dmg: mine.reduce((t, x) => t + x.dmg, 0),
      mvp: [...mine].sort((x, y) => y.dmg - x.dmg || y.ptsK - x.ptsK)[0],
      strats: strats.filter(x => (x.e.side || (U[x.e.u] && U[x.e.u].side)) === s).length,
    };
  };
  let worst = { a: 0, b: 0 };
  rounds.forEach(r => {
    worst.a = Math.min(worst.a, r.a - r.b);
    worst.b = Math.min(worst.b, r.b - r.a);
  });
  return { A, kills, strats, rounds, fin, sa: side('a'), sb: side('b'), worst };
}
/**
 * Build the Report tab from the whole game: result, points and units destroyed, damage per unit,
 * round-by-round scores, MVPs and a text summary to copy.
 */
function drawReport() {
  const S = stats(),
    w = S.fin[0] > S.fin[1] ? 'a' : S.fin[1] > S.fin[0] ? 'b' : '',
    ws = w === 'a' ? S.sa : S.sb,
    back = w ? -S.worst[w] : 0;
  const head = w
    ? `${fac(w)} win ${Math.max(...S.fin)}–${Math.min(...S.fin)}` +
      (back > 0 ? ` after trailing by ${back}` : '')
    : `Draw, ${S.fin[0]}–${S.fin[1]}`;
  const card = (s, x) =>
    x
      ? `<div class="mvp" style="background:${col(s)}"><small>${esc(fac(s))} MVP</small><h3>${esc(x.u.name)}</h3><p>${x.dmg} wounds dealt · ${x.kills} unit${x.kills === 1 ? '' : 's'} destroyed · ${x.ptsK} pts destroyed · ${x.fate === 'Destroyed' ? 'destroyed ' + x.when : 'survived'}</p></div>`
      : '';
  const rows = Object.values(S.A).sort((x, y) => x.u.side.localeCompare(y.u.side) || y.dmg - x.dmg);
  const MR = window.Commentator ? Commentator.create(G, { book: BOOK }).report() : null;
  const booth = MR
    ? `<div class="booth-report"><h3>From the booth</h3>${MR.story.map(t => `<p>${esc(t)}</p>`).join('')}
    <div class="awards">${MR.awards
      .map(
        a =>
          `<div class="award" style="border-color:${col(a.side)}"><small>${esc(a.title)}</small><p>${esc(a.text)}</p></div>`,
      )
      .join('')}</div></div>`
    : '';
  $('#report').innerHTML = `<h2 style="font-size:clamp(28px,4vw,40px)">${esc(head)}</h2>${booth}
 <div class="kpis">
  <div class="kpi"><b>${S.sa.ptsDes}</b><span>points destroyed by ${esc(fac('a'))}</span></div>
  <div class="kpi"><b>${S.sb.ptsDes}</b><span>points destroyed by ${esc(fac('b'))}</span></div>
  <div class="kpi"><b>${S.sa.lost.length} / ${S.sa.mine.length}</b><span>${esc(fac('a'))} units lost</span></div>
  <div class="kpi"><b>${S.sb.lost.length} / ${S.sb.mine.length}</b><span>${esc(fac('b'))} units lost</span></div>
  <div class="kpi"><b>${S.sa.dmg} – ${S.sb.dmg}</b><span>wounds dealt</span></div>
  <div class="kpi"><b>${S.sa.strats} – ${S.sb.strats}</b><span>stratagems recorded</span></div></div>
 <div class="mvps">${card('a', S.sa.mvp)}${card('b', S.sb.mvp)}</div>
 <h3>Score by round</h3><div class="legend"><span><i style="background:${col('a')}"></i>${esc(fac('a'))}</span><span><i style="background:${col('b')}"></i>${esc(fac('b'))}</span></div>
 <div class="chart" id="race"><svg></svg></div>
 <div class="scroll"><table class="stack"><thead><tr><th>Round</th><th class="n">${esc(fac('a'))}</th><th class="n">${esc(fac('b'))}</th><th class="n">Gap</th></tr></thead><tbody>
 ${S.rounds.map(r => `<tr><td data-l="Round">${r.r}</td><td class="n" data-l="${esc(fac('a'))}">${r.a}${r.ap != null ? ` <span class="hint">(${r.ap}+${r.as})</span>` : ''}</td><td class="n" data-l="${esc(fac('b'))}">${r.b}${r.bp != null ? ` <span class="hint">(${r.bp}+${r.bs})</span>` : ''}</td><td class="n" data-l="Gap">${r.a - r.b > 0 ? '+' : ''}${r.a - r.b}</td></tr>`).join('')}</tbody></table></div>
 <h3>Units</h3><div class="scroll"><table class="stack"><thead><tr><th>Unit</th><th class="n">Pts</th><th class="n">Wounds dealt</th><th class="n">Kills</th><th class="n">Pts destroyed</th><th>Fate</th></tr></thead><tbody>
 ${rows.map(x => `<tr><td data-l="Unit"><span class="chip" style="background:${col(x.u.side)}">${esc(x.u.label)}</span> ${esc(x.u.name)}</td><td class="n" data-l="Pts">${x.u.pts || '–'}</td><td class="n" data-l="Wounds dealt">${x.dmg}</td><td class="n" data-l="Kills">${x.kills}</td><td class="n" data-l="Pts destroyed">${x.ptsK}</td><td data-l="Fate">${x.fate === 'Destroyed' ? `Destroyed ${esc(x.when)}${x.by ? ' by ' + esc(nm(x.by)) : ''}` : 'Survived'}</td></tr>`).join('')}</tbody></table></div>
 <h3>Kill feed</h3><div class="scroll"><table class="stack"><thead><tr><th>When</th><th>Destroyed</th><th>By</th></tr></thead><tbody>
 ${S.kills.map(k => `<tr><td data-l="When">${esc(ftitle(k.f))}</td><td data-l="Destroyed">${esc(nm(k.e.u))}</td><td data-l="By">${k.e.by ? esc(nm(k.e.by)) : '–'}</td></tr>`).join('')}</tbody></table></div>
 ${S.strats.length ? `<h3>Stratagems</h3><div class="scroll"><table class="stack"><thead><tr><th>When</th><th>Stratagem</th><th>Unit</th><th class="n">CP</th></tr></thead><tbody>${S.strats.map(x => `<tr><td data-l="When">${esc(ftitle(x.f))}</td><td data-l="Stratagem">${esc(x.e.name)}</td><td data-l="Unit">${esc(nm(x.e.u))}</td><td class="n" data-l="CP">${x.e.cp ?? '–'}</td></tr>`).join('')}</tbody></table></div>` : ''}
 <div class="row"><button class="btn pri" id="copyr">Copy report as text</button><span id="rmsg" class="hint"></span></div>
 <p class="hint" style="margin-top:12px">${G.frames.some(f => f.events.some(e => e.dmg)) ? 'Wounds dealt are summed from the wounds recorded on events.' : "Wounds dealt come from the game's damage ledger."} Units destroyed with no kill recorded count as destroyed at the end.</p>`;
  const box = $('#race'),
    sv = box.querySelector('svg'),
    dr = () => {
      const W = box.clientWidth,
        H = box.clientHeight,
        R = [{ r: 0, a: 0, b: 0 }, ...S.rounds],
        mx = Math.max(10, ...R.map(r => Math.max(r.a, r.b))),
        X = i => 36 + ((W - 56) * i) / Math.max(1, R.length - 1),
        Y = v => H - 26 - ((H - 40) * v) / mx;
      let h = '';
      for (let v = 0; v <= mx; v += mx > 60 ? 20 : 10)
        h += `<line x1="36" x2="${W - 20}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="30" y="${Y(v) + 4}" text-anchor="end" font-size="12" fill="var(--mute)">${v}</text>`;
      R.forEach(
        (r, i) =>
          (h += `<text x="${X(i)}" y="${H - 6}" text-anchor="middle" font-size="12" fill="var(--mute)">${r.r ? 'R' + r.r : 'Start'}</text>`),
      );
      ['a', 'b'].forEach(s => {
        h +=
          `<polyline fill="none" stroke="${col(s)}" stroke-width="3" points="${R.map((r, i) => X(i) + ',' + Y(r[s])).join(' ')}"/>` +
          R.map((r, i) => `<circle cx="${X(i)}" cy="${Y(r[s])}" r="4" fill="${col(s)}"/>`).join('');
      });
      sv.innerHTML = h;
    };
  dr();
  new ResizeObserver(dr).observe(box);
  $('#copyr').onclick = async () => {
    const t =
      `# ${head}\n${$('#subtitle').textContent}\n\n` +
      ['a', 'b']
        .map(s => {
          const x = s === 'a' ? S.sa : S.sb;
          return `${fac(s)}: ${x.ptsDes} pts destroyed, ${x.lost.length}/${x.mine.length} units lost, MVP ${x.mvp ? x.mvp.u.name + ' (' + x.mvp.dmg + ' wounds, ' + x.mvp.ptsK + ' pts destroyed)' : '–'}`;
        })
        .join('\n') +
      '\n\nScore by round:\n' +
      S.rounds.map(r => `R${r.r}: ${r.a}–${r.b}`).join('\n') +
      '\n\nKills:\n' +
      S.kills.map(k => `${ftitle(k.f)}: ${nm(k.e.u)}${k.e.by ? ' by ' + nm(k.e.by) : ''}`).join('\n');
    try {
      await navigator.clipboard.writeText(t);
      $('#rmsg').textContent = 'Copied.';
    } catch (e) {
      $('#rmsg').textContent = 'Copy was blocked here.';
    }
  };
}
