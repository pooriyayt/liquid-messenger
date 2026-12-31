const key = 'liquid-web-a-primary-v1';
function uniqueId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(18)), (n) => n.toString(16).padStart(2, '0')).join('');
}
const id = uniqueId();
const parked = key + '-park';
const exception = key + '-chat';
const send = (type: string) => localStorage.setItem(key, JSON.stringify({ type, id, time: Date.now() }));

export function openChatTab(hashUrl: string) {
  const url = new URL(hashUrl, location.href);
  const ticket = uniqueId();
  sessionStorage.setItem(ticket, JSON.stringify({ hash: url.hash, expires: Date.now() + 15000 }));
  url.searchParams.set('lcChatTab', ticket);
  window.open(url.href, '_blank');
  sessionStorage.removeItem(ticket);
}

function isChatTab() {
  const url = new URL(location.href);
  const ticket = url.searchParams.get('lcChatTab');
  if (ticket) {
    url.searchParams.delete('lcChatTab');
    history.replaceState(history.state, '', url);
    if (/^[a-f0-9-]{36}$/.test(ticket)) {
      const proof = JSON.parse(sessionStorage.getItem(ticket) || 'null');
      sessionStorage.removeItem(ticket);
      if (proof?.hash === url.hash && proof.expires > Date.now()) {
        sessionStorage.setItem(exception, '1');
        return true;
      }
    }
  }
  const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
  if (nav?.type === 'reload' && sessionStorage.getItem(exception)) return true;
  sessionStorage.removeItem(exception);
  return false;
}

function showBlocked() {
  const screen = document.createElement('div');
  screen.id = 'lc-tab-block';
  screen.dir = 'rtl';
  screen.style.cssText = 'position:fixed;inset:0;display:grid;place-items:center;background:#101014;color:#fafafa;z-index:2147483647;font:16px/1.9 Tahoma,sans-serif';
  screen.innerHTML = '<section style="max-width:24rem;padding:2rem;text-align:center"><b style="font-size:1.4rem">لیکویید چت در تب دیگری باز است</b><p style="color:#bdbcc5;margin:1rem 0 1.6rem">برای ادامه در این تب، تب قبلی را ببند یا فعالیت را به اینجا منتقل کن.</p><button style="background:#8774ed;color:white;padding:.8rem 1.7rem;border-radius:2rem;cursor:pointer;font:inherit">ادامه در این تب</button></section>';
  document.body.appendChild(screen);
  const button = screen.querySelector('button')!;
  button.onclick = () => {
    button.disabled = true;
    send('take');
    if (navigator.locks) {
      void navigator.locks.request(key, { signal: AbortSignal.timeout(5000) }, () => location.reload())
        .catch(() => { button.disabled = false; });
    } else setTimeout(() => location.reload(), 450);
  };
  button.focus();
  return false;
}

const chatTab = isChatTab();
export async function claimLiquidTab() {
  if (chatTab) {
    window.addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });
    return true;
  }
  if (sessionStorage.getItem(parked)) {
    sessionStorage.removeItem(parked);
    return showBlocked();
  }
  let owner = false;
  let answered = false;
  window.addEventListener('storage', (e) => {
    if (e.key !== key || !e.newValue) return;
    const msg = JSON.parse(e.newValue);
    if (msg.type === 'alive') answered = true;
    if (!owner) return;
    if (msg.type === 'ping') send('alive');
    if (msg.type === 'take') {
      owner = false;
      sessionStorage.setItem(parked, '1');
      location.reload();
    }
  });
  if (navigator.locks) {
    owner = await new Promise<boolean>((resolve) => {
      void navigator.locks.request(key, { ifAvailable: true }, (lock) => {
        resolve(Boolean(lock));
        if (lock) return new Promise<void>((release) => {
          window.addEventListener('pagehide', () => release(), { once: true });
        });
        return undefined;
      }).catch(() => resolve(false));
    });
  } else {
    send('ping');
    await new Promise((resolve) => setTimeout(resolve, 220));
    owner = !answered && JSON.parse(localStorage.getItem(key) || '{}').id === id;
  }
  if (!owner) return showBlocked();
  window.addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });
  return true;
}
