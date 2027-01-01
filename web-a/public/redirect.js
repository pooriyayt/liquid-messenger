// Liquid Chat Web A: no external redirects to telegram.org.
// Automatically recovers browsers trapped on a stale Service Worker cached index.html.
(function () {
  var EXPECTED_ENTRY = 'index-MwgHsJ3T.js';

  function recoverIfStale() {
    var script = document.querySelector('script[type="module"][src*="assets/index-"]');
    var src = script && script.getAttribute('src');
    if (!src || src.indexOf(EXPECTED_ENTRY) !== -1) return;

    var key = 'lc_sw_recover_' + EXPECTED_ENTRY;
    try {
      if (window.sessionStorage && window.sessionStorage.getItem(key)) return;
      if (window.sessionStorage) window.sessionStorage.setItem(key, '1');
    } catch (e) {
      // ignore storage errors
    }

    var tasks = [];
    if ('serviceWorker' in navigator && navigator.serviceWorker.getRegistrations) {
      tasks.push(
        navigator.serviceWorker.getRegistrations()
          .then(function (regs) {
            return Promise.all(regs.map(function (reg) { return reg.unregister(); }));
          })
          .catch(function () { return undefined; }),
      );
    }
    if ('caches' in window && window.caches.delete) {
      tasks.push(window.caches.delete('tt-assets').catch(function () { return false; }));
    }

    Promise.all(tasks).finally(function () {
      var u = new URL(window.location.href);
      u.searchParams.set('lc_v', EXPECTED_ENTRY.replace(/\.js$/, ''));
      window.location.replace(u.toString());
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', recoverIfStale, { once: true });
  } else {
    recoverIfStale();
  }
})();
