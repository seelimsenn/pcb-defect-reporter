// Set before the first paint, so a saved choice never flashes the other theme.
try {
  const saved = localStorage.getItem("theme");
  if (saved) document.documentElement.dataset.theme = saved;
} catch {
  /* private windows may refuse; the page follows the system */
}
