// Pure mapping layer between Liquid Chat PHP/MySQL rows and Telegram Web A API types.
import type {
  ApiAudio,
  ApiChat,
  ApiChatAdminRights,
  ApiChatBannedRights,
  ApiChatFullInfo,
  ApiChatMember,
  ApiMessage,
  ApiMessageEntity,
  ApiPrivacySettings,
  ApiReactionCount,
  ApiRichMessage,
  ApiUser,
  ApiUserFullInfo,
  ApiUserStatus,
  MediaContent,
  PrivacyVisibility,
} from '../types';

import { ApiMessageEntityTypes } from '../types';
import { previewUrl } from './preview';
import { CHANNEL_ID_BASE } from '../../config';
import { getServerTimeOffset } from './client';
import { registerAvatarUrls, registerMediaUrl } from './mediaMap';
import { findLiquidStickerById, LIQUID_STATUS_EMOJIS } from './offlinePacks';

export const DEFAULT_USER_PIC = 'default.png';
export const DEFAULT_GROUP_PIC = 'default_group.png';
export const DEFAULT_CHANNEL_PIC = 'default_channel.png';
export const SAVED_PIC = 'saved.png';

// Peer ID encoding aligned with Web A's `src/util/entities/ids.ts`
export function userPeerId(userId: number | string): string {
  return String(Number(userId));
}

export function groupPeerId(groupId: number | string): string {
  return String(-Math.abs(Number(groupId)));
}

export function channelPeerId(channelId: number | string): string {
  return String(-(CHANNEL_ID_BASE + BigInt(Math.abs(Number(channelId)))));
}

export type ParsedPeerId =
  | { kind: 'direct'; id: number }
  | { kind: 'group'; id: number }
  | { kind: 'channel'; id: number };

export function parsePeerId(peerId: string): ParsedPeerId {
  const n = BigInt(peerId);
  if (n > 0n) {
    return { kind: 'direct', id: Number(n) };
  }
  if (n < -CHANNEL_ID_BASE) {
    return { kind: 'channel', id: Number(-n - CHANNEL_ID_BASE) };
  }
  return { kind: 'group', id: Number(-n) };
}

export function isEmailLike(value?: string | null): boolean {
  if (!value) return false;
  const trimmed = String(value).trim();
  return trimmed.includes('@') && trimmed.includes('.');
}

export function sanitizePublicUsername(username?: string | null): string | undefined {
  if (!username) return undefined;
  const cleaned = String(username).trim().replace(/^@+/, '');
  if (!cleaned || cleaned.includes('@') || cleaned === 'saved') {
    return undefined;
  }
  return cleaned;
}

