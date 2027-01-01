import { useEffect, useRef, useState } from '@teact';
import { MAIN_IDB_STORE } from '../../util/browser/idb';
import { getLiquidSession } from '../../api/liquid/client';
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
    window.addEventListener('edit-wallpaper', edit);
    return () => window.removeEventListener('edit-wallpaper', edit);
  }, [wall, chatId]);
  useEffect(() => {
    const src = image ? URL.createObjectURL(image) : '';
    setUrl(src);
    return () => { if (src) URL.revokeObjectURL(src); };
  }, [image]);
  async function save(reset: boolean) {
    const data = reset || !image ? undefined : { image, blur };
    try {
      await MAIN_IDB_STORE.set(key, data || null);
      setWall(data);
      setDraft(undefined);
      setOpen(false);
      setError(false);
    } catch { setError(true); }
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
        {error && <p role="alert">{lang('ErrorUnspecified')}</p>}
        <button className="lc-wall-save" disabled={!image} onClick={() => save(false)}>{lang('Save')}</button>
        <button onClick={() => save(true)}>{lang('ThemeResetToDefaults')}</button>
      </div>
    </Modal>
  </>;
}
