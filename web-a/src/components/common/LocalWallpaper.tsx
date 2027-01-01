import { useEffect, useRef, useState } from '@teact';
import { MAIN_IDB_STORE } from '../../util/browser/idb';
import { bridgeFetch, getLiquidSession } from '../../api/liquid/client';
import useLang from '../../hooks/useLang';
import Modal from '../ui/Modal';

type Wall = { image: Blob; blur: number };
const accountKey = () => 'wall-v1-' + getLiquidSession()?.user_id;
export function readBlur() {
  return localStorage.getItem(accountKey() + ':enabled') === '1';
}
export function saveBlur(enabled: boolean) {
  localStorage.setItem(accountKey() + ':enabled', enabled ? '1' : '0');
}
export function GlobalBlur() {
  const lang = useLang();
  const [amount, setAmount] = useState(Number(localStorage.getItem(accountKey()) ?? 12));
  return <label className="lc-slider">{lang('BackgroundBlurred')} · {amount}px
    <input type="range" min="0" max="32" value={amount} onInput={(e) => {
      const n = Number(e.currentTarget.value);
      localStorage.setItem(accountKey(), String(n));
      document.documentElement.style.setProperty('--lc-blur', n + 'px');
      setAmount(n);
    }} />
  </label>;
}

export default function LocalWallpaper({ chatId }: { chatId?: string }) {
  const lang = useLang();
  const key = accountKey() + ':' + chatId;
  const direct = Boolean(chatId && /^\d+$/.test(chatId) && chatId !== String(getLiquidSession()?.user_id));
  const fa = lang.isRtl;
  const [share, setShare] = useState(true);
  const [busy, setBusy] = useState(false);
  const [wall, setWall] = useState<Wall>();
  const [draft, setDraft] = useState<Blob>();
  const [blur, setBlur] = useState(0);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState(false);
  const [url, setUrl] = useState('');
  const picker = useRef<HTMLInputElement>();
  const image = (open && draft) || wall?.image;
  const strength = open ? blur : wall?.blur || 0;
  useEffect(() => {
    let active = true;
    document.documentElement.style.setProperty('--lc-blur', (Number(localStorage.getItem(accountKey()) ?? 12)) + 'px');
    if (chatId) MAIN_IDB_STORE.get<Wall>(key).then((data) => {
      if (active) setWall(data);
    }).catch(() => setError(true));
    return () => { active = false; };
  }, [key]);
  useEffect(() => {
    const edit = (event: Event) => {
      if ((event as CustomEvent).detail !== chatId) return;
      setDraft(undefined);
      setBlur(wall?.blur || 0);
      setOpen(true);
    };
    const apply = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (detail.chatId === chatId) setWall(detail.wall);
    };
    window.addEventListener('lc-wall-applied', apply);
    window.addEventListener('edit-wallpaper', edit);
    return () => {
      window.removeEventListener('edit-wallpaper', edit);
      window.removeEventListener('lc-wall-applied', apply);
    };
  }, [wall, chatId]);
  useEffect(() => {
    const src = image ? URL.createObjectURL(image) : '';
    setUrl(src);
    return () => { if (src) URL.revokeObjectURL(src); };
  }, [image]);
  async function save(reset: boolean) {
    if (busy) return;
    setBusy(true);
    let data = reset || !image ? undefined : { image, blur };
    try {
      if (direct && data && share) {
        const encoded = await encodeWallpaper(data.image);
        await offerRequest(chatId!, 'send', { image: encoded, blur });
        data = { image: decodeWallpaper(encoded), blur };
      } else if (direct) {
        await offerRequest(chatId!, 'cancel');
      }
      await MAIN_IDB_STORE.set(key, data || null);
      setWall(data);
      setDraft(undefined);
      setOpen(false);
      setError(false);
    } catch { setError(true); } finally { setBusy(false); }
  }
  const style = 'background-image:url("' + url + '");filter:blur(' + strength + 'px)';
  return <>
    {url && image && <div className="lc-wall" style={style} />}
    <Modal className="lc-wall-dialog" isOpen={open} hasCloseButton title={lang('ChatBackground')} onClose={() => setOpen(false)}>
      <div className="lc-wall-edit">
        <button className="lc-upload" onClick={() => picker.current?.click()}>
          <i className="icon icon-media" /> {lang('UploadImage')}
        </button>
        {url && image && <div><div className="lc-wall" style={style} /></div>}
        <input hidden ref={picker} type="file" accept="image/jpeg,image/png,image/webp" onChange={async () => {
          const file = picker.current?.files?.[0];
          if (!file) return;
          picker.current!.value = '';
          try {
            if (file.size > 16 * 1024 * 1024) throw new Error();
            const bitmap = await createImageBitmap(file);
            bitmap.close();
            setDraft(file);
            setError(false);
          } catch { setError(true); }
        }} />
        <label className="lc-slider lc-blur-control">
          <span>{lang('BackgroundBlurred')}<output dir="ltr">{blur} px</output></span>
          <input disabled={!image} dir="ltr" style={`--progress:${blur * 100 / 32}%`} type="range" min="0" max="32" value={blur} onInput={(e) => setBlur(Number(e.currentTarget.value))} />
        </label>
        {direct && image && <label className="lc-wall-share">
          <input type="checkbox" checked={share} onChange={(e) => setShare(e.currentTarget.checked)} />
          {fa ? 'این تصویر را به طرف مقابل هم پیشنهاد بده' : 'Suggest this wallpaper to the other person'}
        </label>}
        {error && <p role="alert">{lang('ErrorUnspecified')}</p>}
        <button className="lc-wall-save" disabled={!image || busy} onClick={() => save(false)}>{lang('Save')}</button>
        <button disabled={busy} onClick={() => save(true)}>{lang('ThemeResetToDefaults')}</button>
      </div>
    </Modal>
  </>;
}