export function countEmojiOnly(text?: string): number | undefined {
  if (!text) return undefined;
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 32) return undefined;
  if (/\s/.test(trimmed)) {
    const parts = trimmed.split(/\s+/);
    if (parts.length > 3) return undefined;
    if (parts.every((p) => /^\p{Extended_Pictographic}[\uFE0F\u200D\p{Extended_Pictographic}\u{1F3FB}-\u{1F3FF}]*$/u.test(p))) {
      return parts.length;
    }
    return undefined;
  }
  if (/^(?:\p{Regional_Indicator}{2}|[#*0-9]\uFE0F?\u20E3)$/u.test(trimmed)) return 1;
  if (/^[\p{Extended_Pictographic}\uFE0F\u200D\u{1F3FB}-\u{1F3FF}]+$/u.test(trimmed)) {
    try {
      const segs = Array.from(new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(trimmed));
      if (segs.length >= 1 && segs.length <= 3) return segs.length;
    } catch {
      return 1;
    }
  }
  return undefined;
}

// Always returns exact UTC Unix epoch seconds so browser Intl.DateTimeFormat shows true local clock time.
export function parseDbTimestamp(raw?: string | number | null, unixOverride?: string | number | null): number {
  if (unixOverride !== undefined && unixOverride !== null && Number(unixOverride) > 100000) {
    const u = Number(unixOverride);
    return u > 1e12 ? Math.floor(u / 1000) : Math.floor(u);
  }
  if (!raw) return Math.floor(Date.now() / 1000);
  if (typeof raw === 'number') {
    return raw > 1e12 ? Math.floor(raw / 1000) : Math.floor(raw);
  }
  const s = String(raw).trim();
  if (/^\d+$/.test(s)) {
    const n = Number(s);
    return n > 1e12 ? Math.floor(n / 1000) : Math.floor(n);
  }
  const normalized = s.includes('T') ? s : s.replace(' ', 'T');
  const hasTz = normalized.endsWith('Z') || /[+-]\d{2}:\d{2}$/.test(normalized);
  const parsed = Date.parse(hasTz ? normalized : `${normalized}Z`);
  if (!Number.isFinite(parsed)) {
    return Math.floor(Date.now() / 1000);
  }
  return hasTz ? Math.floor(parsed / 1000) : Math.floor(parsed / 1000) - getServerTimeOffset();
}

export function avatarIdForPic(prefix: string, peerId: string, pic?: string | null): string {
  const clean = String(pic || '').replace(/[^a-zA-Z0-9]/g, '');
  if (!clean) return `${prefix}_${peerId}`;
  // Short deterministic version suffix so newly uploaded avatars immediately bypass cache
  let h = 2166136261;
  for (let i = 0; i < clean.length; i++) {
    h ^= clean.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `${prefix}_${peerId}_${(h >>> 0).toString(36)}`;
}

export function avatarUrlForPic(pic?: string | null): string | undefined {
  if (!pic) return undefined;
  const clean = String(pic).trim();
  if (!clean || clean === DEFAULT_USER_PIC || clean === DEFAULT_GROUP_PIC || clean === DEFAULT_CHANNEL_PIC || clean === SAVED_PIC) {
    return undefined;
  }
  if (clean.startsWith('api/file.php') || clean.startsWith('uploads/')) {
    return clean;
  }
  return `uploads/images/${encodeURIComponent(clean)}`;
}

export function mapPrivacyToApi(raw?: string | null): PrivacyVisibility {
  if (raw === 'contacts') return 'contacts';
  if (raw === 'nobody') return 'nobody';
  return 'everybody';
}

export function mapPrivacyFromApi(raw?: PrivacyVisibility | string): 'everyone' | 'contacts' | 'nobody' {
  if (raw === 'contacts') return 'contacts';
  if (raw === 'nobody') return 'nobody';
  return 'everyone';
}

export function buildPrivacySettings(raw?: string | null): ApiPrivacySettings {
  return {
    visibility: mapPrivacyToApi(raw),
    allowUserIds: [],
    allowChatIds: [],
    blockUserIds: [],
    blockChatIds: [],
    botsPrivacy: 'none',
  };
}

export function splitFullName(fullName?: string | null, fallback?: string): { firstName: string; lastName?: string } {
  const clean = String(fullName || fallback || 'User').trim();
  const idx = clean.indexOf(' ');
  if (idx <= 0) {
    return { firstName: clean };
  }
  return {
    firstName: clean.slice(0, idx),
    lastName: clean.slice(idx + 1).trim() || undefined,
  };
}

export function mapUserStatus(row: any): ApiUserStatus {
  if (row?.last_seen_hidden) {
    return { type: 'userStatusRecently' };
  }
  const hasTs = Boolean(row?.last_seen || row?.last_seen_unix);
  const ts = hasTs ? parseDbTimestamp(row.last_seen, row.last_seen_unix) : undefined;
  const nowSec = Math.floor(Date.now() / 1000);
  if (row?.status === 'online' && (!ts || nowSec - ts <= 120)) {
    return {
      type: 'userStatusOnline',
      expires: (ts || nowSec) + 95,
    };
  }
  if (ts) {
    return {
      type: 'userStatusOffline',
      wasOnline: ts,
    };
  }
  return { type: 'userStatusRecently' };
}

export function mapUser(row: any, currentUserId: number): { user: ApiUser; status: ApiUserStatus } {
  const uid = Number(row.user_id || row.id);
  const id = userPeerId(uid);
  const isSelf = uid === currentUserId;
  const safeUsername = sanitizePublicUsername(row.username);
  const { firstName, lastName } = splitFullName(
    row.full_name || row.display_name,
    safeUsername || `User ${uid}`,
  );

  // Personal contact photo (visible strictly to the owner) overrides user's public photo
  let avatarPhotoId: string | undefined;
  const personalPic = !isSelf && row.personal_avatar_url ? avatarUrlForPic(row.personal_avatar_url) : undefined;
  const rawPic = personalPic ? row.personal_avatar_url : row.profile_pic;
  const picPath = personalPic || (!row.profile_pic_hidden ? avatarUrlForPic(row.profile_pic) : undefined);
  if (picPath) {
    avatarPhotoId = avatarIdForPic(personalPic ? 'lc_pav' : 'lc_av', id, rawPic);
    registerAvatarUrls(id, avatarPhotoId, picPath, 'image/jpeg');
  }

  let emojiStatus: ApiUser['emojiStatus'];
  if (row.emoji_status) {
    const raw = String(row.emoji_status);
    const match = LIQUID_STATUS_EMOJIS.find((s) => s.id === raw || s.emoji === raw);
    if (match) {
      emojiStatus = { type: 'regular', documentId: match.id };
    }
  }

  const user: ApiUser = {
    id,
    isMin: false,
    ...(isSelf ? { isSelf: true as const } : {}),
    ...(row.is_contact ? { isContact: true as const } : {}),
    type: 'userTypeRegular',
    firstName,
    lastName,
    usernames: safeUsername ? [{ username: safeUsername, isEditable: true, isActive: true }] : undefined,
    hasUsername: Boolean(safeUsername),
    phoneNumber: '',
    avatarPhotoId,
    emojiStatus,
    noStatus: Boolean(row.last_seen_hidden),
    color: { type: 'regular', color: uid % 7 },
  };

  return { user, status: mapUserStatus(row) };
}

export function mapSavedMusicItem(item: any): ApiAudio | undefined {
  if (!item) return undefined;
  const mediaId = String(item.media_key || '');
  const fileUrl = String(item.file_url || '');
  if (!mediaId || !fileUrl) return undefined;
  const mimeType = String(item.mime_type || 'audio/mpeg');
  const ext = mimeType.includes('ogg') ? 'ogg'
    : mimeType.includes('wav') ? 'wav'
      : mimeType.includes('flac') ? 'flac'
        : mimeType.includes('mp4') || mimeType.includes('m4a') ? 'm4a'
          : 'mp3';
  const title = String(item.title || 'Audio');
  registerMediaUrl(`document${mediaId}`, fileUrl, mimeType);
  return {
    mediaType: 'audio',
    id: mediaId,
    mimeType,
    fileName: title.includes('.') ? title : `${title}.${ext}`,
    duration: Number(item.duration || 0),
    size: Number(item.file_size || 0),
    title,
    performer: item.performer ? String(item.performer) : undefined,
  };
}

export function mapUserFullInfo(row: any): ApiUserFullInfo {
  const bio = row?.bio_hidden ? undefined : (row?.bio || undefined);
  let birthday: ApiUserFullInfo['birthday'];
  if (row?.birthday) {
    const raw = typeof row.birthday === 'string'
      ? (() => { try { return JSON.parse(row.birthday); } catch { return undefined; } })()
      : row.birthday;
    if (raw && Number(raw.day) >= 1 && Number(raw.month) >= 1) {
      birthday = {
        day: Number(raw.day),
        month: Number(raw.month),
        ...(raw.year ? { year: Number(raw.year) } : {}),
      };
    }
  }
  const savedMusic = row?.saved_music ? mapSavedMusicItem(row.saved_music) : undefined;
  return {
    bio,
    birthday,
    savedMusic,
    commonChatsCount: 0,
    noVoiceMessages: false,
  };
}

export function mapGroupAdminRights(r?: any): ApiChatAdminRights | undefined {
  if (!r || (r.role !== 'owner' && r.role !== 'admin')) return undefined;
  const isOwner = r.role === 'owner';
  return {
    changeInfo: isOwner || Boolean(Number(r.can_change_info)),
    postMessages: true,
    editMessages: true,
    deleteMessages: isOwner || Boolean(Number(r.can_remove_users)),
    banUsers: isOwner || Boolean(Number(r.can_remove_users)),
    inviteUsers: isOwner || Boolean(Number(r.can_add_users)),
    pinMessages: isOwner || Boolean(Number(r.can_pin_messages)),
    addAdmins: isOwner,
    manageCall: false,
    anonymous: false,
    manageTopics: isOwner || Boolean(Number(r.can_change_info)),
  };
}

export function mapChannelAdminRights(r?: any): ApiChatAdminRights | undefined {
  if (!r || (r.role !== 'owner' && r.role !== 'admin')) return undefined;
  const isOwner = r.role === 'owner';
  return {
    changeInfo: isOwner || Boolean(Number(r.can_manage)),
    postMessages: isOwner || Boolean(Number(r.can_post)),
    editMessages: isOwner || Boolean(Number(r.can_edit)),
    deleteMessages: isOwner || Boolean(Number(r.can_delete)),
    banUsers: isOwner || Boolean(Number(r.can_manage)),
    inviteUsers: isOwner || Boolean(Number(r.can_manage)),
    pinMessages: isOwner || Boolean(Number(r.can_pin)),
    addAdmins: isOwner,
    manageCall: false,
    anonymous: false,
    manageTopics: false,
  };
}

export function mapGroupBannedRights(def?: any): ApiChatBannedRights {
  const canSend = def ? Boolean(Number(def.can_send_messages ?? def.default_send_messages ?? 1)) : true;
  const canMedia = def ? Boolean(Number(def.can_send_media ?? def.default_send_media ?? 1)) : true;
  const canPin = def ? Boolean(Number(def.can_pin_messages ?? def.default_pin_messages ?? 0)) : false;
  const canInvite = def ? Boolean(Number(def.can_add_users ?? def.default_add_users ?? 1)) : true;
  const canInfo = def ? Boolean(Number(def.can_change_info ?? def.default_change_info ?? 0)) : false;
  return {
    sendMessages: !canSend,
    sendMedia: !canMedia,
    sendStickers: !canMedia,
    sendGifs: !canMedia,
    sendGames: !canMedia,
    sendInline: !canMedia,
    embedLinks: !canSend,
    sendPolls: !canSend,
    changeInfo: !canInfo,
    inviteUsers: !canInvite,
    pinMessages: !canPin,
    manageTopics: !canSend,
    sendPhotos: !canMedia,
    sendVideos: !canMedia,
    sendRoundvideos: !canMedia,
    sendAudios: !canMedia,
    sendVoices: !canMedia,
    sendDocs: !canMedia,
    sendPlain: !canSend,
  };
}

export function mapChat(row: any, currentUserId: number): ApiChat {
  if (row.type === 'group' || (row.group_id && !row.channel_id)) {
    const gid = Number(row.group_id || row.id);
    const id = groupPeerId(gid);
    const safeUsername = sanitizePublicUsername(row.group_username || row.username);
    const rawGroupPic = row.group_pic || row.profile_pic;
    const picPath = avatarUrlForPic(rawGroupPic);
    let avatarPhotoId: string | undefined;
    if (picPath) {
      avatarPhotoId = avatarIdForPic('lc_av', id, rawGroupPic);
      registerAvatarUrls(id, avatarPhotoId, picPath, 'image/jpeg');
    }
    const role = row.group_role || row.role || row.my_role;
    const isOwner = role === 'owner' || Number(row.creator_id || row.created_by) === currentUserId;
    return {
      id,
      type: 'chatTypeSuperGroup',
      isForum: Boolean(Number(row.lc_forum)),
      title: row.group_name || row.title || `Group ${gid}`,
      usernames: safeUsername ? [{ username: safeUsername, isEditable: true, isActive: true }] : undefined,
      hasUsername: Boolean(safeUsername),
      membersCount: Number(row.member_count || 1),
      creationDate: row.created_at ? parseDbTimestamp(row.created_at) : undefined,
      avatarPhotoId,
      isProtected: Boolean(Number(row.content_protection || row.protect)),
      isJoinRequest: row.join_policy === 'approval' || row.policy === 'approval',
      color: { type: 'regular', color: gid % 7 },
      isNotJoined: role === null || role === undefined ? Boolean(row.is_not_joined) : false,
      isOwner,
      adminRights: isOwner || role === 'admin' ? mapGroupAdminRights(row.my_rights || { role, can_change_info: 1, can_add_users: 1, can_remove_users: 1, can_pin_messages: 1 }) : undefined,
      defaultBannedRights: mapGroupBannedRights(row),
      isListed: true,
    };
  }

  if (row.type === 'channel' || row.channel_id) {
    const cid = Number(row.channel_id || row.id);
    const id = channelPeerId(cid);
    const safeUsername = sanitizePublicUsername(row.channel_username || row.username);
    const rawChannelPic = row.channel_pic || row.profile_pic;
    const picPath = avatarUrlForPic(rawChannelPic);
    let avatarPhotoId: string | undefined;
    if (picPath) {
      avatarPhotoId = avatarIdForPic('lc_av', id, rawChannelPic);
      registerAvatarUrls(id, avatarPhotoId, picPath, 'image/jpeg');
    }
    const role = row.channel_role || row.role || row.my_role;
    const isOwner = role === 'owner' || Number(row.creator_id || row.created_by) === currentUserId;
    return {
      id,
      type: 'chatTypeChannel',
      title: row.channel_name || row.title || `Channel ${cid}`,
      usernames: safeUsername ? [{ username: safeUsername, isEditable: true, isActive: true }] : undefined,
      hasUsername: Boolean(safeUsername),
      membersCount: Number(row.member_count || 1),
      creationDate: row.created_at ? parseDbTimestamp(row.created_at) : undefined,
      avatarPhotoId,
      isProtected: Boolean(Number(row.content_protection || row.protect)),
      isJoinRequest: Boolean(Number(row.join_request)),
      color: { type: 'regular', color: cid % 7 },
      areSignaturesShown: Boolean(Number(row.sign_messages)),
      isNotJoined: role === null || role === undefined ? Boolean(row.is_not_joined) : false,
      isOwner,
      adminRights: isOwner || role === 'admin' ? mapChannelAdminRights(row.my_rights || { role, can_post: 1, can_edit: 1, can_delete: 1, can_pin: 1, can_manage: 1 }) : undefined,
      isListed: true,
    };
  }

  const uid = Number(row.user_id || row.id);
  const id = userPeerId(uid);
  const isSaved = uid === currentUserId || row.type === 'saved';
  const safeUsername = isSaved ? undefined : sanitizePublicUsername(row.username);
  const personalPic = !isSaved && row.personal_avatar_url ? avatarUrlForPic(row.personal_avatar_url) : undefined;
  const rawPic = personalPic ? row.personal_avatar_url : row.profile_pic;
  const picPath = personalPic || (!isSaved && !row.profile_pic_hidden ? avatarUrlForPic(row.profile_pic) : undefined);
  let avatarPhotoId: string | undefined;
  if (picPath) {
    avatarPhotoId = avatarIdForPic(personalPic ? 'lc_pav' : 'lc_av', id, rawPic);
    registerAvatarUrls(id, avatarPhotoId, picPath, 'image/jpeg');
  }
  return {
    id,
    type: 'chatTypePrivate',
    title: isSaved ? 'Saved Messages' : (row.full_name || row.display_name || safeUsername || `User ${uid}`),
    usernames: safeUsername ? [{ username: safeUsername, isEditable: true, isActive: true }] : undefined,
    hasUsername: Boolean(safeUsername),
    avatarPhotoId,
    isListed: true,
  };
}

export function mapChatFullInfoFromManage(kind: 'group' | 'channel', data: any): ApiChatFullInfo {
  const info = data?.info || {};
  const members: ApiChatMember[] = (data?.list || []).map((m: any) => {
    const uid = Number(m.user_id);
    const rightRow = data?.rights?.[uid];
    const isAdmin = m.role === 'owner' || m.role === 'admin';
    return {
      userId: userPeerId(uid),
      isOwner: m.role === 'owner',
      isAdmin: m.role === 'admin',
      adminRights: isAdmin
        ? (kind === 'group' ? mapGroupAdminRights({ ...rightRow, role: m.role }) : mapChannelAdminRights({ ...rightRow, role: m.role }))
        : undefined,
      bannedRights: kind === 'group' && !isAdmin && rightRow
        ? mapGroupBannedRights(rightRow)
        : undefined,
      joinedDate: 0,
    };
  });

  const adminMembersById: Record<string, ApiChatMember> = {};
  members.forEach((m) => {
    if (m.isOwner || m.isAdmin) adminMembersById[m.userId] = m;
  });

  const joinRequests = (data?.pending || []).map((r: any) => ({
    userId: userPeerId(r.user_id),
    date: Number(r.requested_at || Math.floor(Date.now() / 1000)),
  }));

  return {
    about: info.about || '',
    members,
    adminMembersById,
    canViewMembers: true,
    enabledReactions: { type: 'all' },
    slowMode: kind === 'group' && Number(info.slow) > 0 ? { seconds: Number(info.slow) } : undefined,
    requestsPending: Number(info.requests_pending || joinRequests.length || 0),
    recentRequesterIds: joinRequests.slice(0, 3).map((j: any) => j.userId),
    areSignaturesShown: Boolean(Number(info.sign_messages)),
    inviteLink: info.username ? `${window.location.origin}${window.location.pathname}#${info.username}` : undefined,
  };
}

function parseMediaMeta(rawText: string): { caption: string; entities?: ApiMessageEntity[]; meta: Record<string, any> } {
  if (!rawText) return { caption: '', meta: {} };
  const trimmed = rawText.trim();
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object') {
        const caption = typeof parsed.caption === 'string'
          ? parsed.caption
          : (typeof parsed.text === 'string' ? parsed.text : '');
        const entities = Array.isArray(parsed.entities) ? parsed.entities as ApiMessageEntity[] : undefined;
        return { caption, entities, meta: parsed };
      }
    } catch {
      // Plain text message that happens to look like braces
    }
  }
  return { caption: rawText, meta: {} };
}

