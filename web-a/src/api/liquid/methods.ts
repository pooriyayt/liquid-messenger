import { getPreview, previewUrl } from './preview';
import { confirmRecording } from '../../util/speech/voiceDraft';
import { registerDirectMediaUrl } from './mediaMap';
// Full Liquid Chat PHP/MySQL implementation of Telegram Web A's callApi methods.
import type {
  ApiAudio,
  ApiAvailableReaction,
  ApiChat,
  ApiChatFullInfo,
  ApiError,
  ApiMessage,
  ApiOnProgress,
  ApiPrivacyKey,
  ApiPrivacySettings,
  ApiTranscriptionModel,
  ApiUser,
  ApiUserFullInfo,
  OnApiUpdate,
} from '../types';
import { ApiMediaFormat, MAIN_THREAD_ID } from '../types';

import { MEDIA_CACHE_NAME, MEDIA_CACHE_NAME_AVATARS } from '../../config';
import { getRichInputAsFormatted } from '../../components/ui/textInput/richText';
import { getRichMessagePreviewText } from '../../global/helpers/richMessage';
import * as cacheApi from '../../util/cacheApi';
import { getMessageKey } from '../../util/keys/messageKey';
import { seedMediaCache } from '../../util/mediaLoader';
import {
  bootstrapLiquidSession,
  bridgeFetch,
  createClientMessageId,
  getLiquidSession,
  LiquidApiError,
  uploadLiquidFile,
} from './client';
import { getLiquidLangPack, getLiquidLanguage, LIQUID_LANGUAGES } from './languages';
import { LIQUID_CHAT_THEMES } from './localThemes';
import {
  avatarIdForPic,
  avatarUrlForPic,
  buildPrivacySettings,
  channelPeerId,
  countEmojiOnly,
  extractPollFromRow,
  groupPeerId,
  mapChat,
  mapChatFullInfoFromManage,
  mapMessage,
  mapMessageReactions,
  mapPollPayloadToContent,
  mapPrivacyFromApi,
  mapSavedMusicItem,
  mapTextEnvelope,
  mapUser,
  mapUserFullInfo,
  parsePeerId,
  userPeerId,
} from './mappers';
import {
  clearAvatarUrls, getRegisteredMediaMime, getRegisteredMediaUrl, registerAvatarUrls, registerMediaUrl,
} from './mediaMap';
import {
  DUCK_STICKER_SET_ID,
  EXTRA_PACKS,
  findLiquidStickerById,
  getLiquidTranscriptionModels,
  LIQUID_ANIMATED_EMOJI_EFFECTS_SET,
  LIQUID_ANIMATED_EMOJI_SET,
  LIQUID_ANIMATED_EMOJIS,
  LIQUID_ASR_MODELS,
  LIQUID_DUCK_STICKER_SET,
  LIQUID_DUCK_STICKERS,
  LIQUID_EMOJI_KEYWORDS,
  LIQUID_GREETING_STICKERS,
  LIQUID_PEER_COLORS,
  LIQUID_STATUS_EMOJI_SET,
  LIQUID_STATUS_EMOJIS,
  LIQUID_WALLPAPERS,
  STATUS_EMOJI_SET_ID,
} from './offlinePacks';
import {
  abortPendingSend,
  getPendingSend,
  removePendingSend,
  savePendingSend,
  updatePendingSend,
} from './retryStore';
import { setActiveSyncChat, setSyncEmitter, startLiquidSync, stopLiquidSync, triggerImmediateSync } from './sync';

let emitter: OnApiUpdate | undefined;
const reactionWrites = new Map<number, Promise<any>>();
const reactionWriteEpoch = new Map<number, number>();

function bumpReactionWriteEpoch(messageId: number) {
  reactionWriteEpoch.set(messageId, (reactionWriteEpoch.get(messageId) || 0) + 1);
}

export function isReactionWritePending(messageId: number) {
  return reactionWrites.has(messageId);
}

export function getReactionWriteEpoch(messageId: number) {
  return reactionWriteEpoch.get(messageId) || 0;
}

const AVAILABLE_REACTION_EMOJIS = [
  '👍', '❤', '🔥', '🥰', '👏', '😁', '🤔', '🤯', '😱', '😢',
  '🎉', '🤩', '🙏', '👌', '😍', '💯', '🤣', '😭', '😡', '👎',
  '😂', '🖕', '🍾', '🍌', '🥂', '😆', '😄', '😅', '😹', '🤬',
  '🤮', '💩', '🤡', '🥱', '🥴', '🐳', '🌚', '🌭', '⚡', '🏆',
  '💔', '🤨', '😐', '🍓', '💋', '😈', '😴', '🤓', '👻', '🎃',
  '🙈', '😇', '😨', '🤝', '✍', '🤗', '🫡', '🎅', '🎄', '☃',
  '💅', '🤪', '🗿', '🆒', '💘', '🙉', '🦄', '😘', '💊', '🙊',
  '😎', '👾', '🤷', '😤', '🤠', '😏', '🥳', '❤️‍🔥', '❤️‍🩹', '🤷‍♂️',
  '🤷‍♀️', '👨‍💻', '🧑‍💻',
];

const normalizeReactionEmoji = (emoji: string) => emoji.replace(/\uFE0F/g, '');

const FALLBACK_AVAILABLE_REACTIONS: ApiAvailableReaction[] = AVAILABLE_REACTION_EMOJIS.map((emoji) => {
  const normalized = normalizeReactionEmoji(emoji);
  const sticker = LIQUID_ANIMATED_EMOJIS.find((s) => s.emoji && normalizeReactionEmoji(s.emoji) === normalized);
  return {
    reaction: { type: 'emoji', emoticon: emoji },
    title: emoji,
    isInactive: false,
    ...(sticker ? {
      appearAnimation: sticker,
      selectAnimation: sticker,
      centerIcon: sticker,
      // The regular Telemoji is the center icon, not a second oversized effect.
    } : {}),
  };
});

export function setMethodsEmitter(cb?: OnApiUpdate) {
  emitter = cb;
  setSyncEmitter(cb);
}

function getMeId(): number {
  return getLiquidSession()?.user_id || 0;
}

function buildTargetBody(chatId: string): Record<string, number> {
  const parsed = parsePeerId(chatId);
  if (parsed.kind === 'group') return { groupId: parsed.id, group_id: parsed.id };
  if (parsed.kind === 'channel') return { channelId: parsed.id, channel_id: parsed.id };
  return { recipientId: parsed.id, recipient_id: parsed.id };
}

function buildTargetQuery(chatId: string): Record<string, string | number> {
  const parsed = parsePeerId(chatId);
  if (parsed.kind === 'group') return { chat_type: 'group', chat_id: parsed.id, group_id: parsed.id };
  if (parsed.kind === 'channel') return { chat_type: 'channel', chat_id: parsed.id, channel_id: parsed.id };
  if (parsed.id === getMeId()) return { chat_type: 'saved', chat_id: parsed.id, user_id: parsed.id };
  return { chat_type: 'direct', chat_id: parsed.id, user_id: parsed.id };
}

function buildError(err: unknown): ApiError {
  if (err instanceof LiquidApiError) {
    return { message: err.message };
  }
  return { message: err instanceof Error ? err.message : 'Request failed' };
}

function serializeRichOrFormattedText(
  plainText?: string,
  entities?: any[],
  richMessage?: any,
): { wireText: string; previewText: string; entities?: any[]; richMessage?: any } {
  if (richMessage && Array.isArray(richMessage.blocks) && richMessage.blocks.length) {
    const formatted = getRichInputAsFormatted(richMessage, { isApproximate: true });
    const preview = formatted?.text || getRichMessagePreviewText(richMessage) || '';
    const ents = formatted?.entities?.length ? formatted.entities : undefined;
    if (preview) {
      return {
        wireText: JSON.stringify({ lc_fmt: 1, text: preview, ...(ents ? { entities: ents } : {}), richMessage }),
        previewText: preview,
        entities: ents,
        richMessage,
      };
    }
  }
  const text = String(plainText || '');
  if (entities?.length) {
    return {
      wireText: JSON.stringify({ lc_fmt: 1, text, entities }),
      previewText: text,
      entities,
    };
  }
  return { wireText: text, previewText: text };
}

function inferUploadType(attachment: any): 'image' | 'voice' | 'audio' | 'video' | 'video_note' | 'file' | 'gif' {
  if (attachment?.isRoundVideo) return 'video_note';
  if (attachment?.shouldSendAsGif || attachment?.gif) return 'gif';
  if (attachment?.voice) return 'voice';
  if (attachment?.audio) return 'audio';
  if (attachment?.shouldSendAsFile) return 'file';
  const mime = String(attachment?.mimeType || '').toLowerCase();
  if (mime === 'image/gif') return 'gif';
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) {
    // Auto-convert very short muted video clips if caller flagged them
    return 'video';
  }
  if (mime.startsWith('audio/')) return 'audio';
  return 'file';
}

function buildMessageMetaJson(
  caption: string,
  filename: string,
  size: number,
  mimeType: string,
  extra?: {
    width?: number;
    height?: number;
    duration?: number;
    waveform?: number[];
    title?: string;
    performer?: string;
    isRound?: boolean;
    isGif?: boolean;
    isSpoiler?: boolean;
    entities?: any[];
    stickerId?: string;
    emoji?: string;
  },
): string {
  return JSON.stringify({
    caption: caption || '',
    name: filename,
    size,
    mime: mimeType,
    ...(extra?.width ? { width: extra.width } : {}),
    ...(extra?.height ? { height: extra.height } : {}),
    ...(extra?.duration ? { duration: extra.duration } : {}),
    ...(extra?.waveform ? { waveform: extra.waveform } : {}),
    ...(extra?.title ? { title: extra.title } : {}),
    ...(extra?.performer ? { artist: extra.performer } : {}),
    ...(extra?.isRound ? { isRound: true } : {}),
    ...(extra?.isGif ? { isGif: true } : {}),
    ...(extra?.isSpoiler ? { isSpoiler: true } : {}),
    ...(extra?.entities?.length ? { entities: extra.entities } : {}),
    ...(extra?.stickerId ? { stickerId: extra.stickerId } : {}),
    ...(extra?.emoji ? { emoji: extra.emoji } : {}),
  });
}

function applyReactionRows(message: ApiMessage, rows?: any[]) {
  const results = mapMessageReactions(rows);
  message.reactions = results ? {
    canSeeList: false,
    results,
  } : undefined;
}

async function fetchReactionsForMessages(chatId: string, messages: ApiMessage[]): Promise<void> {
  const ids = messages.map((m) => m.id).filter((id) => id > 0).slice(0, 100);
  if (!ids.length) return;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await bridgeFetch<{ sets?: Record<string, any[]> }>('emotes', {
        body: { ids }, signal: AbortSignal.timeout?.(12000),
      });
      const sets = res?.sets || {};
      messages.forEach((m) => {
        const rows = sets[String(m.id)] ?? sets[m.id as any];
        if (Array.isArray(rows)) applyReactionRows(m, rows);
      });
      return;
    } catch {
      if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 400));
    }
  }
}

async function executePendingSend(
  chatId: string,
  localMessageId: number,
  onProgress?: ApiOnProgress,
): Promise<ApiMessage | undefined> {
  const record = getPendingSend(chatId, localMessageId);
  if (!record) return undefined;

  const messageKey = getMessageKey({ chatId, id: localMessageId });
  const abortController = new AbortController();
  updatePendingSend(chatId, localMessageId, { abortController, lastError: undefined });

  if (onProgress) {
    onProgress.abortController = abortController;
  }

  try {
    let fileUrl = record.uploadedFileUrl;
    let uploadedSize = record.uploadedSize;
    let uploadedWidth = record.uploadedWidth;
    let uploadedHeight = record.uploadedHeight;

    // Stage 1: Upload file only if it has not already succeeded
    if (record.messageType !== 'text' && record.messageType !== 'sticker'
      && record.messageType !== 'poll' && record.messageType !== 'todo' && !fileUrl) {
      if (!record.file) {
        throw new LiquidApiError('File data is no longer available. Please re-attach.', 0, 'NO_FILE');
      }
      const uploadRes = await uploadLiquidFile(
        record.file,
        record.filename || 'upload.bin',
        record.messageType as any,
        (progress) => {
          onProgress?.(progress, messageKey);
        },
        abortController.signal,
      );
      fileUrl = uploadRes.file_url;
      uploadedSize = uploadRes.file_size;
      uploadedWidth = uploadRes.width;
      uploadedHeight = uploadRes.height;

      // Persist uploaded URL immediately so Retry skips re-upload if Stage 2 fails
      updatePendingSend(chatId, localMessageId, {
        uploadedFileUrl: fileUrl,
        uploadedSize,
        uploadedWidth,
        uploadedHeight,
      });
    }

    // Stage 2: Register message in MySQL
    let messageText = record.text;
    if (record.messageType === 'sticker') {
      messageText = record.metaJson || record.text;
    } else if (record.messageType === 'poll' || record.messageType === 'todo') {
      messageText = record.text;
    } else if (record.messageType !== 'text') {
      const existingMeta = record.metaJson ? safeParseObject(record.metaJson) : {};
      messageText = buildMessageMetaJson(
        record.text,
        record.filename || 'file',
        uploadedSize || record.file?.size || 0,
        record.mimeType || 'application/octet-stream',
        {
          ...existingMeta,
          ...(uploadedWidth ? { width: uploadedWidth } : {}),
          ...(uploadedHeight ? { height: uploadedHeight } : {}),
          ...(record.messageType === 'video_note' ? { isRound: true } : {}),
          ...(record.messageType === 'gif' ? { isGif: true } : {}),
        },
      );
    }

    const sendRes = await bridgeFetch<{ message_id: number; created_at?: string; created_at_unix?: number; file_url?: string }>('send_message', {
      body: {
        ...buildTargetBody(chatId),
        messageType: record.messageType,
        messageText,
        ...(fileUrl ? { fileUrl } : {}),
        ...(record.replyToId ? { replyToId: record.replyToId } : {}),
        topicId: record.topicId,
        client_msg_id: record.clientMsgId,
      },
      signal: abortController.signal,
    });

    const serverMessageId = Number(sendRes.message_id);
    if (serverMessageId && record.messageType === 'voice' && record.file) {
      confirmRecording(record.file, chatId, serverMessageId);
    }
    const serverMsg = mapMessage({
      message_id: serverMessageId,
      sender_id: getMeId(),
      message_type: record.messageType,
      message_text: messageText,
      file_url: sendRes.file_url || fileUrl || '',
      lc_topic_id: record.topicId,
      reply_to_id: record.replyToId || null,
      created_at: sendRes.created_at || new Date().toISOString(),
      created_at_unix: sendRes.created_at_unix || Math.floor(Date.now() / 1000),
    }, chatId, getMeId());

    // Cache sender's own uploaded blob locally under the final server key so it is NEVER re-downloaded
    if (record.file && record.messageType !== 'text' && record.messageType !== 'sticker'
      && record.messageType !== 'poll' && record.messageType !== 'todo') {
      const serverMediaKey = record.messageType === 'image'
        ? `photolc_m_${serverMessageId}`
        : `documentlc_m_${serverMessageId}`;
      const mime = record.mimeType || record.file.type || 'application/octet-stream';
      const typedBlob = record.file.type ? record.file : new Blob([record.file], { type: mime });
      seedMediaCache(serverMediaKey, typedBlob, MEDIA_CACHE_NAME);
    }

    removePendingSend(chatId, localMessageId);
    onProgress?.(1, messageKey);

    emitter?.({
      '@type': 'updateMessageSendSucceeded',
      chatId,
      localId: localMessageId,
      message: serverMsg,
    });

    triggerImmediateSync();
    return serverMsg;
  } catch (err: any) {
    if (err?.code === 'ABORTED') {
      return undefined;
    }
    const message = err?.message || 'Failed to send message';
    updatePendingSend(chatId, localMessageId, { lastError: message, abortController: undefined });
    emitter?.({
      '@type': 'updateMessageSendFailed',
      chatId,
      localId: localMessageId,
      error: message,
    });
    return undefined;
  }
}

