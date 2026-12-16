/**
 * Opening games in the replay viewer (replay.html): ?game=<id> opens a game from the library
 * (the repo's games plus games saved on the save service, js/game-index.js), the newest if none
 * is named. ?sim=1 opens the simulated game the simulator page left in this browser
 * (localStorage SIM_KEY); ?recorded=1 the game the Record page left (RECORDED_KEY, js/record/storage.js).
 * Choosing a game happens on the replays library page (index.html).
 */
const SIM_KEY = 'battle-projector-sim';
const RECORDED_KEY = 'battle-projector-recorded';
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
    const q = new URLSearchParams(location.search);
    if (q.get('sim')) await openSim();
    else if (q.get('recorded')) await openLocal(RECORDED_KEY, 'No recorded game found in this browser. Record one on the Record page first.');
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
const openSim = () => openLocal(SIM_KEY, 'No simulated game found in this browser. Run one on the Simulator page first.');

/** Open a game another page left in this browser's storage. */
async function openLocal(key, missing) {
  let game = null;
  try {
    game = JSON.parse(localStorage.getItem(key));
  } catch (e) {
    game = null;
  }
  if (!game) throw new Error(missing);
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
