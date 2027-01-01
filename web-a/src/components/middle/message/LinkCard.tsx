import { useEffect, useRef, useState } from '@teact';
import { getPreview } from '../../../api/liquid/preview';

export default function LinkCard({ url }: { url: string }) {
  const [card, setCard] = useState<{ title?: string; description?: string; image?: string }>();
  const ref = useRef<HTMLDivElement>();
  const host = new URL(url).hostname;
  useEffect(() => {
    let active = true;
    const io = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      io.disconnect();
      void getPreview(url).then((data) => { if (active) setCard(data); });
    }, { rootMargin: '160px' });
    io.observe(ref.current!);
    return () => { active = false; io.disconnect(); };
  }, [url]);
  return <div ref={ref}>
    <a className="lc-link-card" href={url} rel="noopener noreferrer" target="_blank" dir="auto">
      <strong dir="ltr">{host}</strong>
      <b>{card?.title || url}</b>
      {card?.description && <span>{card.description}</span>}
      {card?.image && <img src={card.image} alt="" />}
    </a>
  </div>;
}
