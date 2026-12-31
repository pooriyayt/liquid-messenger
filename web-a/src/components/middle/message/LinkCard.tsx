import { useEffect, useRef, useState } from '@teact';
import { bridgeFetch } from '../../../api/liquid/client';

type Preview = { title: string; description: string; image?: string };
const cache = new Map<string, Promise<Preview | undefined>>();
export default function LinkCard({ url }: { url: string }) {
  const [card, setCard] = useState<Preview>();
  const ref = useRef<HTMLDivElement>();
  let host: string;
  try { host = new URL(url).hostname; } catch { return undefined; }
  useEffect(() => {
    let active = true;
    const io = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      io.disconnect();
      if (!cache.has(url)) {
        if (cache.size >= 48) cache.delete(cache.keys().next().value!);
        cache.set(url, bridgeFetch('manage', { body: { op: 'preview', url } })
          .then((res) => res.preview).catch(() => undefined));
      }
      void cache.get(url)!.then((data) => { if (active) setCard(data); });
    });
    io.observe(ref.current!);
    return () => { active = false; io.disconnect(); };
  }, [url]);
  return <div ref={ref}>{card && (
    <a className="lc-link-card" href={url} rel="noopener noreferrer" target="_blank" dir="auto">
      <strong>{host}</strong><b>{card.title}</b>{card.description}
      {card.image && <img src={card.image} alt="" />}
    </a>
  )}</div>;
}
