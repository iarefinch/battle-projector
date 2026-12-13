/**
 * Game library: reads games/index.json, opens a game by id, keeps ?game= in the URL.
 */
async function getJSON(u) {
  const r = await fetch(u, { cache: 'no-cache' });
  if (!r.ok) throw new Error(u + ' (' + r.status + ')');
  return r.json();
}
/** Open a game from the library by id (or the newest), and put its id in the URL. */
async function openGame(id) {
  const g = GAMES.find(x => x.id === id) || GAMES[0];
  if (!g) throw new Error('No games listed in games/index.json.');
  SEED = await getJSON(g.file);
  load(clone(SEED));
  setView('watch');
  $('#gamepick').value = g.id;
  const u = new URL(location.href);
  u.searchParams.set('game', g.id);
  history.replaceState(null, '', u);
}
/** Read the game library, fill the game picker and open the game named in ?game=. */
async function boot() {
  try {
    const idx = await getJSON('games/index.json');
    GAMES = (idx.games || []).slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
    const sel = $('#gamepick');
    sel.innerHTML = GAMES.map(
      g => `<option value="${esc(g.id)}">${esc(g.date)} · ${esc(g.title)}</option>`,
    ).join('');
    $('#pickwrap').style.display = GAMES.length > 1 ? '' : 'none';
    sel.onchange = () => openGame(sel.value).catch(e => alertMsg(e));
    await openGame(new URLSearchParams(location.search).get('game'));
  } catch (e) {
    alertMsg(e);
  }
  if (G) requestAnimationFrame(tick);
}
/** Show a loading problem in the page title area. */
function alertMsg(e) {
  $('#title').textContent = 'Could not load the game';
  $('#subtitle').textContent =
    e.message +
    (location.protocol === 'file:'
      ? " — open this page through a web server (it can't read the games folder from a local file)."
      : '');
}
