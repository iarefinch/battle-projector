/**
 * Opening games in the replay viewer (replay.html): ?game=<id> opens a game from the library
 * (the repo's games plus games saved on the save service, js/game-index.js), the newest if none
 * is named. ?sim=1 opens the simulated game the simulator page left in this browser
 * (localStorage SIM_KEY). Choosing a game happens on the replays library page (index.html).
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
  const u = new URL(location.href);
  u.searchParams.set('game', g.id);
  history.replaceState(null, '', u);
}
/** Read the game library and open the game named in ?game= (or the simulated one, ?sim=1). */
async function boot() {
  try {
    await refreshGames();
    if (new URLSearchParams(location.search).get('sim')) await openSim();
    else await openGame(new URLSearchParams(location.search).get('game'));
  } catch (e) {
    alertMsg(e);
  }
  if (G) requestAnimationFrame(tick);
}
/** (Re)read every game in the library (after saving or deleting one on the server). */
async function refreshGames() {
  GAMES = await GameIndex.list();
}
/** Open the simulated game saved by sim.html. */
async function openSim() {
  let game = null;
  try {
    game = JSON.parse(localStorage.getItem(SIM_KEY));
  } catch (e) {
    game = null;
  }
  if (!game) throw new Error('No simulated game found in this browser. Run one on the Simulator page first.');
  SEED = game;
  load(clone(SEED));
  setView('watch');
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
