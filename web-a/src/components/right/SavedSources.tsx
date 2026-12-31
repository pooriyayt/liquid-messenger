import useLang from '../../hooks/useLang';
import { useEffect, useState } from '@teact';
import { bridgeFetch } from '../../api/liquid/client';

import { createSignal } from '../../util/signals';

export const [getSavedSourceCount, setSavedSourceCount] = createSignal(0);

type Item = { id: number; title: string; key: string; count: number };

export default function SavedSources({ chatId, onJump }: { chatId: string; onJump: (id: number) => void }) {
  const lang = useLang();
  const [items, setItems] = useState<Item[]>();
  const [source, setSource] = useState<string>();
  const [before, setBefore] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setFailed(false);
    if (!before) setItems(undefined);
    setHasMore(false);
    bridgeFetch<{ items: Item[] }>('find', { body: { savedSources: true, source, before } })
      .then((data) => { if (!active) return;
        if (!source) setSavedSourceCount(data.items.length);
        setItems((old) => before && old ? [...old, ...data.items] : data.items);
        setHasMore(Boolean(source && data.items.length === 100)); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [chatId, source, retry, before]);

  return (
    <div className="lc-sources">
      {source && <button onClick={() => { setBefore(0); setSource(undefined); }}>‹ {lang('SavedMessages')}</button>}
      {failed ? <button onClick={() => setRetry(retry + 1)}>{lang('Retry')}</button>
        : !items ? '…' : !items.length ? lang.rawCode === 'fa' ? 'پیام ذخیره‌شده‌ای نیست' : lang.rawCode === 'az' ? 'Saxlanmış mesaj yoxdur' : lang.rawCode === 'azb' ? 'ساخلانمیش پیغام یوخدور' : 'No saved messages' : items.map((item) => (
          <button key={item.id} onClick={() => source ? onJump(item.id) : setSource(item.key)}>
            <b>{source ? '↗' : item.key === 'self' ? '★' : item.title.slice(0, 1)}</b>
            <span dir="auto">{item.title}</span>
            {!source && <small>{item.count}</small>}
          </button>
        ))}
      {hasMore && items?.length && <button onClick={() => setBefore(items[items.length - 1].id)}>{lang('ShowMore')}</button>}
    </div>
  );
}