function guessMimeFromUrl(url: string, msgType: string): string {
  const lower = url.toLowerCase();
  if (lower.includes('.png')) return 'image/png';
  if (lower.includes('.webp')) return 'image/webp';
  if (lower.includes('.gif')) return 'image/gif';
  if (lower.includes('.svg')) return 'image/svg+xml';
  if (lower.includes('.jpg') || lower.includes('.jpeg')) return 'image/jpeg';
  if (lower.includes('.mp3')) return 'audio/mpeg';
  if (lower.includes('.wav')) return 'audio/wav';
  if (lower.includes('.m4a')) return 'audio/mp4';
  if (lower.includes('.aac')) return 'audio/aac';
  if (lower.includes('.flac')) return 'audio/flac';
  if (lower.includes('.ogg') || lower.includes('.opus')) return 'audio/ogg';
  if (lower.includes('.webm')) return msgType === 'voice' ? 'audio/webm' : 'video/webm';
  if (lower.includes('.mp4') || lower.includes('.m4v')) return 'video/mp4';
  if (lower.includes('.mov')) return 'video/quicktime';
  if (lower.includes('.pdf')) return 'application/pdf';
  if (lower.includes('.zip')) return 'application/zip';
  if (msgType === 'image') return 'image/jpeg';
  if (msgType === 'voice') return 'audio/ogg';
  if (msgType === 'audio') return 'audio/mpeg';
  if (msgType === 'video' || msgType === 'video_note' || msgType === 'gif') return 'video/mp4';
  return 'application/octet-stream';
}

