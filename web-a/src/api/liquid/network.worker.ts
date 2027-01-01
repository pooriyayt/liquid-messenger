import { protectRequest } from './transport';

// One event cursor per authenticated account, shared by the main and chat windows.
const clients = new Map<MessagePort, { visible: boolean; seen: number }>();
let cursor: number | undefined;
let endpoint = '';
let account = '';
let token = '';
let transportKey = '';
let clock = 0;
let running = false;
let timer = 0;
let failures = 0;
let pending = false;
let lastPresenceFetchAt = 0;
let forcePresence = true;
let activePeerId = 0;

const shared = 'onconnect' in self;
let leader = shared;
let channel: BroadcastChannel | undefined;
let peerActiveUntil = 0;
function broadcast(data: unknown) {
  clients.forEach((_, port) => port.postMessage(data));
  channel?.postMessage({ data });
}
function sendOfflineBeacon() {
  if (!endpoint || !account || !token || !transportKey) return;
  try {
    const params = new URLSearchParams({ action: 'update_status' });
    const exchange = protectRequest({
      token, user_id: Number(account), transport_key: transportKey, transport_clock: clock,
    }, params, 'POST', { status: 'offline' });
    void fetch(endpoint, {
      method: 'POST', body: exchange.body,
      headers: { 'X-Liquid-Account': account, 'X-Dialog-Token': token },
      cache: 'no-store', credentials: 'same-origin', keepalive: true,
    }).catch(() => undefined);
  } catch {
    // ignore beacon errors
  }
}
function coordinate() {
  if (shared || channel) return;
  if (!navigator.locks || typeof BroadcastChannel === 'undefined') {
    leader = true;
    return;
  }
  const key = 'lc-sync-' + account;
  channel = new BroadcastChannel(key);
  channel.onmessage = ({ data }) => {
    if (leader) {
      if (data.visible) peerActiveUntil = Date.now() + 40000;
      if (typeof data.peerId === 'number') activePeerId = data.peerId;
      if (data.wake) { forcePresence = true; schedule(120); }
    } else if (data.data) {
      if (data.data.cursor !== undefined) cursor = data.data.cursor;
      clients.forEach((_, port) => port.postMessage(data.data));
    }
  };
  void navigator.locks.request(key, () => {
    leader = true;
    forcePresence = true;
    schedule(80);
    return new Promise<void>(() => {});
  });
}
function schedule(ms: number) {
  if (!leader) return;
  clearTimeout(timer);
  if (clients.size) timer = self.setTimeout(poll, ms);
}
async function poll() {
  if (running) { pending = true; return; }
  for (const [port, state] of clients) {
    if (Date.now() - state.seen > 150000) clients.delete(port);
  }
  if (!clients.size) return;
  running = true;
  const active = peerActiveUntil > Date.now() || Array.from(clients.values()).some((state) => state.visible);
  const wantPresence = forcePresence || Date.now() - lastPresenceFetchAt >= 15000;
  const url = new URL(endpoint);
  url.searchParams.set('action', 'sync_events');
  url.searchParams.set('presence', active ? 'online' : 'away');
  if (wantPresence) {
    url.searchParams.set('with_presence', '1');
    if (activePeerId > 0) url.searchParams.set('peer_id', String(activePeerId));
  }
  if (cursor === undefined) url.searchParams.set('cursor_only', '1');
  else {
    url.searchParams.set('since', String(cursor));
    url.searchParams.set('limit', '150');
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25000);
  try {
    const exchange = protectRequest({
      token, user_id: Number(account), transport_key: transportKey, transport_clock: clock,
    }, url.searchParams, 'GET');
    const res = await fetch(endpoint, {
      method: 'POST', body: exchange.body,
      headers: { 'X-Liquid-Account': account, 'X-Dialog-Token': token },
      cache: 'no-store', credentials: 'same-origin', signal: controller.signal,
    });
    if (res.status === 401) {
      broadcast({ expired: true });
      clients.clear();
      return;
    }
    if (!res.ok) throw new Error();
    const data = await (await exchange.open(res)).json();
    if (data.success === false) throw new Error();
    const events = Array.isArray(data.events) ? data.events : [];
    const statuses = Array.isArray(data.statuses) ? data.statuses : undefined;
    if (wantPresence && statuses) {
      lastPresenceFetchAt = Date.now();
      forcePresence = false;
    }
    cursor = Math.max(cursor || 0, Number(data.last_event_id || 0), ...events.map((e: any) => Number(e.event_id || 0)));
    failures = 0;
    broadcast({ events, cursor, statuses });
  } catch {
    failures++;
    if (failures >= 2) broadcast({ broken: true });
  } finally {
    clearTimeout(timeout);
    running = false;
    const stillActive = peerActiveUntil > Date.now() || Array.from(clients.values()).some((state) => state.visible);
    schedule(failures ? Math.min(15000, 3000 * failures) : pending ? 200 : stillActive ? 2200 : 6000);
    pending = false;
  }
}
function connect(port: MessagePort) {
  port.onmessage = ({ data }) => {
    if (data.close) {
      clients.delete(port);
      port.close();
      if (!clients.size && leader) {
        sendOfflineBeacon();
      }
      return;
    }
    if (data.account) {
      if (account && account !== data.account) return;
      account = data.account;
      token = data.token;
      transportKey = data.transportKey;
      clock = data.clock;
      endpoint = new URL('./bridge.php', self.location.href).href;
    }
    if (typeof data.peerId === 'number') {
      activePeerId = data.peerId;
    }
    if (!account) return;
    coordinate();
    if (!leader) channel?.postMessage({ visible: data.visible, wake: data.wake, peerId: data.peerId });
    const fresh = !clients.size;
    clients.set(port, { visible: data.visible, seen: Date.now() });
    if (fresh || data.wake) {
      forcePresence = true;
      schedule(80);
    }
  };
}
if (shared) (self as any).onconnect = (e: MessageEvent) => connect(e.ports[0]);
else connect(self as unknown as MessagePort);
