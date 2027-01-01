import networkUrl from './network.worker.ts?worker&url';
// Real-time polling sync engine for Liquid Chat Web A (messages, reads, typing, reactions, online/offline).
import type { ApiTypingStatus, ApiUpdate, OnApiUpdate } from '../types';

import { bridgeFetch, getLiquidSession } from './client';
import {
  channelPeerId, groupPeerId, mapMessage, mapMessageReactions, mapTextEnvelope, mapUserStatus, parsePeerId, userPeerId,
} from './mappers';

const ACTIVE_POLL_MS = 2200;
const IDLE_POLL_MS = 6000;
const MAX_BACKOFF_MS = 15000;

let emitUpdate: OnApiUpdate | undefined;
let lastEventId = 0;
let pollTimer: number | undefined;
let isRunning = false;
let isFetching = false;
let errorStreak = 0;
let lastPresenceFetchAt = 0;
let openedChatId: string | undefined;
let onlineListener: (() => void) | undefined;
let offlineListener: (() => void) | undefined;
let visibilityListener: (() => void) | undefined;

function emitPresenceStatuses(statuses?: any[]) {
  if (!emitUpdate || !Array.isArray(statuses) || !statuses.length) return;
  statuses.forEach((s) => {
    const uid = Number(s?.user_id || 0);
    if (!uid) return;
    emitUpdate?.({
      '@type': 'updateUserStatus',
      userId: userPeerId(uid),
      status: mapUserStatus(s),
    });
  });
}

function getActiveDirectPeerId(): number {
  if (!openedChatId) return 0;
  try {
    const parsed = parsePeerId(openedChatId);
    return parsed.kind === 'direct' ? parsed.id : 0;
  } catch {
    return 0;
  }
}

export function setSyncEmitter(cb?: OnApiUpdate) {
  emitUpdate = cb;
}

export function setActiveSyncChat(chatId?: string) {
  openedChatId = chatId;
  port?.postMessage({ visible: !document.hidden, peerId: getActiveDirectPeerId(), wake: true });
}

let network: SharedWorker | Worker | undefined;
let port: MessagePort | Worker | undefined;
let heartbeat: number | undefined;
function wake() { port?.postMessage({ visible: !document.hidden, peerId: getActiveDirectPeerId(), wake: true }); }
function disconnect() {
  window.clearInterval(heartbeat);
  document.removeEventListener('visibilitychange', wake);
  window.removeEventListener('online', wake);
  window.removeEventListener('pagehide', disconnect);
  port?.postMessage({ close: true });
  if (network instanceof Worker) network.terminate();
  port = undefined;
  network = undefined;
}
function startNetwork() {
  const session = getLiquidSession();
  if (!session) return false;
  try {
    const account = String(session.user_id);
    network = typeof SharedWorker !== 'undefined'
      ? new SharedWorker(networkUrl, { name: 'liquid-sync-' + account, type: 'module' })
      : new Worker(networkUrl, { type: 'module' });
    port = 'port' in network ? network.port : network;
    network.onerror = () => {
      if (!isRunning) return;
      disconnect();
      startLegacyPoll();
    };
    port.onmessage = ({ data }) => {
      if (!isRunning) return;
      if (data.expired) {
        stopLiquidSync();
        emitUpdate?.({ '@type': 'updateAuthorizationState', authorizationState: 'authorizationStateLoggedOut' });
        return;
      }
      if (data.cursor) lastEventId = data.cursor;
      if (data.broken || errorStreak) emitUpdate?.({ '@type': 'updateConnectionState',
        connectionState: data.broken ? 'connectionStateConnecting' : 'connectionStateReady' });
      errorStreak = data.broken ? 1 : 0;
      data.events?.forEach((event: any) => handleEvent(event, session.user_id));
      emitPresenceStatuses(data.statuses);
    };
    port.postMessage({ account, token: session.token, transportKey: session.transport_key, clock: session.transport_clock, visible: !document.hidden, peerId: getActiveDirectPeerId() });
    heartbeat = window.setInterval(() => port?.postMessage({ visible: !document.hidden, peerId: getActiveDirectPeerId() }), 30000);
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', wake);
    window.addEventListener('pagehide', disconnect);
    emitUpdate?.({ '@type': 'updateConnectionState', connectionState: 'connectionStateReady' });
    return true;
  } catch { disconnect(); return false; }
}

export function startLiquidSync() {
  if (isRunning) return;
  isRunning = true;
  errorStreak = 0;

  if (!startNetwork()) startLegacyPoll();
}

function startLegacyPoll() {
  onlineListener = () => {
    emitUpdate?.({ '@type': 'updateConnectionState', connectionState: 'connectionStateReady' });
    errorStreak = 0;
    scheduleNext(100);
  };
  offlineListener = () => {
    emitUpdate?.({ '@type': 'updateConnectionState', connectionState: 'connectionStateConnecting' });
  };
  visibilityListener = () => {
    if (!document.hidden && navigator.onLine) {
      scheduleNext(200);
    }
  };

  window.addEventListener('online', onlineListener);
  window.addEventListener('offline', offlineListener);
  document.addEventListener('visibilitychange', visibilityListener);

  if (!navigator.onLine) {
    emitUpdate?.({ '@type': 'updateConnectionState', connectionState: 'connectionStateConnecting' });
  } else {
    emitUpdate?.({ '@type': 'updateConnectionState', connectionState: 'connectionStateReady' });
  }

  void bootstrapCursor().finally(() => {
    if (isRunning) scheduleNext(ACTIVE_POLL_MS);
  });
}

