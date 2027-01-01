// Registry mapping Telegram Web A virtual media hashes to authenticated Liquid Chat file URLs.

const urlByHash = new Map<string, string>();
const mimeByHash = new Map<string, string>();

const APP_BASE_PREFIX = '../';

export function resolveLiquidUrl(rawUrl?: string | null): string | undefined {
  if (!rawUrl) return undefined;
  const trimmed = String(rawUrl).trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith('blob:') || trimmed.startsWith('data:')) {
    return trimmed;
  }
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    try {
      const parsed = new URL(trimmed, window.location.href);
      if (parsed.origin !== window.location.origin) {
        return undefined;
      }
      return parsed.href;
    } catch {
      return undefined;
    }
  }
  if (trimmed.startsWith('/')) {
    return trimmed;
  }
  return `${APP_BASE_PREFIX}${trimmed.replace(/^\.\//, '')}`;
}

export function registerMediaUrl(hash: string, rawUrl?: string | null, mimeType?: string): string | undefined {
  const resolved = resolveLiquidUrl(rawUrl);
  if (!hash || !resolved) return undefined;
  urlByHash.set(hash, resolved);
  if (mimeType) {
    mimeByHash.set(hash, mimeType);
  }
  return resolved;
}

export function registerDirectMediaUrl(hash: string, rawUrl?: string | null, mimeType?: string): string | undefined {
  if (!hash || !rawUrl) return undefined;
  urlByHash.set(hash, rawUrl);
  if (mimeType) {
    mimeByHash.set(hash, mimeType);
  }
  return rawUrl;
}

export function registerAvatarUrls(peerId: string, avatarPhotoId: string, rawUrl?: string | null, mimeType = 'image/jpeg'): string | undefined {
  const resolved = resolveLiquidUrl(rawUrl);
  if (!peerId || !avatarPhotoId || !resolved) return undefined;
  urlByHash.set(`avatar${peerId}`, resolved);
  urlByHash.set(`profile${peerId}`, resolved);
  urlByHash.set(`photo${avatarPhotoId}`, resolved);
  urlByHash.set(`avatar${peerId}?${avatarPhotoId}`, resolved);
  urlByHash.set(`profile${peerId}?${avatarPhotoId}`, resolved);
  if (mimeType) {
    mimeByHash.set(`avatar${peerId}`, mimeType);
    mimeByHash.set(`profile${peerId}`, mimeType);
    mimeByHash.set(`photo${avatarPhotoId}`, mimeType);
    mimeByHash.set(`avatar${peerId}?${avatarPhotoId}`, mimeType);
    mimeByHash.set(`profile${peerId}?${avatarPhotoId}`, mimeType);
  }
  return resolved;
}

export function clearAvatarUrls(peerId: string) {
  if (!peerId) return;
  urlByHash.delete(`avatar${peerId}`);
  urlByHash.delete(`profile${peerId}`);
  for (const key of Array.from(urlByHash.keys())) {
    if (key.startsWith(`avatar${peerId}?`) || key.startsWith(`profile${peerId}?`)) {
      urlByHash.delete(key);
    }
  }
}

export function getRegisteredMediaUrl(hash: string): string | undefined {
  if (!hash) return undefined;
  const direct = urlByHash.get(hash);
  if (direct) return direct;

  const qIdx = hash.indexOf('?');
  const baseKey = qIdx >= 0 ? hash.slice(0, qIdx) : hash;
  const queryPart = qIdx >= 0 ? hash.slice(qIdx + 1) : '';

  // Versioned avatar query (e.g. `profile123?lc_av_123_abc` or `avatar123?lc_av_123_abc`)
  if (queryPart && (baseKey.startsWith('avatar') || baseKey.startsWith('profile'))) {
    const versioned = urlByHash.get(`photo${queryPart}`);
    if (versioned) return versioned;
  }

  const baseMatch = urlByHash.get(baseKey);
  if (baseMatch) return baseMatch;

  // Fallback between `avatar<id>` and `profile<id>` prefixes
  if (baseKey.startsWith('avatar')) {
    const idPart = baseKey.slice('avatar'.length);
    return urlByHash.get(`avatar${idPart}`) || urlByHash.get(`profile${idPart}`);
  }
  if (baseKey.startsWith('profile')) {
    const idPart = baseKey.slice('profile'.length);
    return urlByHash.get(`profile${idPart}`) || urlByHash.get(`avatar${idPart}`);
  }
  return undefined;
}

export function getRegisteredMediaMime(hash: string): string | undefined {
  return mimeByHash.get(hash) || mimeByHash.get(hash.split('?')[0]);
}

export function isLiquidMediaHash(hash: string): boolean {
  return Boolean(getRegisteredMediaUrl(hash));
}

export function clearMediaMap() {
  urlByHash.clear();
  mimeByHash.clear();
}