function offerRequest(chatId: string, cmd: string, fields = {}) {
  return bridgeFetch('manage', { body: { op: 'wall_offer', peer: Number(chatId), cmd, ...fields },
    signal: AbortSignal.timeout?.(18000) });
}

async function encodeWallpaper(file: Blob) {
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    for (const size of [1600, 1200, 900, 640]) {
      const ratio = Math.min(1, size / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
      canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
      const context = canvas.getContext('2d')!;
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const encoded = canvas.toDataURL('image/jpeg', .85).split(',')[1];
      if (encoded && encoded.length < 1100000) return encoded;
    }
    throw new Error('Image too large');
  } finally { bitmap.close(); }
}

function decodeWallpaper(image: string) {
  return new Blob([Uint8Array.from(atob(image), (c) => c.charCodeAt(0))], { type: 'image/jpeg' });
}

type Offer = { version: string; name: string };
export function WallpaperOffer({ chatId }: { chatId: string }) {
  const lang = useLang();
  const fa = lang.isRtl;
  const [offer, setOffer] = useState<Offer>();
  const [preview, setPreview] = useState<{ version: string; image: string; blur: number }>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const receive = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (detail.chatId !== chatId) return;
      if (detail.offer?.version !== offer?.version) {
        setPreview(undefined);
        setFailed(false);
        setOffer(detail.offer || undefined);
      }
    };
    window.addEventListener('lc-wall-offer', receive);
    return () => window.removeEventListener('lc-wall-offer', receive);
  }, [chatId, offer]);
  async function handle(cmd: 'preview' | 'apply' | 'dismiss') {
    if (busy || !offer) return;
    const { version } = offer;
    setBusy(true);
    setFailed(false);
    try {
      if (cmd === 'preview') {
        const data = await offerRequest(chatId, 'preview', { version });
        setPreview({ version, image: data.image, blur: data.blur });
        return;
      }
      if (cmd === 'apply' && preview?.version === version) {
        const wall = { image: decodeWallpaper(preview.image), blur: preview.blur };
        await MAIN_IDB_STORE.set(accountKey() + ':' + chatId, wall);
        window.dispatchEvent(new CustomEvent('lc-wall-applied', { detail: { chatId, wall } }));
      }
      await offerRequest(chatId, 'dismiss', { version });
      setOffer(undefined);
      setPreview(undefined);
    } catch { setFailed(true); } finally { setBusy(false); }
  }
  if (!offer) return undefined;
  const title = fa ? 'تصویر پس‌زمینه چت' : 'Chat Wallpaper';
  return <>
    <div className="lc-wall-invite" dir={fa ? 'rtl' : 'ltr'}>
      <button disabled={busy} onClick={() => handle('preview')}>
        <i className="icon icon-media" />
        <span>{failed ? lang('ErrorUnspecified') : fa ? offer.name + ' پس‌زمینه چت را تغییر داد. شما هم اعمال می‌کنید؟'
          : offer.name + ' changed the chat wallpaper. Use it too?'}</span>
        <b>{fa ? 'مشاهده' : 'View'}</b>
      </button>
      <button disabled={busy} aria-label={lang('Close')} onClick={() => handle('dismiss')}>×</button>
    </div>
    <Modal className="lc-wall-dialog" isOpen={Boolean(preview && preview.version === offer.version)}
      hasCloseButton title={title} onClose={() => setPreview(undefined)}>
      <div className="lc-wall-edit">
        {preview && <div><div className="lc-wall"
          style={'background-image:url("data:image/jpeg;base64,' + preview.image + '");filter:blur(' + preview.blur + 'px)'} /></div>}
        {failed && <p role="alert">{lang('ErrorUnspecified')}</p>}
        <button className="lc-wall-save" disabled={busy} onClick={() => handle('apply')}>
          {fa ? 'اعمال برای این چت' : 'Apply to this chat'}
        </button>
        <button disabled={busy} onClick={() => handle('dismiss')}>{fa ? 'نه، ممنون' : 'No thanks'}</button>
      </div>
    </Modal>
  </>;
}
