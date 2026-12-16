/**
 * Site-wide disclaimer. Fills every <footer class="site-footer"> on the page, so the wording
 * lives in one place. Needs css/site-footer.css. Policy behind it: docs/content-rules.md.
 */
(function () {
  'use strict';

  const YEAR = new Date().getFullYear();
  const RULES = 'https://github.com/iarefinch/battle-projector/blob/main/docs/content-rules.md';

  const html = `
    <p><strong>Unofficial fan-made tool.</strong> Battle Projector is a hobby project for our own games.
    It is not affiliated with, endorsed, sponsored or approved by Games Workshop, and it is free and non-commercial.</p>
    <p>Warhammer 40,000, its factions, units, characters and all associated names and marks are trademarks of
    Games Workshop Limited, used here without permission. No challenge to their status is intended.</p>
    <p>Unit data on this site is typed in by players or read from their own army lists. Rules are always paraphrased, never copied,
    and no Games Workshop artwork or official rules text is used. They may contain mistakes or be out of date:
    always check the official Warhammer 40,000 app or your codex.<span class="admin-only"> <a href="${RULES}" target="_blank" rel="noopener">Content rules</a>.</span></p>
    <p class="fine">© ${YEAR} Battle Projector contributors · Game photos and reports belong to the players who made them.</p>`;

  document.querySelectorAll('footer.site-footer').forEach(f => {
    f.innerHTML = `<div class="site-footer-inner">${html}</div>`;
  });
})();
