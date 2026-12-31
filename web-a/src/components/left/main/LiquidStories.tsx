import useLang from '../../../hooks/useLang';
import { useEffect, useRef, useState } from '@teact';
import { bridgeFetch, getLiquidSession } from '../../../api/liquid/client';
import useLastCallback from '../../../hooks/useLastCallback';
import Modal from '../../ui/Modal';

type Story = {
  id: number; author: number; full_name: string; caption: string; mime: string;
  bytes?: number; expires: number; seen: number; views: number;
};

export default function LiquidStories() {
  const lang = useLang();
  const tr = (en: string, fa: string, az: string, azb: string) => (
    lang.rawCode === 'fa' ? fa : lang.rawCode === 'az' ? az : lang.rawCode === 'azb' ? azb : en
  );
  const input = useRef<HTMLInputElement>();
  const caption = useRef<HTMLInputElement>();
  const [items, setItems] = useState<Story[]>([]);
  const [selected, setSelected] = useState<number>();
  const [draft, setDraft] = useState<File>();
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const player = useRef<HTMLVideoElement>();
  const [progress, setProgress] = useState(0);
  const [viewers, setViewers] = useState<{ user_id: number; full_name: string }[]>();
  const [confirm, setConfirm] = useState(false);
  const [loaded, setLoaded] = useState(0);
  const [attempt, retry] = useState(0);
  const active = items.find((s) => s.id === selected);
  const own = Boolean(active && Number(active.author) === Number(getLiquidSession()?.user_id));
  const open = Boolean(active || draft);
  const video = (draft?.type || active?.mime || '').startsWith('video/');
  useEffect(() => {
    const el = player.current;
    if (!url || !video || !el) return undefined;
    el.muted = true;
    el.playsInline = true;
    el.controls = true;
    el.onerror = () => setError(tr('Unsupported video. Try H.264 MP4 or WebM.', 'این ویدیو پخش نمی‌شود. MP4 با کدک H.264 یا WebM را امتحان کنید.', 'MP4 (H.264) və ya WebM seçin.', 'MP4 (H.264) یا WebM سئچین.'));
    el.src = url;
    void el.play().catch(() => undefined);
    return () => { el.onerror = null; el.pause(); };
  }, [url, video]);
  const refresh = useLastCallback(async () => {
    const data = await bridgeFetch<{ items: Story[] }>('manage', { body: { op: 'stories', cmd: 'list' } });
    setItems(data.items || []);
  });
  useEffect(() => {
    const update = () => {
      if (!document.hidden) void refresh().catch(() => undefined);
    };
    update();
    const timer = window.setInterval(update, 30000);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);
  const close = useLastCallback(() => {
    if (busy) return;
    setSelected(undefined);
    setDraft(undefined);
    setError('');
    setUrl('');
  });
  const next = useLastCallback((delta = 1) => {
    const other = items[items.findIndex((item) => item.id === selected) + delta];
    if (!other) { close(); return; }
    setError('');
    setUrl('');
    setSelected(other.id);
  });
  useEffect(() => {
    if (!active && !draft) {
      if (selected !== undefined) close();
      return undefined;
    }
    const controller = new AbortController();
    const timeout = window.setTimeout(() => {
      controller.abort();
      setError(lang('GeneralError'));
    }, 90000);
    let objectUrl: string | undefined;
    const load = async () => {
      setLoaded(0);
      let media = draft;
      if (!media && active?.bytes) {
        const total = Number(active.bytes);
        const parts: Blob[] = [];
        for (let offset = 0; offset < total; offset += 524288) {
          const part = await bridgeFetch<Blob>('manage', {
            body: { op: 'stories', cmd: 'part', id: selected, offset }, signal: controller.signal, asMedia: true,
          });
          if (part.size !== Math.min(524288, total - offset)) throw new Error('Incomplete media');
          parts.push(part);
          setLoaded(Math.floor(100 * (offset + part.size) / total));
        }
        media = new Blob(parts, { type: active.mime });
      }
      media ||= await bridgeFetch<Blob>('manage', {
        body: { op: 'stories', cmd: 'media', id: selected }, signal: controller.signal, asMedia: true,
      });
      if (controller.signal.aborted) return;
      objectUrl = URL.createObjectURL(media);
      setUrl(objectUrl);
      if (!draft) setItems((list) => list.map((s) => s.id === selected ? { ...s, seen: 1 } : s));
    };
    void load().catch(() => { if (!controller.signal.aborted) setError(lang('GeneralError')); })
      .finally(() => window.clearTimeout(timeout));
    return () => {
      window.clearTimeout(timeout);
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [selected, draft, open, attempt]);
  useEffect(() => {
    setViewers(undefined);
    setConfirm(false);
  }, [selected, draft]);
  useEffect(() => {
    if (confirm || viewers) player.current?.pause();
  }, [confirm, viewers]);
  useEffect(() => {
    if (!active || !url || video || busy || error || viewers || confirm) return undefined;
    const timer = window.setTimeout(() => next(), 8000);
    return () => window.clearTimeout(timer);
  }, [selected, url, video, busy, error, viewers, confirm]);
  async function submit() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (draft) {
        setProgress(0);
        const step = 768 * 1024;
        const description = caption.current?.value || '';
        let key = '';
        if (!draft.size) throw new Error(lang('GeneralError'));
        for (let offset = 0; offset < draft.size; offset += step) {
          const body = new FormData();
          const chunk = draft.slice(offset, offset + step, draft.type);
          body.append('op', 'stories');
          body.append('cmd', 'post');
          body.append('media', chunk, draft.name);
          body.append('caption', description);
          body.append('offset', String(offset));
          body.append('total', String(draft.size));
          body.append('key', key);
          const result = await bridgeFetch('manage', { body, progress: (pct) => {
            setProgress(Math.min(99, Math.floor((offset * 100 + pct * chunk.size) / draft.size)));
          } });
          key = result.key || '';
          if (!key && !result.id) throw new Error(lang('GeneralError'));
        }
      } else if (own && active) {
        await bridgeFetch('manage', { body: { op: 'stories', cmd: 'delete', id: active.id } });
      }
      setDraft(undefined);
      setSelected(undefined);
      setUrl('');
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : lang('Retry'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="lc-stories">
      <input hidden id="lc-story-file" type="file" ref={input} accept="image/jpeg,image/png,image/webp,video/mp4,video/webm"
        onChange={() => {
          const file = input.current?.files?.[0];
          if (!file) return;
          input.current!.value = '';
          setUrl('');
          setSelected(undefined);
          setError(file.size > 12 * 1024 * 1024 ? tr('Maximum size is 12 MB', 'حداکثر حجم ۱۲ مگابایت است', 'Maksimum 12 MB', 'ان چوخ ۱۲ مگابایت') : '');
          setDraft(file);
        }}
      />
      <button onClick={() => input.current?.click()}><b>+</b>{lang('StoryNewTitle')}</button>
      {items.map((story) => (
        <button key={story.id} className={Number(story.seen) ? 'seen' : ''}
          onClick={() => { setSelected(story.id); setError(''); }}
        >
          <b>{story.full_name.slice(0, 1)}</b>
          <span dir="auto">{story.full_name}</span>
        </button>
      ))}
      <Modal isOpen={open} onClose={close} hasCloseButton title={draft ? lang('StoryNewTitle') : active?.full_name}
        className="lc-story-modal"
      >
        <div className="lc-story-frame">
          {!url && !error && <div className="lc-loader"><b />{loaded > 0 ? loaded + '%' : ''}</div>}
          {error && !draft && <button className="lc-retry" onClick={() => { setError(''); setUrl(''); retry(attempt + 1); }}>{lang('Retry')}</button>}
          {active && !video && url && <i key={active.id} />}
          {url && (video ? (
            <video ref={player} key={url} autoPlay muted playsInline controls onEnded={() => { if (!draft) next(); }} />
          ) : <img src={url} alt="" />)}
          {!draft && !error && items.length > 1 && (
            <>
              <button aria-label="Previous story" onClick={() => next(-1)}>‹</button>
              <button aria-label="Next story" onClick={() => next()}>›</button>
            </>
          )}
        </div>
        {draft ? (
          <>
            <input disabled={busy} dir="auto" ref={caption} placeholder={lang('MenuAddCaption')} maxLength={512} />
            <p>{tr('Visible to your contacts for 24 hours', 'تا ۲۴ ساعت برای مخاطبان شما قابل مشاهده است', 'Kontaktlarınız üçün 24 saat görünür', '۲۴ ساعت مخاطبلرینیزه گؤرونور')}</p>
          </>
        ) : <p dir="auto">{active?.caption}</p>}
        {busy && draft && <div className="lc-meter"><div style={'width:' + progress + '%'} /></div>}
        {error && <p role="alert">{error}</p>}
        {draft && (
          <button className="lc-story-action" disabled={busy || Boolean(error && player.current?.error) || draft.size > 12582912 || !url}
            onClick={() => void submit()}>
            {busy ? progress + '%' : <><i className="icon icon-send" /> {lang('StoryPost')}</>}
          </button>
        )}
        {own && active && <div className="lc-story-tools">
          <button onClick={async () => {
            try {
              const data = await bridgeFetch('manage', { body: { op: 'stories', cmd: 'viewers', id: active.id } });
              setViewers(data.items);
            } catch { setError(lang('GeneralError')); }
          }}><i className="icon icon-eye" /> {lang('Views', { count: Number(active.views) }, { pluralValue: Number(active.views) })}</button>
          <button aria-label={lang('DeleteStoryTitle')} onClick={() => setConfirm(true)}><i className="icon icon-delete" /></button>
        </div>}
      </Modal>
      <Modal isOpen={confirm} onClose={() => setConfirm(false)} title={lang('DeleteStoryTitle')} hasCloseButton>
        <div className="lc-story-dialog">
          <p>{tr('Delete this story for everyone?', 'استوری برای همه حذف شود؟', 'Hekayə silinsin?', 'هکایه سیلینسین؟')}</p>
          <button onClick={() => setConfirm(false)}>{lang('Cancel')}</button>
          <button className="lc-danger" onClick={() => { setConfirm(false); void submit(); }}>{lang('Delete')}</button>
        </div>
      </Modal>
      <Modal isOpen={Boolean(viewers)} onClose={() => setViewers(undefined)} hasCloseButton
        title={lang('Views', { count: viewers?.length || 0 }, { pluralValue: viewers?.length || 0 })}>
        <div className="lc-viewers">
          {viewers?.length ? viewers.map((v) => <div key={v.user_id}><b>{v.full_name.slice(0, 1)}</b><span dir="auto">{v.full_name}</span></div>)
            : tr('No views yet', 'هنوز کسی ندیده', 'Hələ baxış yoxdur', 'هنوز باخان یوخدور')}
        </div>
      </Modal>
    </div>
  );
}
