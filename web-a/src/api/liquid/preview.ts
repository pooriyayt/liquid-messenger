import { bridgeFetch } from './client';

type Preview = { title?: string; description?: string; image?: string };
const cache = new Map<string, Promise<Preview>>();
export function previewUrl(text = '', entities?: { type: string; url?: string }[]) {
  const raw = entities?.find((entity) => entity.type === 'MessageEntityTextUrl')?.url
    || text.match(/(?:^|[\s(<«\[])((?:https?:\/\/|www\.)[^\s<>"']+|(?:[a-z0-9-]+\.)+[a-z]{2,63}(?:[/?#][^\s<>"']*)?)(?=$|[\s),.!?،؛؟»\]])/i)?.[1];
  if (!raw || raw.length > 2048) return undefined;
  try {
    if (/^[a-z][a-z0-9+.-]*:/i.test(raw) && !/^https?:\/\//i.test(raw)) return undefined;
    const clean = raw.replace(/[.,،؛!?؟»\]]+$/u, '').replace(/\)$/, (c) => raw.includes('(') ? c : '');
    const url = new URL(/^https?:\/\//i.test(clean) ? clean : 'https://' + clean);
    if (url.username || url.password || url.port || !/^(?:[a-z0-9-]+\.)+[a-z]{2,63}$/i.test(url.hostname)) return undefined;
    return url.href;
  } catch { return undefined; }
}

export function getPreview(url: string) {
  if (!cache.has(url)) {
    if (cache.size >= 48) cache.delete(cache.keys().next().value!);
    const target = new URL(url);
    target.hash = '';
    cache.set(url, bridgeFetch('manage', { body: { op: 'preview', url: target.href } })
      .then((res) => res.preview || {}).catch(() => { cache.delete(url); return {}; }));
  }
  return cache.get(url)!;
}
