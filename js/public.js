(function () {
  var root = document.documentElement;

  function currentMode() {
    return root.getAttribute('data-lc-mode') === 'dark' ? 'dark' : 'light';
  }

  function applyMode(mode) {
    root.setAttribute('data-lc-mode', mode);
    try { localStorage.setItem('lc_public_mode', mode); } catch (e) {}
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', mode === 'dark' ? '#0e1621' : '#6ea9d4');
    document.querySelectorAll('[data-theme-label]').forEach(function (el) {
      el.textContent = mode === 'dark' ? 'Dark' : 'Light';
    });
    document.querySelectorAll('[data-theme-toggle]').forEach(function (btn) {
      btn.setAttribute('aria-pressed', mode === 'dark' ? 'true' : 'false');
    });
  }

  applyMode(currentMode());

  document.querySelectorAll('[data-theme-toggle]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      applyMode(currentMode() === 'dark' ? 'light' : 'dark');
    });
  });

  document.querySelectorAll('[data-toggle-pass]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var el = document.getElementById(btn.getAttribute('data-toggle-pass'));
      if (!el) return;
      var show = el.type === 'password';
      el.type = show ? 'text' : 'password';
      btn.setAttribute('aria-pressed', show ? 'true' : 'false');
      btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    });
  });
})();
