/**
 * Core helpers and shared state.
 * Loaded first: every other script reads these globals.
 * State: G = the loaded game (normalised), U = units by id, fi = current frame index,
 * p = progress through the current frame (0..1), view = active tab.
 */
const $ = s => document.querySelector(s);
/** Escape text for safe use inside HTML. */
const esc = s =>
  String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
/** Deep copy of plain JSON data. */
const clone = o => JSON.parse(JSON.stringify(o));
/** SEED: the game as loaded from its file (for "Reload this game"); GAMES: entries of games/index.json. */
let SEED = null,
  GAMES = [];
/** RM: the visitor asked for reduced motion; PH: phase names offered in the builder; KINDS: event kinds; DKEY: localStorage key of the builder draft. */
const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const PH = ['Deployment', 'Command', 'Movement', 'Shooting', 'Charge', 'Fight', 'End of turn'];
const KINDS = BattleFormat.EVENT_KINDS;
const DKEY = 'battle-replay-draft';
/**
 * Shared viewer state:
 * G game, U units by id, fi frame index, p progress through the frame (0..1), playing/speed playback,
 * view active tab, sel selected unit (builder), last previous animation time, drag unit being dragged,
 * feedKey last rendered feed, DL download helper when the host offers one, view3d/showPhoto/camMode display
 * options, T three.js state (null until 3D is opened), lastImg photo currently drawn.
 */
let G,
  U = {},
  fi = 0,
  p = 1,
  playing = false,
  speed = 1,
  view = 'watch',
  sel = null,
  last = 0,
  drag = null,
  feedKey = '',
  DL = null,
  view3d = false,
  showPhoto = true,
  T = null,
  camMode = 'over',
  lastImg = null;
