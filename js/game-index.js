/**
 * Every game the pages can open: the repo's games/index.json plus games saved on the save
 * service (when it's there). A saved game with the same id as a repo game replaces it.
 *
 *   await GameIndex.list() → [{ id, title, date, file, source: 'repo' | 'saved', factions?, score? }], newest first
 * `file` is what to fetch: games/<id>.json or api/games.php?id=<id>.
 */
const GameIndex = (() => {
  'use strict';

  async function list() {
    const byId = new Map();
    try {
      const r = await fetch('games/index.json', { cache: 'no-cache' });
      if (r.ok) for (const g of (await r.json()).games || []) byId.set(g.id, { ...g, source: 'repo' });
    } catch (e) {
      /* opened from disk */
    }
    if (typeof Api !== 'undefined' && (await Api.status()).available) {
      try {
        for (const g of await Api.games.list()) {
          byId.set(g.id, { ...g, file: `api/games.php?id=${encodeURIComponent(g.id)}`, source: 'saved' });
        }
      } catch (e) {
        /* service down: repo games only */
      }
    }
    return [...byId.values()].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  }

  return { list };
})();
