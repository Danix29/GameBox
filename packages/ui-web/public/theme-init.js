// Runs before the first paint. Keep the key and the rules in sync with src/lib/preferences-storage.ts,
// and the colors with src/lib/skins.ts.
(function () {
  var GROUNDS = {
    editorial: '#ffffff',
    shelf: '#dcdad6',
    hand: '#6d1330',
    billboard: '#04213a',
    islands: '#0f63a8',
    pieces: '#ffffff',
    glass: '#ffd7a3',
    showcase: '#f3f1f8',
    riso: '#ffffff',
    cartridge: '#5d3fd3',
    snack: '#ffdbe7',
  };
  var saved = {};
  try {
    saved = JSON.parse(localStorage.getItem('gamebox:preferences') || '{}') || {};
  } catch (_) {
    // Blocked or corrupt storage: as if nothing had been chosen.
  }
  var hasTheme = saved.theme === 'light' || saved.theme === 'dark' || saved.theme === 'oled';
  var followsSystem = saved.followsSystem === true || !hasTheme;
  var isDark = followsSystem ? matchMedia('(prefers-color-scheme: dark)').matches : saved.theme !== 'light';
  var hasSkin = typeof saved.skin === 'string' && Object.prototype.hasOwnProperty.call(GROUNDS, saved.skin);
  var skin = hasSkin ? saved.skin : 'editorial';
  var color = isDark ? '#000000' : GROUNDS[skin];
  var root = document.documentElement;
  root.dataset.theme = isDark ? 'oled' : 'light';
  root.dataset.skin = skin;
  root.style.backgroundColor = color;
  document.querySelector('meta[name="theme-color"]').content = color;
  if (saved.uiMode === 'advanced') root.dataset.uiMode = 'advanced';
})();
