import { useEffect, useRef, useState } from '@teact';

import { getPreview } from '../../../api/liquid/preview';

import useLang from '../../../hooks/useLang';

export default function LinkCard({ url }: { url: string }) {
  const lang = useLang();
  const [card, setCard] = useState<{ title?: string; description?: string; image?: string }>();
  const ref = useRef<HTMLDivElement>();
  const host = new URL(url).hostname;
  useEffect(() => {
    let active = true;
    const io = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      io.disconnect();
      void getPreview(url).then((data) => {
        if (active) setCard(data);
      });
    }, { rootMargin: '160px' });
    io.observe(ref.current!);
    return () => {
      active = false;
      io.disconnect();
    };
  }, [url]);
  return (
    <div ref={ref} className="lc-link-card-wrap">
      <a
        className="lc-link-card"
        href={url}
        rel="noopener noreferrer"
        target="_blank"
        dir={lang.isRtl ? 'rtl' : 'ltr'}
      >
        <strong dir="ltr">{host}</strong>
        <b dir="auto">{card?.title || url}</b>
        {card?.description && <span dir="auto">{card.description}</span>}
        {card?.image && <img src={card.image} alt="" />}
      </a>
    </div>
  );
}
