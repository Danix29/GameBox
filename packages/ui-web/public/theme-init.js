// Runs before the first paint. Keep the key and colors in sync with src/lib/preferences-storage.ts.
(function () {
  var colors = { light: '#e6eeff', dark: '#171a3d', oled: '#000000' };
  try {
    var saved = JSON.parse(localStorage.getItem('gamebox:preferences') || '{}');
    var root = document.documentElement;
    if (Object.hasOwn(colors, saved.theme)) {
      root.dataset.theme = saved.theme;
      document.querySelector('meta[name="theme-color"]').content = colors[saved.theme];
    }
    if (saved.uiMode === 'advanced') root.dataset.uiMode = 'advanced';
  } catch (_) {
    // Blocked or corrupt storage: the defaults in index.html apply.
  }
})();
