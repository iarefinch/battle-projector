/**
 * "Saved games" panel on the Import / export tab: save the open game on the save service so
 * everyone can open it from the replays library, or delete a saved copy. Shown only where the
 * service runs (our own hosting). Uses js/api.js; refreshes the library through refreshGames().
 */
const serverPanel = (() => {
  'use strict';

  const el = () => $('#server');

  function render() {
    if (!el()) return;
    if (!Api.available()) {
      el().classList.add('hide');
      return;
    }
    el().classList.remove('hide');
    const user = Api.user();
    const saved = GAMES.find(g => g.id === (G && G.meta.id) && g.source === 'saved');
    const mayDelete =
      saved &&
      user &&
      (user.role === 'admin' || (saved.updated_by || '').toLowerCase() === user.name.toLowerCase());
    $('#srv-body').innerHTML = !user
      ? '<p class="hint">Log in (top right) to save games for everyone.</p>'
      : `<p class="hint">${
          saved
            ? `Saved by ${esc(saved.updated_by)} on ${esc(String(saved.updated).slice(0, 10))}. Saving again replaces it.`
            : 'This game is not saved on the server yet.'
        }</p>
        <div class="row"><button class="btn pri" id="srv-save">Save this game for everyone</button>
        ${mayDelete ? '<button class="btn" id="srv-del">Delete the saved copy</button>' : ''}</div>`;
    if ($('#srv-save')) $('#srv-save').onclick = save;
    if ($('#srv-del')) $('#srv-del').onclick = remove;
  }

  /**
   * Save today's datasheets and rules with the game, for sides that have an army list and no snapshot
   * yet (js/game-snapshot.js), so the replay keeps showing them after GW changes points or rules.
   */
  async function snapshot(game) {
    if (!['a', 'b'].some(s => game.sides[s] && game.sides[s].list && !game.sides[s].snapshot)) return;
    try {
      GameSnapshot.fromLibrary(game, await Library.load());
    } catch (e) {
      /* the library didn't load: save without; tools/snapshot.js can add it later */
    }
  }

  async function save() {
    const msg = $('#srv-msg');
    const game = clone(G);
    const { errors } = BattleFormat.validate(game);
    if (errors.length) {
      msg.textContent = `Fix first: ${errors.slice(0, 3).join('; ')}`;
      return;
    }
    try {
      await snapshot(game);
      await Api.games.save(game);
      await refreshGames();
      msg.textContent = `Saved “${game.meta.title}”. Everyone can open it from the replays library.`;
    } catch (e) {
      msg.textContent = `Couldn't save: ${e.message}`;
    }
    render();
  }

  async function remove() {
    if (!confirm('Delete the saved copy of this game from the server?')) return;
    try {
      await Api.games.remove(G.meta.id);
      await refreshGames();
      $('#srv-msg').textContent = 'Deleted from the server.';
    } catch (e) {
      $('#srv-msg').textContent = e.message;
    }
    render();
  }

  window.addEventListener('account-changed', render);
  return { render };
})();
