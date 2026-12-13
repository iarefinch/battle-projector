/**
 * Game library: the repo's games plus games saved on the save service (js/game-index.js);
 * opens a game by id and keeps ?game= in the URL.
 * ?sim=1 opens the simulated game the simulator page left in this browser (localStorage SIM_KEY).
 */
const SIM_KEY = 'battle-projector-sim';
async function getJSON(u) {
  const r = await fetch(u, { cache: 'no-cache' });
  if (!r.ok) throw new Error(u + ' (' + r.status + ')');
  return r.json();
}
/** Open a game from the library by id (or the newest), and put its id in the URL. */
async function openGame(id) {
  const g = GAMES.find(x => x.id === id) || GAMES[0];
  if (!g) throw new Error('No games found.');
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
    await refreshGames();
    const sel = $('#gamepick');
    sel.onchange = () => (sel.value === SIM_KEY ? openSim() : openGame(sel.value)).catch(e => alertMsg(e));
    if (new URLSearchParams(location.search).get('sim')) await openSim();
    else await openGame(new URLSearchParams(location.search).get('game'));
  } catch (e) {
    alertMsg(e);
  }
  if (G) requestAnimationFrame(tick);
}
/** (Re)read every game and fill the picker; games saved on the server are marked. */
async function refreshGames() {
  GAMES = await GameIndex.list();
  const sel = $('#gamepick'),
    current = sel.value;
  const sim = [...sel.options].find(o => o.value === SIM_KEY);
  sel.innerHTML = GAMES.map(
    g =>
      `<option value="${esc(g.id)}">${esc(g.date)} · ${esc(g.title)}${g.source === 'saved' ? ' (saved)' : ''}</option>`,
  ).join('');
  if (sim) sel.prepend(sim);
  if (current) sel.value = current;
  $('#pickwrap').style.display = GAMES.length > 1 || sim ? '' : 'none';
}
/** Open the simulated game saved by sim.html, and add it to the picker. */
async function openSim() {
  let game = null;
  try {
    game = JSON.parse(localStorage.getItem(SIM_KEY));
  } catch (e) {
    game = null;
  }
  if (!game) throw new Error('No simulated game found in this browser. Run one on the Simulator page first.');
  const sel = $('#gamepick');
  if (![...sel.options].some(o => o.value === SIM_KEY)) {
    sel.insertAdjacentHTML(
      'afterbegin',
      `<option value="${SIM_KEY}">Simulated · ${esc(game.meta.title)}</option>`,
    );
  }
  $('#pickwrap').style.display = '';
  SEED = game;
  load(clone(SEED));
  setView('watch');
  sel.value = SIM_KEY;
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