export function stopLiquidSync() {
  disconnect();
  isRunning = false;
  if (pollTimer !== undefined) {
    window.clearTimeout(pollTimer);
    pollTimer = undefined;
  }
  if (onlineListener) window.removeEventListener('online', onlineListener);
  if (offlineListener) window.removeEventListener('offline', offlineListener);
  if (visibilityListener) document.removeEventListener('visibilitychange', visibilityListener);
  onlineListener = undefined;
  offlineListener = undefined;
  visibilityListener = undefined;
}

export function triggerImmediateSync() {
  if (port) { wake(); return; }
  if (isRunning && navigator.onLine) {
    scheduleNext(100);
  }
}

async function bootstrapCursor() {
  try {
    const res = await bridgeFetch<{ last_event_id?: number }>('sync_events', {
      query: { cursor_only: 1 },
    });
    if (typeof res?.last_event_id === 'number') {
      lastEventId = res.last_event_id;
    }
  } catch {
    // Will start from 0 or retry on next tick
  }
}

function scheduleNext(delayMs: number) {
  if (!isRunning) return;
  if (pollTimer !== undefined) window.clearTimeout(pollTimer);
  pollTimer = window.setTimeout(() => {
    void pollTick();
  }, delayMs);
}

function mapEventChatId(payload: any, currentUserId: number): string | undefined {
  if (payload?.group_id) return groupPeerId(payload.group_id);
  if (payload?.channel_id) return channelPeerId(payload.channel_id);
  if (payload?.chat_type === 'saved') return userPeerId(currentUserId);
  const senderId = Number(payload?.sender_id || payload?.user_id || 0);
  const receiverId = Number(payload?.receiver_id || 0);
  if (senderId === currentUserId && receiverId > 0) return userPeerId(receiverId);
  if (senderId > 0) return userPeerId(senderId);
  if (receiverId > 0) return userPeerId(receiverId);
  const chatId = Number(payload?.chat_id || 0);
  if (chatId > 0) return userPeerId(chatId);
  return undefined;
}

function mapActivityToTyping(activityType?: string): ApiTypingStatus['type'] {
  switch (activityType) {
    case 'record_voice':
    case 'recording':
      return 'recordAudio';
    case 'record_video':
      return 'recordRound';
    case 'upload_photo':
      return 'uploadPhoto';
    case 'upload_video':
      return 'uploadVideo';
    case 'upload_file':
    case 'uploading':
      return 'uploadFile';
    default:
      return 'typing';
  }
}

function handleEvent(ev: any, currentUserId: number) {
  if (!emitUpdate) return;
  const payload = ev.payload || (typeof ev.payload_json === 'string' ? safeJson(ev.payload_json) : {}) || {};
  const evType = String(ev.type || '');
  const chatId = mapEventChatId(payload, currentUserId);

  if (evType === 'message_new' || evType === 'new_message' || evType === 'message') {
    if (!chatId || !payload.message_id) return;
    const msg = mapMessage(payload, chatId, currentUserId);
    const update: ApiUpdate = {
      '@type': 'newMessage',
      chatId,
      id: msg.id,
      message: msg,
    };
    emitUpdate(update);
    return;
  }

  if (evType === 'message_edit' || evType === 'edit_message' || evType === 'message_edited') {
    if (!chatId || !payload.message_id) return;
    const env = mapTextEnvelope(String(payload.message_text ?? payload.text ?? ''));
    emitUpdate({
      '@type': 'updateMessage',
      chatId,
      id: Number(payload.message_id),
      message: {
        isEdited: true,
        editDate: Math.floor(Date.now() / 1000),
        content: {
          ...(env.text ? { text: env.text } : {}),
          ...(env.richMessage ? { richMessage: env.richMessage } : {}),
        },
      },
    });
    return;
  }

  if (evType === 'message_delete' || evType === 'delete_message' || evType === 'message_deleted') {
    if (!payload.message_id) return;
    emitUpdate({
      '@type': 'deleteMessages',
      chatId,
      ids: [Number(payload.message_id)],
    });
    return;
  }

  if (evType === 'typing_start' || evType === 'activity_start' || evType === 'typing' || evType === 'activity') {
    if (!chatId) return;
    const actorId = Number(payload.sender_id || payload.user_id || 0);
    if (!actorId || actorId === currentUserId) return;
    emitUpdate({
      '@type': 'updateChatTypingStatus',
      id: chatId,
      peerId: userPeerId(actorId),
      typingStatus: {
        type: mapActivityToTyping(payload.activity_type),
        timestamp: Math.floor(Date.now() / 1000),
      },
    });
    return;
  }

  if (evType === 'typing_stop' || evType === 'activity_stop') {
    if (!chatId) return;
    const actorId = Number(payload.sender_id || payload.user_id || 0);
    if (!actorId || actorId === currentUserId) return;
    emitUpdate({
      '@type': 'updateChatTypingStatus',
      id: chatId,
      peerId: userPeerId(actorId),
      typingStatus: undefined,
    });
    return;
  }

  if (evType === 'seen_update' || evType === 'message_read' || evType === 'read' || evType === 'seen') {
    if (evType === 'seen_update' && !payload.read_at) return;
    const reader = chatId || (ev.conversation_id && userPeerId(ev.conversation_id));
    if (!reader) return;
    const maxId = Number(payload.last_seen_message_id || payload.max_id || payload.message_id || 0);
    if (maxId > 0) {
      emitUpdate({
        '@type': 'updateThreadReadState',
        chatId: reader,
        threadId: -1,
        readState: {
          lastReadOutboxMessageId: maxId,
        },
      });
    }
    return;
  }

  if (evType === 'reaction_add' || evType === 'reaction_remove' || evType === 'reaction') {
    const reactionChatId = chatId
      || (Number(ev.conversation_id) > 0 ? userPeerId(ev.conversation_id) : undefined);
    const messageId = Number(payload.message_id || 0);
    if (!reactionChatId || !messageId) return;
    if (Array.isArray(payload.reactions)) {
      emitUpdate?.({
        '@type': 'updateMessage',
        chatId: reactionChatId,
        id: messageId,
        message: {
          reactions: {
            canSeeList: false,
            results: mapMessageReactions(payload.reactions) || [],
          },
        },
      });
    }
    void bridgeFetch<{ sets?: Record<string, any[]> }>('emotes', {
      body: { ids: [messageId] },
    }).then((res) => {
      const rows = res?.sets?.[String(messageId)] ?? res?.sets?.[messageId];
      if (!Array.isArray(rows)) return;
      emitUpdate?.({
        '@type': 'updateMessage',
        chatId: reactionChatId,
        id: messageId,
        message: {
          reactions: {
            canSeeList: false,
            results: mapMessageReactions(rows) || [],
          },
        },
      });
    }).catch(() => undefined);
  }
}