let localMsgSeq = 1;

function nextLocalMessageId(): number {
  const frac = (localMsgSeq++ % 990) + 1;
  return 1_000_000 + (frac / 1000);
}

function buildLocalPendingMessage(
  chatId: string,
  localMessageId: number,
  text: string,
  attachment?: any,
  replyToId?: number,
  extra?: { entities?: any[]; richMessage?: any; sticker?: any; gif?: any; audio?: ApiAudio; poll?: any; todo?: any },
): ApiMessage {
  const content: any = {};
  if (extra?.poll) {
    if (extra.poll.summary?.id) {
      content.pollId = String(extra.poll.summary.id);
    }
  } else if (extra?.todo) {
    content.todo = extra.todo;
  } else if (extra?.sticker) {
    content.sticker = extra.sticker;
  } else if (extra?.gif) {
    content.video = { ...extra.gif, isGif: true };
  } else if (extra?.audio) {
    content.audio = extra.audio;
  } else if (text || extra?.richMessage) {
    const emojiOnlyCount = !extra?.entities?.length && !extra?.richMessage ? countEmojiOnly(text) : undefined;
    if (text) {
      content.text = {
        text,
        ...(extra?.entities?.length ? { entities: extra.entities } : {}),
        ...(emojiOnlyCount ? { emojiOnlyCount } : {}),
      };
    }
    if (extra?.richMessage) {
      content.richMessage = extra.richMessage;
    }
  }
  if (attachment) {
    const isSpoiler = Boolean(attachment.shouldSendAsSpoiler);
    const isGif = Boolean(attachment.shouldSendAsGif || attachment.mimeType === 'image/gif');
    if (attachment.isRoundVideo) {
      content.video = {
        mediaType: 'video',
        id: `lc_tmp_${localMessageId}`,
        mimeType: attachment.mimeType || 'video/mp4',
        duration: attachment.quick?.duration || 0,
        fileName: attachment.filename || 'video.mp4',
        width: attachment.quick?.width || 400,
        height: attachment.quick?.height || 400,
        isRound: true,
        blobUrl: attachment.blobUrl,
        size: attachment.size || 0,
      };
    } else if (attachment.voice) {
      content.voice = {
        mediaType: 'voice',
        id: `lc_tmp_${localMessageId}`,
        duration: attachment.voice.duration || 1,
        waveform: attachment.voice.waveform,
        size: attachment.size || 0,
      };
    } else if (attachment.audio) {
      content.audio = {
        mediaType: 'audio',
        id: `lc_tmp_${localMessageId}`,
        mimeType: attachment.mimeType || 'audio/mpeg',
        fileName: attachment.filename || 'audio.mp3',
        duration: attachment.audio.duration || 0,
        size: attachment.size || 0,
        title: attachment.audio.title,
        performer: attachment.audio.performer,
      };
    } else if (!attachment.shouldSendAsFile && !isGif && String(attachment.mimeType || '').startsWith('image/')) {
      content.photo = {
        mediaType: 'photo',
        id: `lc_tmp_${localMessageId}`,
        date: Math.floor(Date.now() / 1000),
        blobUrl: attachment.blobUrl,
        sizes: [{ type: 'x', width: attachment.quick?.width || 640, height: attachment.quick?.height || 480 }],
        ...(isSpoiler ? { isSpoiler: true } : {}),
      };
    } else if (!attachment.shouldSendAsFile && (isGif || String(attachment.mimeType || '').startsWith('video/'))) {
      content.video = {
        mediaType: 'video',
        id: `lc_tmp_${localMessageId}`,
        mimeType: attachment.mimeType || 'video/mp4',
        duration: attachment.quick?.duration || 0,
        fileName: attachment.filename || 'video.mp4',
        width: attachment.quick?.width || 640,
        height: attachment.quick?.height || 480,
        blobUrl: attachment.blobUrl,
        size: attachment.size || 0,
        isGif,
        ...(isSpoiler ? { isSpoiler: true } : {}),
      };
    } else {
      content.document = {
        mediaType: 'document',
        id: `lc_tmp_${localMessageId}`,
        fileName: attachment.filename || 'file',
        mimeType: attachment.mimeType || 'application/octet-stream',
        size: attachment.size || 0,
      };
    }
  }
  return {
    id: localMessageId,
    chatId,
    isOutgoing: true,
    senderId: userPeerId(getMeId()),
    date: Math.floor(Date.now() / 1000),
    sendingState: 'messageSendingStatePending',
    areReactionsPossible: true,
    content,
    replyInfo: replyToId ? { type: 'message', replyToMsgId: replyToId } : undefined,
  };
}

export function retryLiquidSend(chatId: string, localMessageId: number, onProgress?: ApiOnProgress) {
  emitter?.({
    '@type': 'updateMessage',
    chatId,
    id: localMessageId,
    message: { sendingState: 'messageSendingStatePending' },
  });
  return executePendingSend(chatId, localMessageId, onProgress);
}

export function cancelLiquidSend(chatId: string, localMessageId: number) {
  abortPendingSend(chatId, localMessageId);
  removePendingSend(chatId, localMessageId);
}

export function hasPendingLiquidSend(chatId: string, localMessageId: number): boolean {
  return Boolean(getPendingSend(chatId, localMessageId));
}

