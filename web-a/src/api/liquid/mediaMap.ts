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

export function getRegisteredMediaUrl(hash: string): string | undefined {
  if (!hash) return undefined;
  const direct = urlByHash.get(hash);
  if (direct) return direct;

  // Strip query suffixes such as `?size=m` or `?size=x` used by Web A media components
  const baseKey = hash.split('?')[0];
  const baseMatch = urlByHash.get(baseKey);
  if (baseMatch) return baseMatch;

  // Fallback for avatar prefixes (`avatar123`, `avatar-123`)
  if (baseKey.startsWith('avatar')) {
    const idPart = baseKey.slice('avatar'.length);
    return urlByHash.get(`avatar${idPart}`);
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