function safeJson(raw: string): any {
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

async function pollTick() {
  if (!isRunning || isFetching) return;
  if (!navigator.onLine) {
    emitUpdate?.({ '@type': 'updateConnectionState', connectionState: 'connectionStateConnecting' });
    scheduleNext(IDLE_POLL_MS);
    return;
  }

  const session = getLiquidSession();
  if (!session) {
    scheduleNext(IDLE_POLL_MS);
    return;
  }

  isFetching = true;
  try {
    const wantPresence = !lastPresenceFetchAt || Date.now() - lastPresenceFetchAt >= 15000;
    const activePeerId = getActiveDirectPeerId();
    const res = await bridgeFetch<{ events?: any[]; last_event_id?: number; statuses?: any[] }>('sync_events', {
      query: {
        since: lastEventId,
        limit: 150,
        presence: document.hidden ? 'away' : 'online',
        ...(wantPresence ? { with_presence: 1 } : {}),
        ...(wantPresence && activePeerId > 0 ? { peer_id: activePeerId } : {}),
      },
    });

    if (errorStreak > 0) {
      emitUpdate?.({ '@type': 'updateConnectionState', connectionState: 'connectionStateReady' });
      errorStreak = 0;
    }

    const events = Array.isArray(res?.events) ? res.events : [];
    events.forEach((ev) => {
      const evId = Number(ev.event_id || 0);
      if (evId > lastEventId) lastEventId = evId;
      handleEvent(ev, session.user_id);
    });
    if (wantPresence && Array.isArray(res?.statuses)) {
      lastPresenceFetchAt = Date.now();
      emitPresenceStatuses(res.statuses);
    }
    if (typeof res?.last_event_id === 'number' && res.last_event_id > lastEventId) {
      lastEventId = res.last_event_id;
    }

    // Refresh active chat reaction counters quietly if user is viewing a chat
    if (openedChatId && !document.hidden) {
      const parsed = parsePeerId(openedChatId);
      if (parsed.kind === 'direct' || parsed.kind === 'group' || parsed.kind === 'channel') {
        // Keep active sync lightweight; events already carry new/edit/delete/typing/read
      }
    }

    scheduleNext(document.hidden ? IDLE_POLL_MS : ACTIVE_POLL_MS);
  } catch (err: any) {
    if (err?.code === 'SESSION_CHANGED' || err?.status === 401) {
      stopLiquidSync();
      emitUpdate?.({ '@type': 'updateAuthorizationState', authorizationState: 'authorizationStateLoggedOut' });
      return;
    }
    errorStreak += 1;
    if (errorStreak >= 2) {
      emitUpdate?.({ '@type': 'updateConnectionState', connectionState: 'connectionStateConnecting' });
    }
    const backoff = Math.min(MAX_BACKOFF_MS, ACTIVE_POLL_MS * (2 ** Math.min(errorStreak, 3)));
    scheduleNext(backoff);
  } finally {
    isFetching = false;
  }
}
