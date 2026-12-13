/**
 * Start-up. Loaded last.
 */
boot();
loadBook();
document.querySelectorAll('#voice button').forEach(b => {
  b.setAttribute('aria-pressed', String(b.dataset.voice === voice));
  b.onclick = () => setVoice(b.dataset.voice);
});
$('#foot').textContent =
  'Rings show wounds left; dashed lines are moves and shots, arrows are charges, stars are fights. The ring round each objective is its 3" control range.';
try {
  window.claude &&
    window.claude.use &&
    window.claude
      .use('downloads')
      .then(d => {
        if (d) {
          DL = d;
          $('#dl').classList.remove('hide');
        }
      })
      .catch(() => {});
} catch (e) {}
