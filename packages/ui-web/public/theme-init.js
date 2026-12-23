// Runs before the first paint. Keep the key, colors and rules in sync with src/lib/preferences-storage.ts.
(function () {
  var saved = {};
  try {
    saved = JSON.parse(localStorage.getItem('gamebox:preferences') || '{}') || {};
  } catch (_) {
    // Blocked or corrupt storage: as if nothing had been chosen.
  }
  var hasTheme = saved.theme === 'light' || saved.theme === 'dark' || saved.theme === 'oled';
  var followsSystem = saved.followsSystem === true || !hasTheme;
  var isDark = followsSystem ? matchMedia('(prefers-color-scheme: dark)').matches : saved.theme !== 'light';
  var root = document.documentElement;
  root.dataset.theme = isDark ? 'oled' : 'light';
  document.querySelector('meta[name="theme-color"]').content = isDark ? '#000000' : '#ffffff';
  if (saved.uiMode === 'advanced') root.dataset.uiMode = 'advanced';
})();