function extractFileName(url: string, meta: Record<string, any>, fallback: string): string {
  if (typeof meta.name === 'string' && meta.name.trim()) return meta.name.trim();
  if (typeof meta.fileName === 'string' && meta.fileName.trim()) return meta.fileName.trim();
  const match = /[?&]file=([^&]+)/.exec(url);
  if (match) {
    const decoded = decodeURIComponent(match[1]);
    const base = decoded.split('/').pop() || fallback;
    return base.replace(/^\d+_[0-9a-f]+_/i, '') || fallback;
  }
  return url.split('/').pop()?.split('?')[0]?.replace(/^\d+_[0-9a-f]+_/i, '') || fallback;
}

export function mapMessageReactions(rows?: any): ApiReactionCount[] | undefined {
  if (rows && !Array.isArray(rows) && rows.counts && typeof rows.counts === 'object') {
    const mine = new Set((Array.isArray(rows.mine) ? rows.mine : []).map((emoji: string) => String(emoji)));
    rows = Object.entries(rows.counts).map(([emoji, count]) => ({
      emoji,
      n: count,
      mine: mine.has(emoji) ? 1 : 0,
    }));
  }
  if (!Array.isArray(rows) || !rows.length) return undefined;
  return rows.map((r) => ({
    chosenOrder: Number(r.mine) ? Number(r.chosen || 0) : undefined,
    count: Number(r.n || r.count || 1),
    reaction: { type: 'emoji', emoticon: String(r.emoji || r.reaction) },
  }));
}

