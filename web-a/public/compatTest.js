// Liquid Chat Web A compatibility check (no Telegram links, works cleanly on shared hosts).
function compatTest() {
  var isCompatible = (
    typeof Promise !== 'undefined'
    && typeof window.fetch !== 'undefined'
    && typeof Object.fromEntries !== 'undefined'
    && typeof window.ResizeObserver !== 'undefined'
    && typeof window.Intl !== 'undefined'
    && typeof BigInt !== 'undefined'
  );

  if (isCompatible || (window.localStorage && window.localStorage.getItem('tt-ignore-compat'))) {
    window.isCompatTestPassed = true;
    return;
  }

  document.title = 'Liquid Chat - Unsupported Browser';
  document.body.setAttribute('style', 'height:100%;margin:0;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;text-align:center;');
  document.body.innerHTML = '<div><h3>Your browser is outdated</h3><p>Please update your browser or <a href="../chat.php?classic=1">open Liquid Chat Classic</a>.</p></div>';
}

compatTest();