function safeParseObject(raw: string): Record<string, any> {
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

let retrySession: number | undefined;
let retryDelay = 1500;

export async function initializeLiquidClient(): Promise<void> {
  window.clearTimeout(retrySession);
  try {
    const session = await bootstrapLiquidSession();
    retryDelay = 1500;
    const { user } = mapUser({
      user_id: session.user_id,
      username: session.username,
      full_name: session.full_name,
      profile_pic: session.profile_pic, emoji_status: session.emoji_status,
      status: 'online',
    }, session.user_id);
    const fullInfo: ApiUserFullInfo = {
      bio: session.bio || undefined,
      savedMusic: session.saved_music ? mapSavedMusicItem(session.saved_music) : undefined,
    };

    emitter?.({
      '@type': 'updateApiReady',
    });
    emitter?.({
      '@type': 'updateAuthorizationState',
      authorizationState: 'authorizationStateReady',
    });
    emitter?.({
      '@type': 'updateCurrentUser',
      currentUser: user,
      currentUserFullInfo: fullInfo,
    });
    startLiquidSync();
  } catch (err: any) {
    if (err?.status === 401) {
      window.location.replace('../login.php');
      return;
    }
    // Temporary failures should retry without ending the PHP session.
    retrySession = window.setTimeout(() => void initializeLiquidClient(), retryDelay);
    retryDelay = Math.min(30000, retryDelay * 2);
    emitter?.({
      '@type': 'updateConnectionState',
      connectionState: 'connectionStateConnecting',
    });
  }
}

export async function dispatchLiquidMethod(name: string, args: any[]): Promise<any> {
  const meId = getMeId();
  const a0 = args[0];
  const a1 = args[1];

  switch (name) {
    case 'fetchWebPagePreview':
    case 'fetchWebPage': {
      const url = previewUrl(a0?.url || a0?.text?.text, a0?.text?.entities);
      if (!url) return undefined;
      const preview = await getPreview(url);
      const host = new URL(url).hostname;
      return {
        mediaType: 'webpage', webpageType: 'full', id: 'lc:' + url, url, displayUrl: host, hash: 0,
        siteName: host, title: preview.title || host, description: preview.description || preview.title || url,
        previewImage: preview.image,
      };
    }
    // ───────── Lifecycle / Session ─────────
    case 'destroy': {
      window.clearTimeout(retrySession);
      stopLiquidSync();
      await fetch('../logout.php', { credentials: 'same-origin' }).catch(() => undefined);
      window.location.replace('../login.php');
      return undefined;
    }
    case 'disconnect':
    case 'setForceHttpTransport':
    case 'setShouldDebugExportedSenders':
    case 'setAllowHttpTransport':
    case 'requestChannelDifference':
    case 'setLanguageCode':
    case 'cancelWebTokenAuthorization':
    case 'abortChatRequests':
    case 'abortRequestGroup':
    case 'updateIsOnline':
    case 'unregisterDevice':
    case 'registerDevice':
      return undefined;

    case 'setOpenedChannelIds': {
      if (Array.isArray(a0) && a0.length > 0) {
        setActiveSyncChat(String(a0[0]));
      }
      return undefined;
    }

    case 'fetchCurrentUser': {
      const session = await bootstrapLiquidSession();
      let profile: any;
      try {
        const res = await bridgeFetch<{ profile?: any }>('user_profile', {
          query: { user_id: session.user_id },
        });
        profile = res?.profile;
      } catch {
        profile = undefined;
      }
      const { user } = mapUser(profile || {
        user_id: session.user_id,
        username: session.username,
        full_name: session.full_name,
        profile_pic: session.profile_pic, emoji_status: session.emoji_status,
        status: 'online',
      }, session.user_id);
      const fullInfo = profile ? mapUserFullInfo(profile) : { bio: session.bio || undefined };
      emitter?.({ '@type': 'updateUser', id: user.id, user });
      emitter?.({ '@type': 'updateUserFullInfo', id: user.id, fullInfo });
      return {
        currentUser: user,
        currentUserFullInfo: fullInfo,
      };
    }

    // ───────── Chats & Conversations ─────────
    case 'fetchChats': {
      const res = await bridgeFetch<{ conversations?: any[] }>('conversations');
      const convs = Array.isArray(res?.conversations) ? res.conversations : [];
      const chats: ApiChat[] = [];
      const users: ApiUser[] = [];
      const userStatusesById: Record<string, any> = {};
      const lastMessageByChatId: Record<string, number> = {};
      const messages: ApiMessage[] = [];
      const orderedPinnedIds: string[] = [];
      const notifyExceptionById: Record<string, any> = {};
      const threadReadStatesById: Record<string, any> = {};
      const threadInfos: any[] = [];
      const draftById: Record<string, any> = {};
      const aiStylesById: Record<string, any> = {};
      const folderId = a0?.archived ? 1 : 0;

      convs.forEach((row) => {
        const isArchived = Boolean(Number(row.archived || row.is_archived));
        if ((folderId === 1) !== isArchived) return;

        const chat = mapChat(row, meId);
        chats.push(chat);
        if (row.type === 'direct') {
          const mapped = mapUser(row, meId);
          users.push(mapped.user);
          userStatusesById[mapped.user.id] = mapped.status;
        }
        let lastMsgId: number | undefined;
        if (row.message_id) {
          const mappedMsg = mapMessage(row, chat.id, meId);
          lastMsgId = mappedMsg.id;
          lastMessageByChatId[chat.id] = mappedMsg.id;
          messages.push(mappedMsg);
        }
        threadInfos.push({
          isCommentsInfo: false,
          chatId: chat.id,
          threadId: MAIN_THREAD_ID,
          lastMessageId: lastMsgId,
        });
        if (Number(row.is_pinned)) {
          orderedPinnedIds.push(chat.id);
        }
        if (row.muted !== null && row.muted !== undefined && Number(row.muted)) {
          notifyExceptionById[chat.id] = {
            hasSoundEnabled: false,
            isMuted: true,
            mutedUntil: Number(row.muted_until || 2147483647),
          };
        }
        threadReadStatesById[chat.id] = {
          unreadCount: Number(row.is_unread || row.unread_count || 0),
          hasUnreadMark: Boolean(Number(row.manual_unread || 0)),
          lastReadInboxMessageId: Number(row.last_seen_message_id || 0) || undefined,
          lastReadOutboxMessageId: Number(row.last_read_outbox_id || 0) || undefined,
        };
      });

      return {
        chatIds: chats.map((c) => c.id),
        chats,
        users,
        userStatusesById,
        lastMessageByChatId,
        messages,
        draftsById: draftById,
        aiStylesById,
        orderedPinnedIds: orderedPinnedIds.length ? orderedPinnedIds : undefined,
        notifyExceptionById,
        threadReadStatesById,
        threadInfos,
        totalChatCount: chats.length,
        isFullyLoaded: true,
        isLastPage: true,
        nextOffsetId: undefined,
        nextOffsetPeerId: undefined,
        nextOffsetDate: undefined,
      };
    }

    case 'getChatByUsername': {
      const username = String(a0 || '').trim().replace(/^@/, '');
      if (!/^[a-zA-Z0-9_]{3,32}$/.test(username)) return undefined;
      const { peer } = await bridgeFetch('manage', { body: { op: 'resolve_username', username } });
      if (!peer) return undefined;
      const chatId = peer.kind === 'group' ? groupPeerId(peer.id)
        : peer.kind === 'channel' ? channelPeerId(peer.id) : userPeerId(peer.id);
      return dispatchLiquidMethod('fetchChat', [{ chatId }]);
    }

    case 'fetchChat': {
      let chatId = String(a0?.chatId || '');
      if (!chatId) {
        if (a0?.type === 'self' && meId > 0) {
          chatId = userPeerId(meId);
        } else if (a0?.type === 'user' && a0?.user?.id) {
          chatId = String(a0.user.id);
        } else if (a0?.type === 'chat' && a0?.chat?.id) {
          chatId = String(a0.chat.id);
        }
      }
      if (!chatId) return undefined;
      const parsed = parsePeerId(chatId);
      if (parsed.kind === 'direct') {
        const res = await bridgeFetch<{ profile?: any }>('user_profile', { query: { user_id: parsed.id } });
        if (!res?.profile) return undefined;
        const { user, status } = mapUser(res.profile, meId);
        const chat = mapChat(res.profile, meId);
        emitter?.({ '@type': 'updateUser', id: user.id, user });
        emitter?.({ '@type': 'updateUserStatus', userId: user.id, status });
        emitter?.({ '@type': 'updateChat', id: chat.id, chat });
        return {
          chatId: chat.id,
          chat,
          user,
          peerDialog: {},
        };
      }
      const res = await bridgeFetch<any>('manage', {
        body: { op: 'info', kind: parsed.kind, id: parsed.id },
      });
      if (!res?.info) return undefined;
      const chat = mapChat({
        type: parsed.kind,
        [`${parsed.kind}_id`]: parsed.id,
        [`${parsed.kind}_name`]: res.info.title,
        [`${parsed.kind}_description`]: res.info.about,
        [`${parsed.kind}_username`]: res.info.username,
        lc_forum: res.info.lc_forum,
        join_policy: res.info.policy,
        visibility: res.info.policy,
        content_protection: res.info.protect,
        slow_mode_seconds: res.info.slow,
        join_request: res.info.join_request,
        member_count: res.info.member_count,
        role: res.my_role,
        my_rights: res.my_rights,
        creator_id: res.info.created_by,
      }, meId);
      emitter?.({ '@type': 'updateChat', id: chat.id, chat });
      return {
        chatId: chat.id,
        chat,
        peerDialog: {},
      };
    }

    case 'fetchFullChat': {
      const chat = a0 as ApiChat;
      if (!chat?.id) return undefined;
      const parsed = parsePeerId(chat.id);
      if (parsed.kind === 'direct') return undefined;
      const res = await bridgeFetch<any>('manage', {
        body: { op: 'list', kind: parsed.kind, id: parsed.id },
      });
      const fullInfo: ApiChatFullInfo = mapChatFullInfoFromManage(parsed.kind, res);
      if (res?.info?.pic) {
        const picUrl = avatarUrlForPic(res.info.pic);
        if (picUrl) {
          const avatarPhotoId = avatarIdForPic('lc_av', chat.id, res.info.pic);
          registerAvatarUrls(chat.id, avatarPhotoId, picUrl, 'image/jpeg');
          emitter?.({ '@type': 'updateChat', id: chat.id, chat: { avatarPhotoId } });
        } else {
          clearAvatarUrls(chat.id);
          emitter?.({ '@type': 'updateChat', id: chat.id, chat: { avatarPhotoId: undefined } });
        }
      }
      const users: ApiUser[] = [];
      const userStatusesById: Record<string, any> = {};
      (res?.list || []).forEach((m: any) => {
        const mapped = mapUser(m, meId);
        users.push(mapped.user);
        userStatusesById[mapped.user.id] = mapped.status;
      });
      (res?.pending || []).forEach((p: any) => {
        const mapped = mapUser(p, meId);
        users.push(mapped.user);
      });
      return {
        fullInfo,
        users,
        userStatusesById,
        chats: [],
        groupCall: undefined,
      };
    }

    case 'fetchMembers': {
      const chat = a0?.chat as ApiChat;
      if (!chat?.id) return { members: [], users: [], userStatusesById: {} };
      const parsed = parsePeerId(chat.id);
      if (parsed.kind === 'direct') return { members: [], users: [], userStatusesById: {} };
      const res = await bridgeFetch<any>('manage', {
        body: { op: 'list', kind: parsed.kind, id: parsed.id },
      });
      const fullInfo = mapChatFullInfoFromManage(parsed.kind, res);
      const users: ApiUser[] = [];
      const userStatusesById: Record<string, any> = {};
      (res?.list || []).forEach((m: any) => {
        const mapped = mapUser(m, meId);
        users.push(mapped.user);
        userStatusesById[mapped.user.id] = mapped.status;
      });
      return {
        members: fullInfo.members || [],
        users,
        userStatusesById,
      };
    }

    case 'toggleChatPinned': {
      const chat = a0?.chat as ApiChat;
      const parsed = parsePeerId(chat.id);
      await bridgeFetch('pin_chat', {
        body: {
          action: a0?.shouldBePinned ? 'pin' : 'unpin',
          chatType: parsed.kind === 'direct' && parsed.id === meId ? 'saved' : parsed.kind,
          chatId: parsed.id,
        },
      });
      return true;
    }

    case 'toggleChatArchived': {
      const chat = a0?.chat as ApiChat;
      const parsed = parsePeerId(chat.id);
      await bridgeFetch('dialog_preference', {
        body: {
          chatType: parsed.kind === 'direct' && parsed.id === meId ? 'saved' : parsed.kind,
          chatId: parsed.id,
          field: 'archived', value: a0?.folderId === 1,
        },
      });
      return true;
    }

    case 'toggleDialogUnread': {
      const chat = a0?.chat as ApiChat;
      const parsed = parsePeerId(chat.id);
      await bridgeFetch('dialog_preference', {
        body: {
          chatType: parsed.kind === 'direct' && parsed.id === meId ? 'saved' : parsed.kind,
          chatId: parsed.id,
          field: 'manual_unread', value: Boolean(a0?.hasUnreadMark),
        },
      });
      return true;
    }

    case 'updateChatNotifySettings': {
      const chat = a0?.chat as ApiChat;
      const parsed = parsePeerId(chat.id);
      const settings = a0?.settings || {};
      if (!('mutedUntil' in settings)) return true;
      const muted = Boolean(settings.mutedUntil && settings.mutedUntil > 0);
      await bridgeFetch('dialog_preference', {
        body: {
          chatType: parsed.kind === 'direct' && parsed.id === meId ? 'saved' : parsed.kind,
          chatId: parsed.id,
          field: 'muted', value: muted,
        },
      });
      return true;
    }

    case 'deleteHistory':
    case 'deleteChat': {
      const parsed = parsePeerId(a0?.chat?.id || a0.chatId);
      await bridgeFetch('delete_chat', {
        body: {
          chatType: parsed.kind === 'direct' && parsed.id === meId ? 'saved' : parsed.kind,
          chatId: parsed.id,
        },
      });
      return true;
    }

    case 'leaveChannel': {
      const chat = a0?.chat as ApiChat;
      const parsed = parsePeerId(chat.id);
      if (parsed.kind !== 'direct') {
        await bridgeFetch('manage', { body: { op: 'leave', kind: parsed.kind, id: parsed.id } });
      }
      return true;
    }

    case 'deleteChannel': {
      const parsed = parsePeerId(a0.channelId || a0.chat?.id);
      if (parsed.kind !== 'direct') {
        await bridgeFetch('manage', { body: { op: 'delete', kind: parsed.kind, id: parsed.id } });
      }
      return true;
    }

    case 'joinChannel': {
      const chat = a0?.chat as ApiChat;
      const parsed = parsePeerId(chat.id);
      if (parsed.kind !== 'direct') {
        await bridgeFetch('manage', { body: { op: 'join', kind: parsed.kind, id: parsed.id } });
      }
      return true;
    }

    case 'fetchTopics':
    case 'fetchTopicsByIds':
    case 'createTopic':
    case 'editTopic':
    case 'togglePinnedTopic':
    case 'deleteTopic':
    case 'toggleForum': {
      const { chat, ...options } = a0;
      const peer = parsePeerId(chat.id);
      if (peer.kind !== 'group') return undefined;
      const data = await bridgeFetch('manage', { body: {
        ...options, op: 'topics', cmd: name, group: peer.id,
      } });
      if (name === 'createTopic') return Number(data.id);
      if (!data.topics) return true;
      const messages = (data.messages || []).map((row: any) => mapMessage(row, chat.id, meId));
      await fetchReactionsForMessages(chat.id, messages);
      const topics = data.topics.filter((row: any) => {
        if (options.topicIds) return options.topicIds.includes(Number(row.id));
        return !options.query || row.title.toLowerCase().includes(options.query.toLowerCase());
      }).map((row: any) => {
        const id = Number(row.id);
        const last = data.messages.find((msg: any) => Number(msg.lc_topic_id) === id);
        return {
          topic: {
            id, title: row.title, date: Number(row.date), fromId: String(row.author),
            iconColor: Number(row.color), iconEmojiId: row.emoji || undefined,
            isOwner: Number(row.author) === meId, isClosed: Boolean(Number(row.closed)),
            isPinned: Boolean(Number(row.pinned)), notifySettings: {},
          },
          lastMessageId: last ? Number(last.message_id) : undefined,
        };
      });
      return { topics, messages, count: topics.length, users: [], chats: [], draftsById: {}, userStatusesById: {} };
    }

    case 'createGroupChat': {
      const title = String(a0?.title || '').trim();
      const memberIds = Array.isArray(a0?.users) ? a0.users.map((u: ApiUser) => Number(u.id)).filter((n: number) => n > 0) : [];
      const res = await bridgeFetch<any>('create_group', {
        body: {
          groupName: title,
          group_name: title,
          memberIds,
          joinPolicy: 'invite',
        },
      });
      if (!res?.group_id) throw new Error('Group creation failed');
      return {
        chat: mapChat({ type: 'group', group_id: res.group_id, group_name: title, created_at: new Date().toISOString(), creator_id: meId, group_role: 'owner' }, meId),
      };
    }

    case 'createChannel': {
      const title = String(a0?.title || '').trim();
      const about = String(a0?.about || '').trim();
      const isMegagroup = Boolean(a0?.isMegagroup);
      const memberIds = (a0.users || []).map((user: ApiUser) => Number(user.id)).filter((id: number) => id > 0);
      const res = isMegagroup
        ? await bridgeFetch<any>('create_group', { body: { groupName: title, groupDescription: about, memberIds, joinPolicy: 'open' } })
        : await bridgeFetch<any>('create_channel', { body: { channelName: title, channelDescription: about, memberIds, visibility: 'public' } });
      const newId = res?.group_id || res?.channel_id;
      if (!newId) throw new Error('Channel creation failed');
      return {
        channel: mapChat(isMegagroup
          ? { type: 'group', group_id: newId, group_name: title, group_description: about, created_at: new Date().toISOString(), creator_id: meId, group_role: 'owner' }
          : { type: 'channel', channel_id: newId, channel_name: title, channel_description: about, created_at: new Date().toISOString(), creator_id: meId, channel_role: 'owner' }, meId),
      };
    }

    case 'updateChatTitle': {
      const chat = a0?.chat as ApiChat;
      const parsed = parsePeerId(chat.id);
      if (parsed.kind !== 'direct') {
        await bridgeFetch('manage', { body: { op: 'save', kind: parsed.kind, id: parsed.id, title: String(a0?.title || '') } });
      }
      return true;
    }

    case 'editChatPhoto': {
      const chat = a0?.chat as ApiChat;
      if (!chat?.id) return false;
      const parsed = parsePeerId(chat.id);
      if (parsed.kind === 'direct') return false;
      const rawPhoto = a0?.photo;
      const blob: Blob | undefined = rawPhoto instanceof Blob
        ? rawPhoto
        : (rawPhoto?.file instanceof Blob ? rawPhoto.file : undefined);

      if (!blob) {
        await bridgeFetch('manage', {
          body: { op: 'set_photo', kind: parsed.kind, id: parsed.id, remove: 1 },
        });
        clearAvatarUrls(chat.id);
        emitter?.({ '@type': 'updateChat', id: chat.id, chat: { avatarPhotoId: undefined } });
        return true;
      }

      const mime = (blob.type || '').toLowerCase();
      const ext = mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : mime.includes('gif') ? 'gif' : 'jpg';
      const fd = new FormData();
      fd.append('op', 'set_photo');
      fd.append('kind', parsed.kind);
      fd.append('id', String(parsed.id));
      fd.append('chat_pic', blob, `chat_avatar.${ext}`);
      const res = await bridgeFetch<any>('manage', { body: fd });
      if (!res?.pic) return false;
      const picUrl = avatarUrlForPic(res.pic);
      if (picUrl) {
        const avatarPhotoId = avatarIdForPic('lc_av', chat.id, res.pic);
        registerAvatarUrls(chat.id, avatarPhotoId, picUrl, mime || 'image/jpeg');
        seedMediaCache(`photo${avatarPhotoId}`, blob, MEDIA_CACHE_NAME_AVATARS);
        emitter?.({ '@type': 'updateChat', id: chat.id, chat: { avatarPhotoId } });
      }
      return true;
    }

    case 'updateChatAbout': {
      const chat = a0?.chat as ApiChat;
      const parsed = parsePeerId(chat.id);
      if (parsed.kind !== 'direct') {
        await bridgeFetch('manage', { body: { op: 'save', kind: parsed.kind, id: parsed.id, about: String(a0?.about || '') } });
      }
      return true;
    }

    case 'setChatUsername': {
      const chat = a0?.chat as ApiChat;
      const parsed = parsePeerId(chat.id);
      if (parsed.kind !== 'direct') {
        await bridgeFetch('manage', { body: { op: 'save', kind: parsed.kind, id: parsed.id, username: String(a0?.username || '') } });
      }
      return true;
    }

    case 'checkChatUsername': {
      const res = await bridgeFetch<{ available?: boolean }>('manage', {
        body: { op: 'check_username', kind: a0?.chat ? parsePeerId(a0.chat.id).kind : 'channel', id: a0?.chat ? parsePeerId(a0.chat.id).id : 0, username: String(a0?.username || '') },
      });
      return { result: Boolean(res?.available) };
    }

    case 'toggleIsProtected':
    case 'toggleNoForwards': {
      const chat = a0?.chat as ApiChat;
      const parsed = parsePeerId(chat.id);
      if (parsed.kind !== 'direct') {
        await bridgeFetch('manage', { body: { op: 'save', kind: parsed.kind, id: parsed.id, protect: a0?.isProtected ? 1 : 0 } });
      }
      return true;
    }

    case 'toggleJoinRequest': {
      const chat = a0?.chat as ApiChat;
      const parsed = parsePeerId(chat.id);
      if (parsed.kind === 'channel') {
        await bridgeFetch('manage', { body: { op: 'save', kind: 'channel', id: parsed.id, join_request: a0?.isEnabled ? 1 : 0 } });
      } else if (parsed.kind === 'group') {
        await bridgeFetch('manage', { body: { op: 'save', kind: 'group', id: parsed.id, policy: a0?.isEnabled ? 'approval' : 'open' } });
      }
      return true;
    }

    case 'addChatMembers': {
      const chat = a0?.chat as ApiChat;
      const parsed = parsePeerId(chat.id);
      if (parsed.kind !== 'direct' && Array.isArray(a0?.users)) {
        for (const u of a0.users) {
          await bridgeFetch('manage', { body: { op: 'add', kind: parsed.kind, id: parsed.id, user: Number(u.id) } });
        }
      }
      return [];
    }

    case 'deleteChatMember':
    case 'deleteChatUser': {
      const chat = a0?.chat as ApiChat;
      const parsed = parsePeerId(chat.id);
      const userId = Number(a0?.user?.id || 0);
      if (parsed.kind !== 'direct' && userId > 0) {
        await bridgeFetch('manage', { body: { op: 'remove', kind: parsed.kind, id: parsed.id, user: userId } });
      }
      return true;
    }

    case 'updateChatAdmin': {
      const chat = a0?.chat as ApiChat;
      const parsed = parsePeerId(chat.id);
      const userId = Number(a0?.user?.id || 0);
      const r = a0?.adminRights || {};
      const hasAny = Object.values(r).some(Boolean);
      const role = hasAny ? 'admin' : (parsed.kind === 'group' ? 'member' : 'subscriber');
      const rights = parsed.kind === 'group'
        ? {
          can_send_messages: 1,
          can_send_media: 1,
          can_pin_messages: r.pinMessages ? 1 : 0,
          can_add_users: r.inviteUsers ? 1 : 0,
          can_remove_users: r.banUsers ? 1 : 0,
          can_change_info: r.changeInfo ? 1 : 0,
        }
        : {
          can_post: r.postMessages ? 1 : 0,
          can_edit: r.editMessages ? 1 : 0,
          can_delete: r.deleteMessages ? 1 : 0,
          can_pin: r.pinMessages ? 1 : 0,
          can_manage: r.changeInfo || r.inviteUsers || r.banUsers ? 1 : 0,
        };
      if (parsed.kind !== 'direct' && userId > 0) {
        await bridgeFetch('manage', { body: { op: 'role', kind: parsed.kind, id: parsed.id, user: userId, role, rights } });
      }
      return true;
    }

    case 'updateChatDefaultBannedRights': {
      const chat = a0?.chat as ApiChat;
      const parsed = parsePeerId(chat.id);
      const b = a0?.bannedRights || {};
      if (parsed.kind === 'group') {
        await bridgeFetch('manage', {
          body: {
            op: 'save',
            kind: 'group',
            id: parsed.id,
            default_rights: {
              can_send_messages: b.sendMessages ? 0 : 1,
              can_send_media: b.sendMedia ? 0 : 1,
              can_pin_messages: b.pinMessages ? 0 : 1,
              can_add_users: b.inviteUsers ? 0 : 1,
              can_change_info: b.changeInfo ? 0 : 1,
            },
          },
        });
      }
      return true;
    }

    case 'updateChatMemberBannedRights': {
      const chat = a0?.chat as ApiChat;
      const parsed = parsePeerId(chat.id);
      const userId = Number(a0?.user?.id || 0);
      const b = a0?.bannedRights || {};
      if (parsed.kind === 'group' && userId > 0) {
        const isUnrestrict = !b.sendMessages && !b.sendMedia;
        await bridgeFetch('manage', {
          body: {
            op: isUnrestrict ? 'unrestrict' : 'restrict',
            kind: 'group',
            id: parsed.id,
            user: userId,
            until: Number(a0?.untilDate || 0),
            rights: {
              can_send_messages: b.sendMessages ? 0 : 1,
              can_send_media: b.sendMedia ? 0 : 1,
            },
          },
        });
      }
      return true;
    }

    case 'fetchChatInviteImporters': {
      const chat = a0?.chat as ApiChat;
      const parsed = parsePeerId(chat.id);
      if (parsed.kind === 'direct') return { importers: [], users: [] };
      const res = await bridgeFetch<any>('manage', { body: { op: 'list', kind: parsed.kind, id: parsed.id } });
      const users: ApiUser[] = [];
      const importers = (res?.pending || []).map((r: any) => {
        const mapped = mapUser(r, meId);
        users.push(mapped.user);
        return {
          userId: mapped.user.id,
          date: Number(r.requested_at || Math.floor(Date.now() / 1000)),
        };
      });
      return { importers, users };
    }

    case 'hideChatJoinRequest': {
      const chat = a0?.chat as ApiChat;
      const parsed = parsePeerId(chat.id);
      if (parsed.kind !== 'direct') {
        await bridgeFetch('manage', {
          body: {
            op: a0?.isApproved ? 'approve' : 'decline',
            kind: parsed.kind,
            id: parsed.id,
            user: Number(a0?.user?.id || 0),
          },
        });
      }
      return true;
    }

    case 'hideAllChatJoinRequests': {
      const chat = a0?.chat as ApiChat;
      const parsed = parsePeerId(chat.id);
      if (parsed.kind !== 'direct') {
        await bridgeFetch('manage', {
          body: { op: a0?.isApproved ? 'approve_all' : 'decline_all', kind: parsed.kind, id: parsed.id },
        });
      }
      return true;
    }

    // ───────── Messages ─────────
    case 'fetchMessages': {
      const chat = a0?.chat as ApiChat;
      if (!chat?.id) return { messages: [], users: [], chats: [], count: 0, topics: [] };
      const limit = Number(a0?.limit || 40);
      const offsetId = Number(a0?.offsetId || 0);
      const addOffset = Number(a0?.addOffset || 0);
      // Use latest messages endpoint for initial/around loads; only paginate older history when explicitly going backwards
      const useHistory = offsetId > 0 && addOffset >= -1;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const timeout = AbortSignal.timeout?.(18000);
          const res = chat.isForum
            ? await bridgeFetch('manage', { signal: timeout, body: {
              op: 'topics', cmd: 'history', group: parsePeerId(chat.id).id, topicId: a0.threadId ?? -1,
              before: useHistory ? offsetId : 0, limit,
            } })
            : useHistory
            ? await bridgeFetch<{ messages?: any[] }>('messages_history', {
              signal: timeout, query: { ...buildTargetQuery(chat.id), before_id: offsetId, limit },
            })
            : await bridgeFetch<{ messages?: any[]; reaction_updates?: Record<string, any> }>('messages', {
              signal: timeout, query: { ...buildTargetQuery(chat.id), limit },
            });
          if (!Array.isArray(res?.messages)) throw new Error('Invalid message list');
          const rawMsgs: any[] = res.messages;
          if (parsePeerId(chat.id).kind === 'direct' && chat.id !== String(meId)) {
            const lastRead = rawMsgs.reduce((max, row) => Number(row.sender_id) === meId && row.read_at
              ? Math.max(max, Number(row.message_id)) : max, 0);
            if (lastRead) emitter?.({ '@type': 'updateThreadReadState', chatId: chat.id,
              threadId: MAIN_THREAD_ID, readState: { lastReadOutboxMessageId: lastRead } });
          }
          const polls = rawMsgs.map((r) => extractPollFromRow(r, meId)).filter(Boolean);
          const messages = rawMsgs
            .map((r) => mapMessage(r, chat.id, meId))
            .sort((x, y) => x.id - y.id);
          const reactionUpdates = (res as any)?.reaction_updates || {};
          messages.forEach((message) => {
            if (message.reactions?.results?.length) return;
            const mapped = mapMessageReactions(reactionUpdates[message.id] || reactionUpdates[String(message.id)]);
            if (mapped?.length) {
              message.reactions = { canSeeList: false, results: mapped };
            }
          });
          await fetchReactionsForMessages(chat.id, messages);
          for (const p of polls) {
            if (p?.summary?.id) {
              emitter?.({
                '@type': 'updateMessagePoll',
                pollId: String(p.summary.id),
                pollUpdate: p,
              });
            }
          }
          return {
            messages,
            count: messages.length,
            users: [],
            chats: [],
            topics: [],
            userStatusesById: {},
            polls,
            webPages: [],
          };
        } catch (err: any) {
          if (err?.status === 401 || err?.code === 'SESSION_CHANGED') throw err;
          if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 600 * (attempt + 1)));
        }
      }
      // A transport error is not an empty conversation.
      return undefined;
    }

    case 'sendMessageLocal': {
      const params = a0 || {};
      const chatId = String(params.chat?.id || '');
      if (!chatId) return undefined;
      const localMessageId = nextLocalMessageId();
      const topicId = params.chat?.isForum ? Number(params.liquidThreadId || params.replyInfo?.replyToTopId || 1) : undefined;
      const replyToId = params.replyInfo?.replyToMsgId && Number(params.replyInfo.replyToMsgId) !== topicId
        ? Number(params.replyInfo.replyToMsgId) : undefined;
      const serialized = serializeRichOrFormattedText(params.text, params.entities, params.richMessage);
      const localMsg = buildLocalPendingMessage(
        chatId,
        localMessageId,
        serialized.previewText,
        params.attachment,
        replyToId,
        {
          entities: serialized.entities,
          richMessage: serialized.richMessage,
          sticker: params.sticker,
          gif: params.gif,
        },
      );
      if (params.noWebPage) localMsg.content.noWebPage = true;
      if (topicId && topicId > 1) localMsg.replyInfo = {
        type: 'message', isForumTopic: true, replyToMsgId: replyToId || topicId, replyToTopId: topicId,
      };
      emitter?.({
        '@type': 'newMessage',
        chatId,
        id: localMessageId,
        message: localMsg,
      });
      return localMsg;
    }

    case 'fetchMessagesById': {
      const chat = a0?.chat as ApiChat;
      const messageIds: number[] = a0?.messageIds || [];
      if (!chat?.id || !messageIds.length) return [];
      const res = await bridgeFetch<{ messages?: any[] }>('messages', {
        query: { ...buildTargetQuery(chat.id), limit: 60 },
      });
      const map = new Map((res?.messages || []).map((r) => [Number(r.message_id), mapMessage(r, chat.id, meId)]));
      const matched = messageIds.map((id) => map.get(Number(id))).filter(Boolean) as ApiMessage[];
      await fetchReactionsForMessages(chat.id, matched);
      return matched;
    }

    case 'fetchMessage': {
      const chat = a0?.chat as ApiChat;
      const msgId = Number(a0?.messageId || 0);
      if (!chat?.id || !msgId) return undefined;
      const list = await dispatchLiquidMethod('fetchMessagesById', [{ chat, messageIds: [msgId] }]);
      return list?.[0] ? { message: list[0], users: [] } : undefined;
    }

    case 'sendMessage': {
      const params = a0 || {};
      const onProgress: ApiOnProgress | undefined = a1;
      const chatId = String(params.chat?.id || params.localMessage?.chatId || '');
      const localMessageId = Number(params.localMessage?.id || nextLocalMessageId());
      if (!chatId) return undefined;

      const topicId = params.chat?.isForum ? Number(params.liquidThreadId || params.replyInfo?.replyToTopId || 1) : undefined;
      const replyToId = params.replyInfo?.replyToMsgId && Number(params.replyInfo.replyToMsgId) !== topicId
        ? Number(params.replyInfo.replyToMsgId) : undefined;
      const clientMsgId = createClientMessageId();
      const attachment = params.attachment;
      const sticker = params.sticker;
      const gif = params.gif;
      const audio = params.audio as ApiAudio | undefined;
      const rawPoll = params.poll;
      const rawTodo = params.todo;
      const serialized = serializeRichOrFormattedText(params.text, params.entities, params.richMessage);

      const pollEnvelope = rawPoll ? {
        lc_poll: 1,
        poll: {
          ...(rawPoll.summary || rawPoll),
          id: String(rawPoll.summary?.id || `lc_p_${localMessageId}`),
          hash: '0',
          isCreator: true,
        },
        results: {
          totalVoters: 0,
          recentVoterIds: [],
          resultByOption: {},
          ...(rawPoll.quiz?.solution ? { solution: rawPoll.quiz.solution } : {}),
          ...(rawPoll.quiz?.solutionEntities ? { solutionEntities: rawPoll.quiz.solutionEntities } : {}),
        },
        votes: {},
      } : undefined;
      const todoEnvelope = rawTodo ? {
        lc_todo: 1,
        todo: rawTodo.todo || rawTodo,
        completions: [],
      } : undefined;

      const pollObj = pollEnvelope ? mapPollPayloadToContent(pollEnvelope, meId || 0, true) : undefined;
      if (pollObj?.summary?.id) {
        emitter?.({
          '@type': 'updateMessagePoll',
          pollId: String(pollObj.summary.id),
          pollUpdate: pollObj,
        });
      }

      // Emit local pending message immediately so red `!` and Retry attach to a real Web A bubble
      if (!params.localMessage) {
        const localMsg = buildLocalPendingMessage(
          chatId,
          localMessageId,
          serialized.previewText,
          attachment,
          replyToId,
          {
            entities: serialized.entities,
            richMessage: serialized.richMessage,
            sticker,
            gif,
            audio,
            poll: pollObj,
            todo: todoEnvelope ? { mediaType: 'todo', todo: todoEnvelope.todo, completions: [] } : undefined,
          },
        );
        if (params.noWebPage) localMsg.content.noWebPage = true;
      if (topicId && topicId > 1) localMsg.replyInfo = {
          type: 'message', isForumTopic: true, replyToMsgId: replyToId || topicId, replyToTopId: topicId,
        };
        emitter?.({
          '@type': 'newMessage',
          chatId,
          id: localMessageId,
          message: localMsg,
        });
      }

      if (pollEnvelope) {
        savePendingSend({
          chatId,
          localMessageId,
          clientMsgId,
          messageType: 'poll',
          text: JSON.stringify(pollEnvelope),
          topicId, replyToId,
        });
      } else if (todoEnvelope) {
        savePendingSend({
          chatId,
          localMessageId,
          clientMsgId,
          messageType: 'todo',
          text: JSON.stringify(todoEnvelope),
          topicId, replyToId,
        });
      } else if (sticker) {
        const isTgs = Boolean(sticker.isLottie || /\.tgs(\?|$)/i.test(String(sticker.blobUrl || '')));
        const rawUrl = String(sticker.blobUrl || '').replace(/^\.\//, '');
        const fileUrl = rawUrl
          ? (rawUrl.startsWith('weba/') ? rawUrl : `weba/${rawUrl}`)
          : `weba/stickers/${String(sticker.id || '').replace(/^lc_stk_/, '') || 'duck_wave'}.${isTgs ? 'tgs' : 'svg'}`;
        const mime = isTgs ? 'application/x-tgsticker' : 'image/svg+xml';
        savePendingSend({
          chatId,
          localMessageId,
          clientMsgId,
          messageType: 'sticker',
          text: sticker.emoji || '🦆',
          uploadedFileUrl: fileUrl,
          metaJson: buildMessageMetaJson(sticker.emoji || '', fileUrl.split('/').pop() || 'sticker', sticker.size || 1024, mime, {
            stickerId: sticker.id,
            emoji: sticker.emoji || '🦆',
            isLottie: isTgs,
            width: isTgs ? 512 : 256,
            height: isTgs ? 512 : 256,
          }),
          topicId, replyToId,
        });
      } else if (gif) {
        const fileUrl = getRegisteredMediaUrl(`document${gif.id}`) || gif.blobUrl || '';
        savePendingSend({
          chatId,
          localMessageId,
          clientMsgId,
          messageType: 'gif',
          text: serialized.previewText,
          uploadedFileUrl: fileUrl.startsWith('../') ? fileUrl.slice(3) : fileUrl,
          metaJson: buildMessageMetaJson(serialized.previewText, gif.fileName || 'animation.mp4', gif.size || 0, gif.mimeType || 'video/mp4', {
            width: gif.width,
            height: gif.height,
            duration: gif.duration,
            isGif: true,
          }),
          topicId, replyToId,
        });
      } else if (audio) {
        let rawUrl = getRegisteredMediaUrl(`document${audio.id}`) || '';
        if (rawUrl.startsWith(window.location.origin)) {
          rawUrl = rawUrl.slice(window.location.origin.length);
        }
        const fileUrl = rawUrl.replace(/^\.\//, '').replace(/^(\.\.\/)+/, '').replace(/^\/+/, '');
        const mimeType = audio.mimeType || 'audio/mpeg';
        const fileName = audio.fileName || (audio.title ? `${audio.title}.mp3` : 'audio.mp3');
        savePendingSend({
          chatId,
          localMessageId,
          clientMsgId,
          messageType: 'audio',
          text: serialized.previewText,
          uploadedFileUrl: fileUrl,
          uploadedSize: Number(audio.size || 0),
          filename: fileName,
          mimeType,
          metaJson: buildMessageMetaJson(
            serialized.previewText,
            fileName,
            Number(audio.size || 0),
            mimeType,
            {
              duration: Number(audio.duration || 0),
              title: audio.title,
              performer: audio.performer,
              entities: serialized.entities,
            },
          ),
          topicId, replyToId,
        });
      } else if (attachment) {
        const fileType = inferUploadType(attachment);
        let blob: Blob | undefined = attachment.blob;
        if (!blob && attachment.blobUrl) {
          blob = await fetch(attachment.blobUrl).then((r) => r.blob());
        }
        const metaJson = buildMessageMetaJson(
          serialized.previewText,
          attachment.filename || 'upload.bin',
          attachment.size || blob?.size || 0,
          attachment.mimeType || blob?.type || 'application/octet-stream',
          {
            width: attachment.quick?.width,
            height: attachment.quick?.height,
            duration: attachment.voice?.duration || attachment.audio?.duration || attachment.quick?.duration,
            waveform: attachment.voice?.waveform,
            title: attachment.audio?.title,
            performer: attachment.audio?.performer,
            isRound: Boolean(attachment.isRoundVideo),
            isGif: fileType === 'gif',
            isSpoiler: Boolean(attachment.shouldSendAsSpoiler),
            entities: serialized.entities,
          },
        );

        savePendingSend({
          chatId,
          localMessageId,
          clientMsgId,
          messageType: fileType,
          text: serialized.previewText,
          metaJson,
          topicId, replyToId,
          file: blob,
          filename: attachment.filename || 'upload.bin',
          mimeType: attachment.mimeType || blob?.type || 'application/octet-stream',
        });
      } else {
        savePendingSend({
          chatId,
          localMessageId,
          clientMsgId,
          messageType: 'text',
          text: params.noWebPage ? JSON.stringify({ lc_fmt: 1, text: serialized.previewText,
            entities: serialized.entities, richMessage: serialized.richMessage, noWebPage: true }) : serialized.wireText,
          topicId, replyToId,
        });
      }

      return executePendingSend(chatId, localMessageId, onProgress);
    }

    case 'editMessage': {
      const chat = a0?.chat as ApiChat;
      const msg = a0?.message as ApiMessage;
      const serialized = serializeRichOrFormattedText(a0?.text, a0?.entities, a0?.richMessage);
      await bridgeFetch('edit_message', {
        body: {
          messageId: msg.id,
          message_id: msg.id,
          messageText: serialized.wireText,
          text: serialized.wireText,
        },
      });
      const env = mapTextEnvelope(serialized.wireText);
      emitter?.({
        '@type': 'updateMessage',
        chatId: chat.id,
        id: msg.id,
        message: {
          isEdited: true,
          editDate: Math.floor(Date.now() / 1000),
          content: {
            ...msg.content,
            ...(env.text ? { text: env.text } : {}),
            ...(env.richMessage ? { richMessage: env.richMessage } : {}),
          },
        },
      });
      return true;
    }

    case 'deleteMessages': {
      const chat = a0?.chat as ApiChat;
      const messageIds: number[] = a0?.messageIds || [];
      const shouldDeleteForAll = Boolean(a0?.shouldDeleteForAll);
      // Emit immediately so the powder/dust dissolve animation starts with 0ms latency
      emitter?.({
        '@type': 'deleteMessages',
        chatId: chat.id,
        ids: messageIds,
      });
      for (const id of messageIds) {
        if (hasPendingLiquidSend(chat.id, id)) {
          cancelLiquidSend(chat.id, id);
          continue;
        }
        await bridgeFetch('delete_message', {
          body: {
            messageId: id,
            message_id: id,
            scope: shouldDeleteForAll ? 'all' : 'me',
            forEveryone: shouldDeleteForAll,
          },
        }).catch(() => undefined);
      }
      triggerImmediateSync();
      return true;
    }

    case 'forwardMessages': {
      const toChat = a0?.toChat as ApiChat;
      const messages: ApiMessage[] = a0?.messages || [];
      const target = buildTargetBody(toChat.id);
      for (const m of messages) {
        await bridgeFetch('forward', {
          body: {
            mid: m.id,
            ...target,
            dropCaption: Boolean(a0?.noCaption),
          },
        });
      }
      triggerImmediateSync();
      return true;
    }

    case 'fetchOutboxReadDate': {
      const { chat, messageId } = a0;
      if (!chat?.id || !messageId) return undefined;
      return bridgeFetch('mark_seen', {
        body: { ...buildTargetQuery(chat.id), message_id: messageId, read_receipt_only: true },
      });
    }
    case 'markMessageListRead':
    case 'markMessagesRead': {
      const chat = a0?.chat as ApiChat;
      const maxId = Number(a0?.maxId || a0?.messageId || 0);
      if (!chat?.id || !Number.isSafeInteger(maxId) || maxId <= 0) return false;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const result = await bridgeFetch<{ success: boolean }>('mark_seen', {
            body: { ...buildTargetQuery(chat.id), message_id: maxId },
          });
          return result.success;
        } catch {
          if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 800 * (attempt + 1)));
        }
      }
      return false;
    }

    case 'pinMessage': {
      const chat = a0?.chat as ApiChat;
      const parsed = parsePeerId(chat.id);
      await bridgeFetch('pin_message', {
        body: {
          action: a0?.isUnpin ? 'unpin' : 'pin',
          chatType: parsed.kind === 'direct' && parsed.id === meId ? 'saved' : parsed.kind,
          chatId: parsed.id,
          message_id: Number(a0?.messageId || 0),
        },
      });
      return true;
    }

    case 'sendMessageAction': {
      const peer = a0?.peer || a0?.chat;
      if (!peer?.id) return undefined;
      const parsed = parsePeerId(peer.id);
      if (parsed.kind === 'channel') return undefined;
      const actionType = a0?.action?.type || 'typing';
      const mapped = actionType === 'recordAudio'
        ? 'record_voice'
        : (actionType === 'recordRound' || actionType === 'recordVideo'
          ? 'record_video'
          : (actionType === 'uploadPhoto'
            ? 'upload_photo'
            : (actionType === 'uploadVideo'
              ? 'upload_video'
              : (actionType === 'uploadDocument' || actionType === 'uploadFile' ? 'upload_file' : 'typing'))));
      await bridgeFetch('activity', {
        body: {
          chatType: parsed.kind,
          chatId: parsed.id,
          activityType: mapped,
          activityValue: actionType === 'cancel' ? '' : '1',
        },
      }).catch(() => undefined);
      return undefined;
    }

    // ───────── Reactions ─────────
    case 'sendReaction': {
      const chat = a0?.chat as ApiChat;
      const messageId = Number(a0?.messageId || 0);
      const reactions = Array.isArray(a0?.reactions) ? a0.reactions : [];
      const emojis = [...new Set(reactions.map((r: any) => r.emoticon).filter(Boolean))].slice(-3);
      if (!messageId) return undefined;
      const previous = reactionWrites.get(messageId);
      bumpReactionWriteEpoch(messageId);
      const request = (previous || Promise.resolve()).catch(() => undefined).then(() =>
        bridgeFetch('emotes', { body: { mid: messageId, emojis }, signal: AbortSignal.timeout?.(12000) }));
      reactionWrites.set(messageId, request);
      let res;
      try {
        res = await request;
        if (reactionWrites.get(messageId) !== request) return true;
      } finally {
        if (reactionWrites.get(messageId) === request) {
          reactionWrites.delete(messageId);
          bumpReactionWriteEpoch(messageId);
        }
      }
      const sets = res?.sets || {};
      if (!Object.prototype.hasOwnProperty.call(sets, String(messageId)) && !Object.prototype.hasOwnProperty.call(sets, messageId)) {
        throw new LiquidApiError('Reaction was not saved', 500, 'REACTION_SAVE_FAILED');
      }
      const rows = sets[String(messageId)] ?? sets[messageId] ?? [];
      emitter?.({
        '@type': 'updateMessage',
        chatId: chat.id,
        id: messageId,
        message: {
          reactions: {
            canSeeList: false,
            results: mapMessageReactions(rows) || [],
          },
        },
      });
      triggerImmediateSync();
      return true;
    }

    case 'fetchMessageReactions': {
      const chat = a0?.chat as ApiChat;
      const ids = (Array.isArray(a0?.ids) ? a0.ids : []).map((id: number) => Number(id)).filter((id: number) => id > 0);
      if (!chat?.id || !ids.length) return true;
      const res = await bridgeFetch<{ sets?: Record<string, any[]> }>('emotes', {
        body: { ids: ids.slice(0, 100) }, signal: AbortSignal.timeout?.(12000),
      });
      const sets = res?.sets || {};
      ids.forEach((id: number) => {
        const rows = sets[String(id)] ?? sets[id] ?? [];
        emitter?.({
          '@type': 'updateMessage',
          chatId: chat.id,
          id,
          message: {
            reactions: {
              canSeeList: false,
              results: mapMessageReactions(rows) || [],
            },
          },
        });
      });
      return true;
    }

    case 'fetchAvailableReactions':
      return FALLBACK_AVAILABLE_REACTIONS;
    case 'fetchTopReactions':
      return FALLBACK_AVAILABLE_REACTIONS.map((r) => r.reaction);
    case 'fetchDefaultTagReactions':
      return FALLBACK_AVAILABLE_REACTIONS.slice(0, 8).map((r) => r.reaction);

    // ───────── Search (Privacy-safe) ─────────
    case 'searchChats': {
      const query = String(a0?.query || '').trim();
      if (!query) return { accountResultIds: [], globalResultIds: [] };
      let res: { users?: any[]; groups?: any[]; channels?: any[] } | undefined;
      try {
        res = await bridgeFetch<{ users?: any[]; groups?: any[]; channels?: any[] }>('search_users', {
          query: { term: query },
        });
      } catch {
        return { accountResultIds: [], globalResultIds: [] };
      }
      const accountResultIds: string[] = [];
      const globalResultIds: string[] = [];
      (res?.users || []).forEach((u) => {
        const isMyContact = Boolean(Number(u.is_my_contact));
        const mapped = mapUser({ ...u, ...(isMyContact ? { is_contact: true } : {}) }, meId);
        const chat = mapChat(u, meId);
        emitter?.({ '@type': 'updateUser', id: mapped.user.id, user: mapped.user });
        emitter?.({ '@type': 'updateUserStatus', userId: mapped.user.id, status: mapped.status });
        emitter?.({ '@type': 'updateChat', id: chat.id, chat });
        if (isMyContact) {
          accountResultIds.push(mapped.user.id);
        } else {
          globalResultIds.push(mapped.user.id);
        }
      });
      (res?.groups || []).forEach((g) => {
        const chat = mapChat({ type: 'group', ...g, is_not_joined: !g.group_role }, meId);
        emitter?.({ '@type': 'updateChat', id: chat.id, chat });
        if (g.group_role) {
          accountResultIds.push(chat.id);
        } else {
          globalResultIds.push(chat.id);
        }
      });
      (res?.channels || []).forEach((c) => {
        const chat = mapChat({ type: 'channel', ...c, is_not_joined: !c.channel_role }, meId);
        emitter?.({ '@type': 'updateChat', id: chat.id, chat });
        if (c.channel_role) {
          accountResultIds.push(chat.id);
        } else {
          globalResultIds.push(chat.id);
        }
      });
      const uniqueAccountIds = Array.from(new Set(accountResultIds));
      const accountSet = new Set(uniqueAccountIds);
      const uniqueGlobalIds = Array.from(new Set(globalResultIds)).filter((id) => !accountSet.has(id));
      return {
        accountResultIds: uniqueAccountIds,
        globalResultIds: uniqueGlobalIds,
      };
    }

    case 'searchMessagesInChat': {
      const chat = (a0?.peer || a0?.chat) as ApiChat;
      const parsed = parsePeerId(chat.id);
      const res = await bridgeFetch<{ messages?: any[]; next?: number }>('find', {
        body: {
          kind: parsed.kind,
          id: parsed.id,
          q: String(a0?.query || ''),
          filter: ({ media: 'PhotoVideo', documents: 'Document', audio: 'Music', voice: 'RoundVoice', links: 'Url', gif: 'Gif', polls: 'Poll' } as Record<string, string>)[a0?.type] || a0?.type || '',
          limit: Number(a0?.limit || 40),
          before: Number(a0?.offsetId || 0),
        },
      });
      const messages = (res?.messages || []).map((r) => mapMessage(r, chat.id, meId));
      await fetchReactionsForMessages(chat.id, messages);
      return { messages, users: [], chats: [], userStatusesById: {}, totalCount: res?.next ? undefined : messages.length, nextOffsetId: res?.next || undefined };
    }

    case 'searchMessagesGlobal': {
      const res = await bridgeFetch<{ messages?: any[]; next?: number }>('find', {
        body: { q: String(a0?.query || ''), filter: ({ media: 'PhotoVideo', documents: 'Document', audio: 'Music', voice: 'RoundVoice', links: 'Url', gif: 'Gif', polls: 'Poll' } as Record<string, string>)[a0?.type] || a0?.type || '', limit: Number(a0?.limit || 30) },
      });
      const messages = (res?.messages || []).map((r) => {
        const cid = r.group_id ? groupPeerId(r.group_id) : (r.channel_id ? channelPeerId(r.channel_id) : userPeerId(r.user_id || r.sender_id));
        return mapMessage(r, cid, meId);
      });
      return {
        messages,
        users: [],
        chats: [],
        userStatusesById: {},
        totalCount: res?.next ? messages.length + 1 : messages.length,
        nextOffsetRate: 0,
        nextOffsetId: res?.next || undefined,
      };
    }

    // ───────── Contacts ─────────
    case 'fetchContactList': {
      const res = await bridgeFetch<{ contacts?: any[] }>('contacts');
      const users: ApiUser[] = [];
      const userStatusesById: Record<string, any> = {};
      (res?.contacts || []).forEach((c) => {
        const mapped = mapUser({ ...c, is_contact: true }, meId);
        users.push(mapped.user);
        userStatusesById[mapped.user.id] = mapped.status;
      });
      return { users, userStatusesById };
    }

    case 'importContact': {
      const rawIdentifier = String(a0?.phone || a0?.phoneNumber || a0?.username || '').trim().replace(/^@+/, '');
      if (!rawIdentifier) return undefined;
      const firstName = String(a0?.firstName || '').trim();
      const lastName = String(a0?.lastName || '').trim();
      const customName = [firstName, lastName].filter(Boolean).join(' ');
      const body: Record<string, any> = /^\d+$/.test(rawIdentifier)
        ? { contact_id: Number(rawIdentifier) }
        : { username: rawIdentifier };
      if (customName) {
        body.custom_name = customName;
      }
      let addRes: { success?: boolean; contact_id?: number } | undefined;
      try {
        addRes = await bridgeFetch<{ success?: boolean; contact_id?: number }>('add_contact', { body });
      } catch {
        return undefined;
      }
      const contactId = Number(addRes?.contact_id || 0);
      if (!contactId || contactId === meId) return undefined;
      try {
        const profileRes = await bridgeFetch<{ profile?: any }>('user_profile', { query: { user_id: contactId } });
        if (profileRes?.profile) {
          const mergedProfile = {
            ...profileRes.profile,
            is_contact: true,
            ...(customName ? { full_name: customName } : {}),
          };
          const { user, status } = mapUser(mergedProfile, meId);
          const chat = mapChat(mergedProfile, meId);
          emitter?.({ '@type': 'updateUser', id: user.id, user });
          emitter?.({ '@type': 'updateUserStatus', userId: user.id, status });
          emitter?.({ '@type': 'updateChat', id: chat.id, chat });
          return user.id;
        }
      } catch {
        // Fallback minimal user/chat update if profile fetch fails
      }
      const fallbackId = userPeerId(contactId);
      const isUsername = !/^\d+$/.test(rawIdentifier);
      const fallbackUser: ApiUser = {
        id: fallbackId,
        isMin: false,
        isContact: true,
        type: 'userTypeRegular',
        firstName: firstName || rawIdentifier,
        lastName: lastName || undefined,
        usernames: isUsername ? [{ username: rawIdentifier, isEditable: true, isActive: true }] : undefined,
        hasUsername: isUsername,
        phoneNumber: '',
        color: { type: 'regular', color: contactId % 7 },
      };
      emitter?.({ '@type': 'updateUser', id: fallbackId, user: fallbackUser });
      emitter?.({
        '@type': 'updateChat',
        id: fallbackId,
        chat: {
          id: fallbackId,
          type: 'chatTypePrivate',
          title: customName || rawIdentifier,
          usernames: fallbackUser.usernames,
          hasUsername: fallbackUser.hasUsername,
          isListed: true,
        },
      });
      return fallbackId;
    }

    case 'updateContact': {
      const uid = Number(a0?.id || a0?.userId || 0);
      if (uid <= 0) return false;
      const customName = [String(a0?.firstName || '').trim(), String(a0?.lastName || '').trim()].filter(Boolean).join(' ');
      try {
        await bridgeFetch('add_contact', { body: { contact_id: uid, custom_name: customName } });
        return true;
      } catch {
        return false;
      }
    }

    case 'deleteContact': {
      const uid = Number(a0?.id || a0?.userId || 0);
      if (uid > 0) {
        await bridgeFetch('delete_contact', { body: { contact_id: uid } });
      }
      return true;
    }

    // ───────── Users & Profile ─────────
    case 'fetchFullUser': {
      const uid = Number(a0?.id || meId);
      const res = await bridgeFetch<{ profile?: any }>('user_profile', { query: { user_id: uid } });
      if (!res?.profile) return undefined;
      const { user, status } = mapUser(res.profile, meId);
      return {
        user,
        fullInfo: mapUserFullInfo(res.profile),
        status,
        users: [],
        chats: [],
        userStatusesById: { [user.id]: status },
      };
    }

    case 'updateProfile': {
      const firstName = String(a0?.firstName || '').trim();
      const lastName = String(a0?.lastName || '').trim();
      const fullName = [firstName, lastName].filter(Boolean).join(' ');
      await bridgeFetch('update_profile', {
        body: { full_name: fullName, bio: String(a0?.about ?? '') },
      });
      return true;
    }

    case 'updateUsername': {
      const username = String(a0?.username ?? a0 ?? '').trim().replace(/^@/, '');
      const response = await bridgeFetch('manage', { body: { op: 'rename_user', username } });
      if (!response.available) return false;
      return true;
    }

    case 'updateBirthday': {
      const birthday = a0 && typeof a0 === 'object' && a0.day && a0.month
        ? { day: Number(a0.day), month: Number(a0.month), ...(a0.year ? { year: Number(a0.year) } : {}) }
        : null;
      await bridgeFetch('birthday', { body: { op: 'set', birthday } });
      if (meId) {
        emitter?.({
          '@type': 'updateUserFullInfo',
          id: userPeerId(meId),
          fullInfo: { birthday: birthday || undefined },
        });
      }
      return true;
    }

    case 'fetchProfilePhotos': {
      const peer = a0?.peer;
      if (!peer?.id) return { photos: [], count: 0, nextOffsetId: undefined };
      const parsed = parsePeerId(String(peer.id));
      let rawPic: string | undefined;
      let isPersonal = false;
      if (parsed.kind === 'direct') {
        const res = await bridgeFetch<{ profile?: any }>('user_profile', { query: { user_id: parsed.id } });
        const prof = res?.profile;
        if (!prof) return { photos: [], count: 0, nextOffsetId: undefined };
        const isSelf = parsed.id === meId;
        const personalPic = !isSelf && prof.personal_avatar_url ? prof.personal_avatar_url : undefined;
        isPersonal = Boolean(personalPic);
        rawPic = personalPic || (!prof.profile_pic_hidden ? prof.profile_pic : undefined);
      } else {
        const res = await bridgeFetch<any>('manage', { body: { op: 'list', kind: parsed.kind, id: parsed.id } });
        rawPic = res?.info?.pic;
      }
      const picUrl = avatarUrlForPic(rawPic);
      if (!picUrl) {
        return { photos: [], count: 0, nextOffsetId: undefined };
      }
      const peerId = String(peer.id);
      const avatarPhotoId = avatarIdForPic(isPersonal ? 'lc_pav' : 'lc_av', peerId, rawPic);
      registerAvatarUrls(peerId, avatarPhotoId, picUrl, 'image/jpeg');
      return {
        photos: [{
          mediaType: 'photo',
          id: avatarPhotoId,
          date: Math.floor(Date.now() / 1000),
          sizes: [
            { type: 'm', width: 320, height: 320 },
            { type: 'x', width: 640, height: 640 },
          ],
          isVideo: false,
        }],
        count: 1,
        nextOffsetId: undefined,
      };
    }

    case 'uploadProfilePhoto': {
      const raw = a0;
      const blob: Blob | undefined = raw instanceof Blob
        ? raw
        : (raw?.photo?.file instanceof Blob
          ? raw.photo.file
          : (raw?.photo instanceof Blob
            ? raw.photo
            : (raw?.file instanceof Blob ? raw.file : undefined)));
      if (!blob) return undefined;
      const mime = (blob.type || '').toLowerCase();
      const ext = mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : mime.includes('gif') ? 'gif' : 'jpg';
      const fd = new FormData();
      fd.append('profile_pic', blob, `avatar.${ext}`);
      const res = await bridgeFetch<any>('update_profile_pic', { body: fd });
      if (!res?.profile_pic) return undefined;
      const selfId = userPeerId(meId);
      const picUrl = avatarUrlForPic(res.profile_pic);
      const sessionObj = getLiquidSession();
      if (sessionObj) {
        sessionObj.profile_pic = String(res.profile_pic);
      }
      if (!picUrl) return undefined;
      const avatarPhotoId = avatarIdForPic('lc_av', selfId, res.profile_pic);
      registerAvatarUrls(selfId, avatarPhotoId, picUrl, mime || 'image/jpeg');
      seedMediaCache(`photo${avatarPhotoId}`, blob, MEDIA_CACHE_NAME_AVATARS);
      emitter?.({
        '@type': 'updateUser',
        id: selfId,
        user: { avatarPhotoId },
      });
      return {
        photo: {
          mediaType: 'photo',
          id: avatarPhotoId,
          date: Math.floor(Date.now() / 1000),
          sizes: [
            { type: 'm', width: 320, height: 320 },
            { type: 'x', width: 640, height: 640 },
          ],
          isVideo: false,
        },
      };
    }

    case 'deleteProfilePhotos': {
      await bridgeFetch<any>('update_profile_pic', { body: { op: 'remove' } });
      const selfId = userPeerId(meId);
      const sessionObj = getLiquidSession();
      if (sessionObj) {
        sessionObj.profile_pic = 'default.png';
      }
      clearAvatarUrls(selfId);
      emitter?.({
        '@type': 'updateUser',
        id: selfId,
        user: { avatarPhotoId: undefined },
      });
      return true;
    }

    // ───────── Privacy Settings (MySQL persisted & server enforced) ─────────
    case 'fetchPrivacySettings': {
      const privacyKey = a0 as ApiPrivacyKey;
      const res = await bridgeFetch<{ settings?: Record<string, any> }>('settings');
      const s = res?.settings || {};
      if (privacyKey === 'lastSeen') return { rules: buildPrivacySettings(s.last_seen_privacy) };
      if (privacyKey === 'profilePhoto') return { rules: buildPrivacySettings(s.profile_photo_privacy) };
      if (privacyKey === 'bio') return { rules: buildPrivacySettings(s.bio_privacy) };
      return { rules: buildPrivacySettings('everyone') };
    }

    case 'setPrivacySettings': {
      const privacyKey = a0 as ApiPrivacyKey;
      const rules = a1 as { visibility?: any };
      const val = mapPrivacyFromApi(rules?.visibility);
      const patch: Record<string, string> = {};
      if (privacyKey === 'lastSeen') patch.last_seen_privacy = val;
      if (privacyKey === 'profilePhoto') patch.profile_photo_privacy = val;
      if (privacyKey === 'bio') patch.bio_privacy = val;
      if (Object.keys(patch).length) {
        await bridgeFetch('settings', { body: patch });
      }
      return { rules: buildPrivacySettings(val) };
    }

    // ───────── Media Download ─────────
    case 'downloadMedia': {
      const url = String(a0?.url || '');
      const onProgress: ApiOnProgress | undefined = a1;
      const mediaFormat: ApiMediaFormat = a0?.mediaFormat ?? ApiMediaFormat.BlobUrl;
      let resolved = getRegisteredMediaUrl(url);
      if (!resolved && url.startsWith('documentlc_asr_')) {
        const modelFile = url.slice('documentlc_asr_'.length).split('?')[0];
        if (LIQUID_ASR_MODELS.some((m) => m.file === modelFile)) {
          resolved = registerDirectMediaUrl(
            url.split('?')[0],
            `./asr_model.php?model=${encodeURIComponent(modelFile)}`,
            'application/octet-stream',
          );
        }
      }
      if (!resolved) return undefined;
      const res = await fetch(resolved, { credentials: 'same-origin' });
      const resContentType = res.headers.get('Content-Type') || '';
      if (!res.ok) {
        if (url.startsWith('documentlc_asr_')) {
          let errMsg = `HTTP ${res.status}`;
          if (resContentType.includes('json')) {
            const j = await res.json().catch(() => undefined);
            if (j?.message) errMsg = String(j.message);
          }
          throw new Error(errMsg);
        }
        return undefined;
      }
      if (url.startsWith('documentlc_asr_') && (resContentType.includes('text/html') || resContentType.includes('application/json'))) {
        const text = await res.text().catch(() => '');
        let errMsg = 'Invalid speech model response';
        try {
          const j = JSON.parse(text);
          if (j?.message) errMsg = String(j.message);
        } catch {
          // keep default message
        }
        throw new Error(errMsg);
      }
      const mimeType = getRegisteredMediaMime(url) || resContentType || 'application/octet-stream';
      const contentLength = Number(res.headers.get('Content-Length') || 0);
      let dataBlob: Blob;
      if (onProgress && res.body && contentLength > 0) {
        const reader = res.body.getReader();
        const chunks: Uint8Array<ArrayBuffer>[] = [];
        let loaded = 0;
        for (;;) {
          if (onProgress.isCanceled) {
            await reader.cancel().catch(() => undefined);
            return undefined;
          }
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            chunks.push(value as Uint8Array<ArrayBuffer>);
            loaded += value.byteLength;
            onProgress(Math.min(0.99, loaded / contentLength));
          }
        }
        if (url.startsWith('documentlc_asr_') && loaded < contentLength) {
          throw new Error(`Incomplete download (${loaded}/${contentLength} bytes)`);
        }
        onProgress(1);
        dataBlob = new Blob(chunks, { type: mimeType });
      } else {
        dataBlob = await res.blob();
        onProgress?.(1);
      }
      if (mediaFormat === ApiMediaFormat.Text) {
        return { dataBlob: await dataBlob.text(), mimeType };
      }
      // Persist downloaded media in Cache API (skip TinyASR models which use OPFS)
      if (!url.startsWith('documentlc_asr_')) {
        const isAvatarCache = url.startsWith('avatar') || url.startsWith('profile')
          || url.startsWith('photolc_av_') || url.startsWith('photolc_pav_');
        if (isAvatarCache && resContentType.includes('text/html')) {
          return undefined;
        }
        const cacheName = isAvatarCache ? MEDIA_CACHE_NAME_AVATARS : MEDIA_CACHE_NAME;
        const typedBlob = dataBlob.type ? dataBlob : new Blob([dataBlob], { type: mimeType });
        void cacheApi.save(cacheName, url, typedBlob);
        return { dataBlob: typedBlob, mimeType };
      }
      return { dataBlob, mimeType };
    }

    // ───────── Speech / TinyASR On-Device Models ─────────
    case 'fetchTranscriptionModels':
      return getLiquidTranscriptionModels();
    case 'fetchTranscriptionLangs':
      return undefined;

    // ───────── Languages (EN, FA RTL, AZ) ─────────
    case 'fetchLanguages':
      return LIQUID_LANGUAGES;
    case 'fetchLanguage':
      return getLiquidLanguage(String(a0?.langCode || 'en'));
    case 'fetchLangPack': {
      const code = String(a0?.langCode || 'en');
      return getLiquidLangPack(code);
    }
    case 'fetchLangDifference': {
      const code = String(a0?.langCode || 'en');
      return a0.fromVersion >= 4 ? undefined
        : { ...await getLiquidLangPack(code), fromVersion: a0.fromVersion, keysToRemove: [] };
    }
    case 'fetchLangStrings': {
      const code = String(a0?.langCode || 'en');
      return getLiquidLangPack(code);
    }

    // ───────── Themes, Wallpapers & Peer Colors ─────────
    case 'fetchChatThemes':
      return { chatThemes: LIQUID_CHAT_THEMES };
    case 'fetchWallpapers':
      return { wallpapers: LIQUID_WALLPAPERS, hash: 'lc_wp_v1' };
    case 'uploadWallpaper': {
      const file: Blob | undefined = a0;
      if (!file) return undefined;
      const res = await uploadLiquidFile(file, 'wallpaper.jpg', 'image');
      const docId = `lc_wp_u_${Date.now()}`;
      registerMediaUrl(`wallpaper${docId}`, res.file_url, res.mime_type || 'image/jpeg');
      registerMediaUrl(`document${docId}`, res.file_url, res.mime_type || 'image/jpeg');
      return {
        wallpaper: {
          slug: docId,
          document: {
            mediaType: 'document',
            id: docId,
            fileName: res.file_name,
            size: res.file_size,
            mimeType: res.mime_type || 'image/jpeg',
          },
          settings: { isBlurred: false, intensity: 50 },
        },
      };
    }
    case 'setChatWallpaper': {
      const chatId = String(a0?.chat?.id || '');
      const wp = a0?.wallpaper;
      if (!chatId) return false;
      if (!wp) {
        await bridgeFetch('chat_wallpapers', { body: { op: 'reset', chat_key: chatId } });
      } else {
        await bridgeFetch('chat_wallpapers', {
          body: {
            op: 'set',
            chat_key: chatId,
            slug: wp.slug || '',
            file_url: wp.document?.id ? (getRegisteredMediaUrl(`document${wp.document.id}`) || '') : '',
            is_blurred: Boolean(a0?.settings?.isBlurred ?? wp.settings?.isBlurred),
            intensity: Number(a0?.settings?.intensity ?? wp.settings?.intensity ?? 50),
            settings: a0?.settings || wp.settings || {},
          },
        });
      }
      return true;
    }
    case 'fetchPeerColors':
      return { colors: LIQUID_PEER_COLORS, hash: 'lc_pc_1' };
    case 'fetchPeerProfileColors':
      return { colors: LIQUID_PEER_COLORS, hash: 'lc_ppc_1' };

    // ───────── Stickers, Emoji Status, GIFs & Emoji Keywords ─────────
    case 'fetchStickerSets':
      return { hash: 'lc_packs_4', sets: [...EXTRA_PACKS, LIQUID_DUCK_STICKER_SET] };
    case 'fetchInstalledStickerSets':
      return { hash: 'lc_packs_4', sets: [...EXTRA_PACKS, LIQUID_DUCK_STICKER_SET] };
    case 'fetchCustomEmoji':
      return (a0?.documentId || []).map((id: string) => findLiquidStickerById(String(id))).filter(Boolean);
    case 'fetchCustomEmojiSets':
      return { hash: 'lc_status_4', sets: [LIQUID_STATUS_EMOJI_SET] };
    case 'fetchRecentEmojiStatuses':
      return { hash: 'lc_recent_4', emojiStatuses: LIQUID_STATUS_EMOJIS.slice(0, 16) };
    case 'fetchDefaultStatusIcons':
      return { id: STATUS_EMOJI_SET_ID, accessHash: '0' };
    case 'fetchDefaultStatusEmojis':
      return { set: LIQUID_STATUS_EMOJI_SET, stickers: LIQUID_STATUS_EMOJIS };
    case 'fetchFeaturedEmojiStickers':
      return {
        hash: 'lc_status_feat_1',
        sets: [LIQUID_STATUS_EMOJI_SET],
        isPremium: false,
      };
    case 'fetchStickers':
    case 'fetchStickerSet': {
      const info = a0?.stickerSetInfo || a0 || {};
      const extraPack = EXTRA_PACKS.find((pack) => pack.id === info.id || pack.shortName === info.shortName);
      if (extraPack) return { set: extraPack, stickers: extraPack.stickers };
      if (info.id === STATUS_EMOJI_SET_ID || info.shortName === 'liquid_status') {
        return { set: LIQUID_STATUS_EMOJI_SET, stickers: LIQUID_STATUS_EMOJIS };
      }
      if (info.id === DUCK_STICKER_SET_ID || info.shortName === 'liquid_duck') {
        return { set: LIQUID_DUCK_STICKER_SET, stickers: LIQUID_DUCK_STICKERS };
      }
      return undefined;
    }
    case 'updateEmojiStatus': {
      const emojiStatus = a0?.emojiStatus ?? a0;
      const docId = emojiStatus?.documentId ? String(emojiStatus.documentId) : '';
      await bridgeFetch('emoji_status', { body: { op: 'set', emoji_status: docId } });
      if (meId) {
        emitter?.({
          '@type': 'updateUser',
          id: userPeerId(meId),
          user: { emojiStatus: docId ? { type: 'regular', documentId: docId } : undefined },
        });
      }
      return true;
    }
    case 'fetchStickersForEmoji': {
      const emojiQuery = String(a0?.emoji || '');
      if (emojiQuery.includes('👋') || emojiQuery.includes('greet')) {
        return { hash: 'lc_greet_1', stickers: LIQUID_GREETING_STICKERS };
      }
      const matches = [
        ...LIQUID_DUCK_STICKERS.filter((s) => s.emoji && emojiQuery.includes(s.emoji)),
        ...LIQUID_ANIMATED_EMOJIS.filter((s) => s.emoji && emojiQuery.includes(s.emoji)),
      ];
      return {
        hash: `lc_emo_${emojiQuery}`,
        stickers: matches.length ? matches : LIQUID_GREETING_STICKERS.slice(0, 4),
      };
    }
    case 'fetchAnimatedEmojis':
      return { set: LIQUID_ANIMATED_EMOJI_SET, stickers: LIQUID_ANIMATED_EMOJIS };
    case 'fetchAnimatedEmojiEffects':
      return LIQUID_ANIMATED_EMOJI_EFFECTS_SET;
    case 'sendPollVote': {
      const messageId = Number(a0?.messageId || 0);
      const options = Array.isArray(a0?.options) ? a0.options.map(String) : [];
      const res = await bridgeFetch<{ data?: any }>('poll_todo', {
        body: { op: 'vote', message_id: messageId, options },
      });
      if (res?.data) {
        const pollObj = mapPollPayloadToContent(res.data, meId || 0, Boolean(res.data?.poll?.isCreator));
        emitter?.({
          '@type': 'updateMessagePoll',
          pollId: String(pollObj.summary.id),
          pollUpdate: pollObj,
        });
      }
      return true;
    }
    case 'closePoll': {
      const messageId = Number(a0?.messageId || 0);
      const res = await bridgeFetch<{ data?: any }>('poll_todo', {
        body: { op: 'close', message_id: messageId },
      });
      if (res?.data) {
        const pollObj = mapPollPayloadToContent(res.data, meId || 0, true);
        emitter?.({
          '@type': 'updateMessagePoll',
          pollId: String(pollObj.summary.id),
          pollUpdate: pollObj,
        });
      }
      return true;
    }
    case 'appendPollAnswer': {
      const messageId = Number(a0?.messageId || 0);
      const text = typeof a0?.text === 'string' ? a0.text : String(a0?.text?.text || '');
      const res = await bridgeFetch<{ data?: any }>('poll_todo', {
        body: { op: 'append_answer', message_id: messageId, text },
      });
      if (res?.data) {
        const pollObj = mapPollPayloadToContent(res.data, meId || 0, Boolean(res.data?.poll?.isCreator));
        emitter?.({
          '@type': 'updateMessagePoll',
          pollId: String(pollObj.summary.id),
          pollUpdate: pollObj,
        });
      }
      return true;
    }
    case 'loadPollOptionResults': {
      const messageId = Number(a0?.messageId || 0);
      const option = String(a0?.option || '');
      const res = await bridgeFetch<{ voter_ids?: string[] }>('poll_todo', {
        body: { op: 'voters', message_id: messageId, option },
      }).catch(() => ({ voter_ids: [] }));
      const ids = (res?.voter_ids || []).map((id) => userPeerId(id));
      return {
        votes: ids.map((peerId) => ({ peerId, date: Math.floor(Date.now() / 1000) })),
        count: ids.length,
        nextOffset: undefined,
      };
    }
    case 'toggleTodoCompleted': {
      const chat = a0?.chat as ApiChat;
      const messageId = Number(a0?.messageId || 0);
      const completedIds = Array.isArray(a0?.completedIds) ? a0.completedIds.map(Number) : [];
      const incompletedIds = Array.isArray(a0?.incompletedIds) ? a0.incompletedIds.map(Number) : [];
      const res = await bridgeFetch<{ data?: any }>('poll_todo', {
        body: { op: 'toggle_todo', message_id: messageId, completed_ids: completedIds, incompleted_ids: incompletedIds },
      });
      if (res?.data && chat?.id) {
        emitter?.({
          '@type': 'updateMessage',
          chatId: chat.id,
          id: messageId,
          message: {
            content: {
              todo: {
                mediaType: 'todo',
                todo: res.data.todo,
                completions: Array.isArray(res.data.completions) ? res.data.completions : [],
              },
            },
          },
        });
      }
      return true;
    }
    case 'appendTodoList': {
      const chat = a0?.chat as ApiChat;
      const messageId = Number(a0?.message?.id || a0?.messageId || 0);
      const items = Array.isArray(a0?.items) ? a0.items : [];
      const res = await bridgeFetch<{ data?: any }>('poll_todo', {
        body: { op: 'append_todo', message_id: messageId, items },
      });
      if (res?.data && chat?.id) {
        emitter?.({
          '@type': 'updateMessage',
          chatId: chat.id,
          id: messageId,
          message: {
            content: {
              todo: {
                mediaType: 'todo',
                todo: res.data.todo,
                completions: Array.isArray(res.data.completions) ? res.data.completions : [],
              },
            },
          },
        });
      }
      return true;
    }
    case 'editTodo': {
      const chat = a0?.chat as ApiChat;
      const messageId = Number(a0?.messageId || 0);
      const todo = a0?.todo?.todo || a0?.todo;
      const res = await bridgeFetch<{ data?: any }>('poll_todo', {
        body: { op: 'edit_todo', message_id: messageId, todo },
      });
      if (res?.data && chat?.id) {
        emitter?.({
          '@type': 'updateMessage',
          chatId: chat.id,
          id: messageId,
          message: {
            content: {
              todo: {
                mediaType: 'todo',
                todo: res.data.todo,
                completions: Array.isArray(res.data.completions) ? res.data.completions : [],
              },
            },
          },
        });
      }
      return true;
    }
    case 'fetchUnreadPollVotes':
    case 'readAllPollVotes':
      return undefined;
    case 'fetchEmojiKeywords':
      return { version: 1, keywords: LIQUID_EMOJI_KEYWORDS };

    case 'fetchSavedGifs': {
      const res = await bridgeFetch<{ items?: any[] }>('saved_gifs', { body: { op: 'list' } }).catch(() => ({ items: [] }));
      const gifs = (res?.items || []).map((g: any) => {
        const gid = String(g.gif_key);
        registerMediaUrl(`document${gid}`, g.file_url, g.mime_type || 'video/mp4');
        return {
          mediaType: 'video' as const,
          id: gid,
          mimeType: g.mime_type || 'video/mp4',
          fileName: `${gid}.mp4`,
          width: Number(g.width || 320),
          height: Number(g.height || 240),
          duration: Number(g.duration || 0),
          size: Number(g.file_size || 0),
          isGif: true,
          supportsStreaming: true,
        };
      });
      return { hash: String(gifs.length), gifs };
    }
    case 'saveGif': {
      const gif = a0?.gif;
      if (!gif?.id) return false;
      if (a0?.shouldUnsave) {
        await bridgeFetch('saved_gifs', { body: { op: 'unsave', gif_key: String(gif.id) } });
      } else {
        const url = getRegisteredMediaUrl(`document${gif.id}`) || getRegisteredMediaUrl(`video${gif.id}`) || '';
        await bridgeFetch('saved_gifs', {
          body: {
            op: 'save',
            gif_key: String(gif.id),
            file_url: url.startsWith('../') ? url.slice(3) : url,
            mime_type: gif.mimeType || 'video/mp4',
            width: gif.width || 320,
            height: gif.height || 240,
            duration: gif.duration || 0,
            file_size: gif.size || 0,
          },
        });
      }
      return true;
    }
    case 'searchGifs': {
      const res = await dispatchLiquidMethod('fetchSavedGifs', [{}]);
      return { results: res?.gifs || [], nextOffset: '' };
    }

    // ───────── Saved Profile Music ─────────
    case 'fetchSavedMusicIds': {
      const res = await bridgeFetch<{ items?: any[] }>('saved_music', { body: { op: 'list', user_id: meId } }).catch(() => ({ items: [] }));
      return (res?.items || []).map((i: any) => String(i.media_key));
    }
    case 'fetchSavedMusic': {
      const targetUserId = a0?.user?.id ? Number(parsePeerId(String(a0.user.id)).id) : meId;
      const offset = Number(a0?.offset || 0);
      const limit = Number(a0?.limit || 50);
      const res = await bridgeFetch<{ items?: any[]; count?: number }>('saved_music', {
        body: { op: 'list', user_id: targetUserId, offset, limit },
      }).catch(() => ({ items: [], count: 0 }));
      const items = Array.isArray(res?.items) ? res.items : [];
      const audios: ApiAudio[] = items.reduce<ApiAudio[]>((acc, item) => {
        const mapped = mapSavedMusicItem(item);
        if (mapped) acc.push(mapped);
        return acc;
      }, []);
      return {
        audios,
        count: Number(res?.count ?? audios.length),
      };
    }
    case 'saveMusic': {
      const audio = a0?.audio;
      if (!audio?.id) return false;
      if (a0?.shouldRemove) {
        await bridgeFetch('saved_music', { body: { op: 'unsave', media_key: String(audio.id) } });
      } else {
        let rawUrl = getRegisteredMediaUrl(`document${audio.id}`) || '';
        if (rawUrl.startsWith(window.location.origin)) {
          rawUrl = rawUrl.slice(window.location.origin.length);
        }
        rawUrl = rawUrl.replace(/^\.\//, '').replace(/^(\.\.\/)+/, '').replace(/^\/+/, '');
        if (!rawUrl || rawUrl.startsWith('blob:') || rawUrl.startsWith('data:')) {
          return false;
        }
        await bridgeFetch('saved_music', {
          body: {
            op: 'save',
            media_key: String(audio.id),
            file_url: rawUrl,
            title: audio.title || audio.fileName || 'Audio',
            performer: audio.performer || '',
            duration: Number(audio.duration || 0),
            mime_type: audio.mimeType || 'audio/mpeg',
            file_size: Number(audio.size || 0),
          },
        });
      }
      return true;
    }

    // ───────── Personal Contact Photo (Owner-Only) ─────────
    case 'uploadContactProfilePhoto': {
      const targetUser = a0?.user;
      const photoBlob: Blob | undefined = a0?.photo;
      if (!targetUser?.id || !photoBlob) return false;
      const targetUid = Number(targetUser.id);
      const up = await uploadLiquidFile(photoBlob, 'personal_avatar.jpg', 'personal_avatar' as any);
      await bridgeFetch('personal_avatar', {
        body: { op: 'set', target_user_id: targetUid, file_url: up.file_url },
      });
      const targetPeer = userPeerId(targetUid);
      const avatarId = avatarIdForPic('lc_pav', targetPeer, up.file_url);
      registerAvatarUrls(targetPeer, avatarId, up.file_url, 'image/jpeg');
      emitter?.({
        '@type': 'updateUser',
        id: targetPeer,
        user: { avatarPhotoId: avatarId },
      });
      return true;
    }

    // ───────── Chat Folders (MySQL Persisted) ─────────
    case 'fetchChatFolders': {
      const res = await bridgeFetch<{ folders?: any[] }>('chat_folders', { body: { op: 'list' } }).catch(() => ({ folders: [] }));
      const byId: Record<number, any> = {};
      const orderedIds: number[] = [0];
      (res?.folders || []).forEach((f: any) => {
        const fid = Number(f.folder_id);
        let parsedFilter: any = {};
        try { parsedFilter = JSON.parse(f.filter_json || '{}'); } catch { /* ignore */ }
        byId[fid] = {
          ...parsedFilter,
          id: fid,
          title: { text: String(f.title || 'Folder'), entities: [] },
          emoticon: f.emoticon || undefined,
          color: f.color !== null && f.color !== undefined ? Number(f.color) : undefined,
        };
        orderedIds.push(fid);
      });
      return { byId, orderedIds };
    }
    case 'createChatFolder': {
      const folder = a0 || {};
      const fid = Number(folder.id || (Math.floor(Date.now() / 1000) % 100000) + 2);
      const titleText = typeof folder.title === 'string' ? folder.title : (folder.title?.text || 'Folder');
      await bridgeFetch('chat_folders', {
        body: {
          op: 'save',
          folder_id: fid,
          title: titleText,
          emoticon: folder.emoticon || '',
          color: folder.color ?? null,
          filter: folder,
        },
      });
      return { ...folder, id: fid, title: { text: titleText, entities: [] } };
    }
    case 'editChatFolder': {
      const fid = Number(a0?.id || a0?.folderUpdate?.id || 0);
      const folder = a0?.folderUpdate || a0 || {};
      const titleText = typeof folder.title === 'string' ? folder.title : (folder.title?.text || 'Folder');
      if (fid >= 2) {
        await bridgeFetch('chat_folders', {
          body: {
            op: 'save',
            folder_id: fid,
            title: titleText,
            emoticon: folder.emoticon || '',
            color: folder.color ?? null,
            filter: folder,
          },
        });
      }
      return true;
    }
    case 'deleteChatFolder': {
      const fid = Number(a0 || 0);
      if (fid >= 2) {
        await bridgeFetch('chat_folders', { body: { op: 'delete', folder_id: fid } });
      }
      return true;
    }
    case 'sortChatFolders': {
      const ids = Array.isArray(a0) ? a0.filter((id: number) => id >= 2) : [];
      await bridgeFetch('chat_folders', { body: { op: 'sort', ordered_ids: ids } });
      return true;
    }
    case 'toggleDialogFilterTags':
      return true;

    // ───────── Active Sessions ─────────
    case 'fetchAuthorizations': {
      const res = await bridgeFetch<{ sessions?: any[] }>('sessions');
      const authorizations: Record<string, any> = {};
      (res?.sessions || []).forEach((s: any, idx: number) => {
        const hash = String(s.id || idx);
        authorizations[hash] = {
          hash,
          deviceModel: s.device_name || 'Web Browser',
          platform: s.user_agent?.includes('Mobile') ? 'Mobile' : 'Desktop',
          systemVersion: '',
          appName: 'Liquid Chat',
          appVersion: 'Web A',
          dateCreated: s.created_at ? Math.floor(Date.parse(s.created_at) / 1000) : Math.floor(Date.now() / 1000),
          dateActive: s.last_active ? Math.floor(Date.parse(s.last_active) / 1000) : Math.floor(Date.now() / 1000),
          ip: s.ip_address || '',
          country: '',
          region: '',
          isCurrent: Boolean(s.is_current),
        };
      });
      return { authorizations, ttlDays: 365 };
    }

    // ───────── Clean Immediate Stubs (Zero Perpetual Loading in Settings / UI!) ─────────
    case 'fetchConfig':
    case 'fetchAppConfig':
      // Return undefined so Web A preserves its complete INITIAL_GLOBAL_STATE defaults (autologinDomains, peerColors, etc.)
      return undefined;
    case 'fetchGlobalPrivacySettings':
      return { shouldArchiveAndMuteNewNonContact: false };
    case 'fetchBlockedUsers':
      return { users: [], blockedIds: [], totalCount: 0 };
    case 'fetchWebAuthorizations':
      return { webAuthorizations: [], users: [] };
    case 'fetchPasskeys':
      return [];
    case 'fetchAccountTTL':
      return { days: 365 };
    case 'fetchDefaultHistoryTtl':
      return 0;
    case 'fetchContentSettings':
      return { isSensitiveEnabled: false, canChangeSensitive: false };
    case 'fetchPasswordInfo':
      return { hasPassword: false };
    case 'fetchRecommendedChatFolders':
      return [];
    case 'loadAttachBots':
    case 'fetchCommunities':
    case 'fetchJoinedCommunities':
    case 'fetchFeed':
    case 'fetchFeedHiddenChannels':
    case 'fetchAllStories':
    case 'fetchPeersStories':
    case 'fetchAvailableEffects':
    case 'fetchGenericEmojiEffects':
    case 'fetchBoostStatus':
    case 'fetchMyBoosts':
    case 'fetchNotificationSettings':
    case 'fetchNotificationExceptions':
    case 'fetchMessageViews':
      return undefined;
    case 'fetchPeerStories':
      return { stories: {}, lastReadStoryId: undefined };
    case 'fetchPeerProfileStories':
    case 'fetchStoriesArchive':
    case 'fetchAlbumStories':
      return { stories: {}, pinnedIds: [], count: 0 };
    case 'checkUsername': {
      const username = String(a0?.username ?? a0 ?? '').trim().replace(/^@/, '');
      if (!/^[a-zA-Z0-9_]{3,32}$/.test(username)) return { result: false, error: 'USERNAME_INVALID' };
      const response = await bridgeFetch('manage', { body: { op: 'check_user', username } });
      return { result: response.available };
    }
    case 'updateGlobalPrivacySettings':
    case 'updateNotificationSettings':
    case 'updateContentSettings':
    case 'setDefaultHistoryTtl':
    case 'setAccountTTL':
      return true;
    case 'fetchExistingWaltBalance':
    case 'fetchWalletState':
    case 'fetchStarsStatus':
    case 'fetchStarsSubscriptions':
    case 'fetchStarsTransactions':
    case 'fetchTonRevenueStatus':
      return undefined;

    default: {
      // Never hang or crash on unsupported Telegram-only endpoints
      return undefined;
    }
  }
}

export { buildError };