export function mapTextEnvelope(rawText: string): {
  noWebPage?: boolean;
  text?: { text: string; entities?: ApiMessageEntity[]; emojiOnlyCount?: number };
  richMessage?: ApiRichMessage;
} {
  if (!rawText) return {};
  const trimmed = rawText.trim();
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object' && parsed.lc_fmt === 1) {
        const text = typeof parsed.text === 'string' ? parsed.text : '';
        const entities = Array.isArray(parsed.entities) && parsed.entities.length
          ? parsed.entities as ApiMessageEntity[]
          : undefined;
        const richMessage = parsed.richMessage && Array.isArray(parsed.richMessage.blocks) && parsed.richMessage.blocks.length
          ? parsed.richMessage as ApiRichMessage
          : undefined;
        const emojiOnlyCount = !entities?.length && !richMessage ? countEmojiOnly(text) : undefined;
        return {
          noWebPage: parsed.noWebPage === true,
          ...(text ? { text: { text, entities, emojiOnlyCount } } : {}),
          ...(richMessage ? { richMessage } : {}),
        };
      }
    } catch {
      // Plain text message containing JSON braces
    }
  }
  const emojiOnlyCount = countEmojiOnly(rawText);
  return { text: { text: rawText, emojiOnlyCount } };
}

export function mapPollPayloadToContent(payload: any, currentUserId: number, isCreator: boolean): any {
  const rawPoll = payload?.poll || {};
  const rawResults = payload?.results || {};
  const votes: Record<string, string[]> = payload?.votes && typeof payload.votes === 'object' ? payload.votes : {};
  const myVotes = new Set<string>((votes[String(currentUserId)] || []).map(String));
  const rawByOpt = rawResults?.resultByOption && typeof rawResults.resultByOption === 'object'
    ? rawResults.resultByOption
    : {};
  const resultByOption: Record<string, any> = {};
  for (const ans of (rawPoll.answers || [])) {
    const opt = String(ans.option ?? '');
    const entry = rawByOpt[opt] || {};
    resultByOption[opt] = {
      option: opt,
      votersCount: Number(entry.votersCount || 0),
      ...(myVotes.has(opt) ? { isChosen: true } : {}),
    };
  }
  const summary = {
    ...rawPoll,
    id: String(rawPoll.id || '0'),
    hash: String(rawPoll.hash || '0'),
    question: typeof rawPoll.question === 'string' ? { text: rawPoll.question } : (rawPoll.question || { text: '' }),
    answers: Array.isArray(rawPoll.answers) ? rawPoll.answers.map((ans: any, idx: number) => ({
      option: String(ans.option ?? idx),
      text: typeof ans.text === 'string' ? { text: ans.text } : (ans.text || { text: '' }),
      ...(ans.addedBy ? { addedBy: String(ans.addedBy) } : {}),
    })) : [],
    ...(isCreator ? { isCreator: true } : {}),
  };
  const results = {
    totalVoters: Number(rawResults.totalVoters || 0),
    recentVoterIds: Array.isArray(rawResults.recentVoterIds) ? rawResults.recentVoterIds.map(String) : [],
    resultByOption,
    ...(rawResults.solution ? { solution: String(rawResults.solution) } : {}),
    ...(rawResults.solutionEntities ? { solutionEntities: rawResults.solutionEntities } : {}),
  };
  return {
    mediaType: 'poll',
    summary,
    results,
  };
}

