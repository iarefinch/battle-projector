/**
 * Unit card in the replay viewer: tap a unit on the board or in a roster to see what it is, from the
 * game's army list (models, wargear, warlord, enhancements) and the army's data in data/armies/
 * (what the enhancement does, the army's detachment rule), with its state at the current moment.
 * Unit stats will show here once the army's datasheets are typed in on the Armies page.
 * Uses the viewer's shared state (G, U, sel, F) and the dictionary loaded by js/commentary.js (BOOK).
 */
function unitEntries(u) {
  const list = G.sides[u.side] && G.sides[u.side].list;
  return ((list && list.units) || []).filter((_, i) => (u.list || []).includes(i));
}
/** The card for the selected unit, or nothing. */
function drawUnitCard() {
  const box = $('#unitcard');
  const u = sel && U[sel];
  box.classList.toggle('hide', !u || view === 'edit');
  if (!u || view === 'edit') return;
  const side = G.sides[u.side] || {},
    army = side.faction || '',
    det = side.detachment || '';
  const armyId = window.Dictionary ? Dictionary.slug(army) : '';
  const c = F().units[u.id];
  const state = !c ? 'Not on the table yet' : c.w <= 0 ? 'Destroyed' : c.r ? 'In reserve' : `${c.w} of ${u.w} wounds left${c.m ? `, ${c.m} model${c.m === 1 ? '' : 's'}` : ''}`;
  const entries = unitEntries(u);
  const find = (name, kinds) => BOOK && BOOK.find(name, { faction: army, detachment: det, kinds });
  const entryHtml = e => {
    const models = (e.models || []).map(m => `${m.count} ${m.name}`).join(', ');
    const gear = [...(e.wargear || []), ...(e.models || []).flatMap(m => m.wargear || [])]
      .map(w => w.name)
      .filter((w, i, a) => a.indexOf(w) === i);
    const enh = (e.enhancements || [])
      .map(n => {
        const x = find(n, ['enhancement']);
        return `<li><b>${esc(n)}</b>${x ? ` (${x.pts} pts): ${esc(x.text)}` : ''}</li>`;
      })
      .join('');
    return `<div class="uc-entry"><h4>${esc(e.name)}${e.points ? ` <span class="hint">${e.points} pts</span>` : ''}${e.warlord ? ' <span class="uc-badge">Warlord</span>' : ''}</h4>
      ${models ? `<p>${esc(models)}</p>` : ''}${gear.length ? `<p class="hint">${esc(gear.join(', '))}</p>` : ''}
      ${enh ? `<ul class="uc-enh">${enh}</ul>` : ''}</div>`;
  };
  const d = BOOK && det ? BOOK.detachment(army, det) : null;
  box.innerHTML = `<div class="uc-head"><span class="chip" style="background:${col(u.side)}">${esc(u.label)}</span>
    <h3>${esc(u.name)}</h3><button class="btn small" id="uc-close" aria-label="Close unit card">✕</button></div>
    <p class="uc-state">${esc(state)}${u.pts ? ` · ${u.pts} pts` : ''}</p>
    ${entries.length ? entries.map(entryHtml).join('') : '<p class="hint">Not linked to an army list entry.</p>'}
    ${d ? `<p class="uc-det"><b>${esc(army)} · ${esc(d.name)}:</b> ${esc(d.rule.name)}. ${esc(d.rule.effect)}</p>` : ''}
    <p class="hint">Stats and weapons show here once ${esc(army || 'this army')}'s datasheets are typed in.
    <a href="armies.html?army=${esc(armyId)}&view=${d ? 'detachments&det=' + esc(d.id) : 'army'}">${esc(army || 'Army')} rules ›</a></p>`;
  $('#uc-close').onclick = () => {
    sel = null;
    feedKey = '';
    render();
  };
}
