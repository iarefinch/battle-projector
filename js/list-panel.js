/**
 * Army lists panel (Import / export tab): paste one or more lists (40k app or New Recruit), check what was read,
 * and attach a list to side A or B of the open game (stored in sides.<a|b>.list). Attaching also links
 * the side's units to list entries (units[].list) where the match is unambiguous.
 * Parsing is done by js/import/list-reader.js and matching by js/list-link.js; this file only handles the panel.
 */
const listPanel = (() => {
  let parsed = []; // lists read from the last paste

  const sideName = s => G.sides[s].faction || (s === 'a' ? 'Side A' : 'Side B');
  const detachments = l => l.detachments.map(d => d.name).join(' / ') || 'no detachment';

  /** One list as a compact table: fielded units with points, models and highlights. */
  function listTable(l) {
    const rows = ListGWApp.fielded(l)
      .map(f => {
        const models = f.units.reduce((n, u) => n + u.modelCount, 0);
        const marks = f.units.flatMap(u => [u.warlord ? 'Warlord' : '', ...u.enhancements]).filter(Boolean);
        return `<tr><td>${esc(f.name)}${marks.length ? `<div class="hint">${esc(marks.join(' · '))}</div>` : ''}</td>
        <td class="n">${models}</td><td class="n">${f.points}</td></tr>`;
      })
      .join('');
    return `<table class="listtbl"><thead><tr><th>Unit</th><th class="n">Models</th><th class="n">Points</th></tr></thead><tbody>${rows}</tbody></table>`;
  }

  function header(l) {
    const size = l.battleSize ? ` of ${l.battleSize.points} (${esc(l.battleSize.name)})` : '';
    return `<h3>${esc(l.name)}</h3>
      <p class="hint">${esc(l.faction)} · ${esc(detachments(l))}${l.forceDisposition ? ' · ' + esc(l.forceDisposition) : ''} · ${l.points} points${size}</p>`;
  }

  /** The lists read from the paste, each with buttons to attach it to a side. */
  function renderPreview() {
    $('#lprev').innerHTML = parsed
      .map(
        (l, i) => `<div class="listcard">
      ${header(l)}
      ${l.warnings.length ? `<ul class="warn">${l.warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}
      ${listTable(l)}
      <div class="row">${BattleFormat.SIDES.map(s => `<button class="btn" data-i="${i}" data-side="${s}">Use for ${esc(sideName(s))}</button>`).join('')}</div>
    </div>`,
      )
      .join('');
    $('#lprev')
      .querySelectorAll('button[data-side]')
      .forEach(b => (b.onclick = () => attach(parsed[+b.dataset.i], b.dataset.side)));
  }

  /** The lists already attached to the open game. */
  function renderAttached() {
    const html = BattleFormat.SIDES.map(s => {
      const l = G.sides[s].list;
      if (!l || !l.units) return `<p class="hint"><b>${esc(sideName(s))}:</b> no list attached.</p>`;
      const units = G.units.filter(u => u.side === s),
        linked = units.filter(u => Array.isArray(u.list)).length;
      return `<details class="listcard"><summary><b>${esc(sideName(s))}:</b> ${esc(l.name)} · ${l.points} points · ${linked} of ${units.length} units linked</summary>
        ${header(l)}${listTable(l)}
        <div class="row"><button class="btn" data-detach="${s}">Remove list</button></div></details>`;
    }).join('');
    $('#lattached').innerHTML = html;
    $('#lattached')
      .querySelectorAll('button[data-detach]')
      .forEach(
        b =>
          (b.onclick = () => {
            const side = b.dataset.detach;
            delete G.sides[side].list;
            G.units.filter(u => u.side === side).forEach(u => delete u.list);
            saveDraft();
            renderAttached();
            renderPreview();
          }),
      );
  }

  function attach(l, side) {
    const copy = JSON.parse(JSON.stringify(l));
    delete copy.warnings; // checks are for the person pasting, not the file
    G.sides[side].list = copy;
    if (!G.sides[side].detachment && copy.detachments.length)
      G.sides[side].detachment = copy.detachments[0].name;
    // Link the board's units to the new list; old links pointed into the previous list, so they go.
    const units = G.units.filter(u => u.side === side);
    units.forEach(u => delete u.list);
    const { links, unmatched } = ListLink.suggest(G, side);
    units.forEach(u => {
      if (links[u.id]) u.list = links[u.id];
    });
    saveDraft();
    renderAttached();
    renderPreview();
    const missing = unmatched.length
      ? ` Not matched: ${unmatched.map(id => (U[id] || {}).name || id).join(', ')}.`
      : '';
    $('#lmsg').innerHTML =
      `<p class="hint">Attached “${esc(l.name)}” to ${esc(sideName(side))} and linked ${units.length - unmatched.length} of ${units.length} units.${esc(missing)} Export the game to keep it.</p>`;
  }

  async function read() {
    const text = $('#lpaste').value;
    $('#lmsg').innerHTML = '';
    try {
      const factions = await Library.load().then(
        L => L.factions,
        () => ({}),
      ); // enhancements are told apart from gear by name
      parsed = ListReader.lists(text, { armies: Object.values(factions).map(f => f.meta) });
    } catch (e) {
      parsed = [];
      $('#lmsg').innerHTML = `<p class="hint">${esc(e.message)}</p>`;
    }
    renderPreview();
  }

  $('#lread').onclick = read;
  return { render: renderAttached };
})();