export function extractPollFromRow(row: any, currentUserId: number): any | undefined {
  if (String(row?.message_type || '') !== 'poll') return undefined;
  const rawText = String(row?.message_text ?? row?.encrypted_content ?? row?.text ?? '');
  try {
    const payload = JSON.parse(rawText);
    if (!payload?.lc_poll) return undefined;
    const senderId = Number(row.sender_id || row.last_sender_id || 0);
    return mapPollPayloadToContent(payload, currentUserId, senderId === currentUserId);
  } catch {
    return undefined;
  }
}

export function mapMessage(row: any, chatId: string, currentUserId: number): ApiMessage {
  const id = Number(row.message_id || row.id);
  const senderId = Number(row.sender_id || row.last_sender_id || 0);
  const isOutgoing = senderId === currentUserId;
  const msgType = String(row.message_type || 'text');
  const rawText = String(row.message_text ?? row.encrypted_content ?? row.text ?? '');
  const fileUrl = row.file_url || row.fileUrl || '';
  const createdAt = row.created_at || row.message_date;
  const dateUnix = parseDbTimestamp(createdAt, row.created_at_unix);
  const content: MediaContent = {};

  if (msgType === 'sticker') {
    const { meta } = parseMediaMeta(rawText);
    const stkId = String(meta.stickerId || fileUrl.split('/').pop()?.replace(/\.(svg|tgs)$/i, '') || 'lc_stk_duck_wave');
    const localStk = findLiquidStickerById(stkId);
    if (localStk) {
      content.sticker = localStk;
    } else if (fileUrl) {
      const isTgs = /\.tgs(\?|$)/i.test(fileUrl) || Boolean(meta.isLottie);
      const mime = isTgs ? 'application/x-tgsticker' : 'image/svg+xml';
      const mediaId = `lc_stk_${id}`;
      registerMediaUrl(`sticker${mediaId}`, fileUrl, mime);
      registerMediaUrl(`document${mediaId}`, fileUrl, mime);
      content.sticker = {
        mediaType: 'sticker',
        id: mediaId,
        stickerSetInfo: { id: 'lc_pack_duck', accessHash: '0', shortName: 'liquid_duck' },
        emoji: meta.emoji || (isTgs ? '👋' : '🦆'),
        isLottie: isTgs,
        isVideo: false,
        width: isTgs ? 512 : 256,
        height: isTgs ? 512 : 256,
        blobUrl: fileUrl.startsWith('http') || fileUrl.startsWith('.') || fileUrl.startsWith('/') ? fileUrl : `../${fileUrl}`,
      };
    }
  } else if (msgType === 'poll') {
    const pollObj = extractPollFromRow(row, currentUserId);
    if (pollObj?.summary?.id) {
      content.pollId = String(pollObj.summary.id);
    } else {
      content.text = { text: 'Poll' };
    }
  } else if (msgType === 'todo') {
    try {
      const payload = JSON.parse(rawText);
      if (payload?.lc_todo && payload?.todo) {
        content.todo = {
          mediaType: 'todo',
          todo: payload.todo,
          completions: Array.isArray(payload.completions) ? payload.completions : [],
        };
      } else {
        content.text = { text: 'Checklist' };
      }
    } catch {
      content.text = { text: 'Checklist' };
    }
  } else if (msgType === 'text' || !fileUrl) {
    const env = mapTextEnvelope(rawText);
    if (env.noWebPage) content.noWebPage = true;
    if (env.text) {
      content.text = env.text;
      if (!env.richMessage && !env.text.entities?.length) {
        const entities: ApiMessageEntity[] = [];
        const pattern = /(?:^|[\s(<«])((?:https?:\/\/|www\.)[^\s<>"']+|(?:[a-z0-9-]+\.)+[a-z]{2,63}(?:[/?#][^\s<>"']*)?)/gi;
        for (const match of env.text.text.matchAll(pattern)) {
          const token = match[1].replace(/[.,،؛!?؟»]+$/, '');
          const url = previewUrl(token);
          if (!url) continue;
          entities.push({ type: ApiMessageEntityTypes.TextUrl, url,
            offset: match.index! + match[0].length - match[1].length, length: token.length });
        }
        if (entities.length) content.text.entities = entities;
      }
    }
    if (env.richMessage) content.richMessage = env.richMessage;
  } else {
    const { caption, entities, meta } = parseMediaMeta(rawText);
    const mediaId = `lc_m_${id}`;
    const mimeType = String(meta.mime || meta.mimeType || guessMimeFromUrl(fileUrl, msgType));
    const fileName = extractFileName(fileUrl, meta, `${msgType}_${id}`);
    const size = Number(meta.size || meta.fileSize || 1);
    const duration = Number(meta.duration || 0);
    const width = Number(meta.width || 640);
    const height = Number(meta.height || (msgType === 'video_note' ? 400 : 480));
    const isSpoiler = Boolean(meta.isSpoiler);

    if (caption) {
      content.text = {
        text: caption,
        ...(entities?.length ? { entities } : {}),
      };
    }

    if (msgType === 'image') {
      registerMediaUrl(`photo${mediaId}`, fileUrl, mimeType);
      content.photo = {
        mediaType: 'photo',
        id: mediaId,
        date: dateUnix,
        sizes: [{ type: 'x', width, height }],
        ...(isSpoiler ? { isSpoiler: true } : {}),
      };
    } else if (msgType === 'video' || msgType === 'video_note' || msgType === 'gif') {
      const isRound = msgType === 'video_note' || Boolean(meta.isRound);
      const isGif = msgType === 'gif' || Boolean(meta.isGif);
      registerMediaUrl(`document${mediaId}`, fileUrl, mimeType);
      content.video = {
        mediaType: 'video',
        id: mediaId,
        mimeType,
        duration,
        fileName,
        width: isRound ? (width || 400) : width,
        height: isRound ? (height || 400) : height,
        supportsStreaming: true,
        isRound,
        isGif,
        size,
        ...(isSpoiler ? { isSpoiler: true } : {}),
      };
    } else if (msgType === 'voice') {
      registerMediaUrl(`document${mediaId}`, fileUrl, mimeType);
      content.voice = {
        mediaType: 'voice',
        id: mediaId,
        duration: duration || 1,
        waveform: Array.isArray(meta.waveform) ? meta.waveform : undefined,
        size,
      };
    } else if (msgType === 'audio') {
      registerMediaUrl(`document${mediaId}`, fileUrl, mimeType);
      content.audio = {
        mediaType: 'audio',
        id: mediaId,
        mimeType,
        fileName,
        duration,
        size,
        title: meta.title || fileName.replace(/\.[^.]+$/, ''),
        performer: meta.artist || meta.performer || undefined,
      };
    } else {
      registerMediaUrl(`document${mediaId}`, fileUrl, mimeType);
      content.document = {
        mediaType: 'document',
        id: mediaId,
        fileName,
        size,
        mimeType,
      };
    }
  }

  const replyId = Number(row.reply_to_id || 0);
  const reactions = mapMessageReactions(row.reactions);

  return {
    id,
    chatId,
    isOutgoing,
    senderId: senderId > 0 ? userPeerId(senderId) : undefined,
    date: dateUnix,
    readDate: isOutgoing && row.read_at_unix ? Number(row.read_at_unix) : undefined,
    isEdited: Boolean(row.edited_at),
    editDate: row.edited_at ? parseDbTimestamp(row.edited_at) : undefined,
    content,
    replyInfo: Number(row.lc_topic_id) > 1 ? {
      type: 'message', isForumTopic: true,
      replyToMsgId: replyId || Number(row.lc_topic_id), replyToTopId: Number(row.lc_topic_id),
    } : replyId > 0 ? {
      type: 'message',
      replyToMsgId: replyId,
    } : undefined,
    areReactionsPossible: true,
    sendingState: undefined,
    reactions: reactions ? {
      canSeeList: false,
      results: reactions,
    } : undefined,
  };
}
