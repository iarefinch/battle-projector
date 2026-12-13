/**
 * Where edits from the Units and Rules pages are saved: to the save service for everyone when
 * logged in on our own hosting, otherwise in this browser (js/drafts.js).
 *
 *   await Store.save(path, json)      a changed or new file
 *   await Store.revert(path)          back to the repo's version
 *   await Store.remove(path, inRepo)  delete a unit or army
 *   Store.shared()                    true when saves go to the server
 */
const Store = (() => {
  'use strict';

  const shared = () => !!Api.user();

  return {
    shared,
    async save(path, json) {
      if (shared()) {
        await Api.changes.save(path, json);
        Drafts.revert(path);
      } else Drafts.set(path, json);
    },
    async revert(path) {
      if (shared()) await Api.changes.revert(path);
      Drafts.revert(path);
    },
    async remove(path, inRepo) {
      if (shared()) {
        if (inRepo) await Api.changes.save(path, null);
        else await Api.changes.revert(path);
        Drafts.revert(path);
      } else Drafts.remove(path, inRepo);
    },
    /** Send this browser's unsaved changes to the server for everyone, then forget them here. */
    async shareDrafts() {
      const d = Drafts.all();
      for (const [path, json] of Object.entries(d.files)) await Api.changes.save(path, json);
      for (const path of d.deleted) await Api.changes.save(path, null);
      Drafts.clear();
    },
  };
})();
