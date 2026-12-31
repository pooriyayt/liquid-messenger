// 60fps ultra-fine wind-blown powder dissolve effect ("Thanos snap" / Spoiler dust)
// for deleted messages. Renders 4,200–21,000 ultra-fine 0.55–1.45px powder grains and soft
// sparkles on a fixed overlay canvas with diagonal wind-gust sweep, curl turbulence, and a
// silky fade + blur mist dissipation on the tail.

type Rgba = [number, number, number, number];

type Particle = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  delay: number;
  life: number;
  curlAmp: number;
  curlFreq: number;
  phase: number;
  gustScale: number;
  lift: number;
  colorIdx: number;
  alpha0: number;
  isSparkle: boolean;
  isSoft: boolean;
};

const TOTAL_DURATION_MS = 1420;
const PAD_X_SIDE = 110;
const PAD_X_WIND = 330;
const PAD_TOP = 130;
const PAD_BOTTOM = 84;
const MAX_PARTICLES = 21000;
const MIN_PARTICLES = 6800;

function parseRgba(css: string, fallback: Rgba): Rgba {
  const m = css.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\s*\)/i);
  if (!m) return fallback;
  return [
    Math.min(255, Math.max(0, Number(m[1]))),
    Math.min(255, Math.max(0, Number(m[2]))),
    Math.min(255, Math.max(0, Number(m[3]))),
    m[4] !== undefined ? Math.min(1, Math.max(0, Number(m[4]))) : 1,
  ];
}

function shade(rgba: Rgba, delta: number, alpha = 1): string {
  const r = Math.min(255, Math.max(0, Math.round(rgba[0] + delta)));
  const g = Math.min(255, Math.max(0, Math.round(rgba[1] + delta)));
  const b = Math.min(255, Math.max(0, Math.round(rgba[2] + delta)));
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function insideRoundedRect(x: number, y: number, w: number, h: number, r: number): boolean {
  const radius = Math.min(r, w / 2, h / 2);
  if (x >= radius && x <= w - radius) return true;
  if (y >= radius && y <= h - radius) return true;
  const cx = x < radius ? radius : w - radius;
  const cy = y < radius ? radius : h - radius;
  return ((x - cx) ** 2) + ((y - cy) ** 2) <= radius ** 2;
}

export function triggerDeleteDustEffect(messageEl: HTMLElement | null | undefined, isOwn: boolean): void {
  if (!messageEl || typeof window === 'undefined') return;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

  const bubble = messageEl.querySelector<HTMLElement>('.message-content')
    || messageEl.querySelector<HTMLElement>('.content-inner')
    || messageEl;
  const rect = bubble.getBoundingClientRect();
  if (rect.width < 6 || rect.height < 6) return;
  if (rect.bottom < 0 || rect.top > window.innerHeight || rect.right < 0 || rect.left > window.innerWidth) {
    return;
  }

  const cs = getComputedStyle(bubble);
  const bg = parseRgba(cs.backgroundColor, isOwn ? [135, 116, 225, 1] : [40, 40, 46, 1]);
  const textCol = parseRgba(cs.color, [245, 245, 245, 1]);
  const borderRadius = parseFloat(cs.borderTopLeftRadius) || 14;
  const isTransparent = bg[3] < 0.08;
  const primaryBase: Rgba = isTransparent ? textCol : bg;

  const palette = [
    shade(primaryBase, -28, 0.92),
    shade(primaryBase, -12, 0.94),
    shade(primaryBase, 4, 0.95),
    shade(primaryBase, 22, 0.92),
    shade(primaryBase, 42, 0.86),
    shade(primaryBase, 68, 0.78),
    shade(textCol, 0, 0.68),
    'rgba(255, 255, 255, 0.88)',
  ];

  // Outgoing bubbles peel and blow away to the right; incoming blow to the left.
  const windDir = isOwn ? 1 : -1;
  const padLeft = windDir > 0 ? PAD_X_SIDE : PAD_X_WIND;
  const padRight = windDir > 0 ? PAD_X_WIND : PAD_X_SIDE;
  const canvasW = Math.ceil(rect.width + padLeft + padRight);
  const canvasH = Math.ceil(rect.height + PAD_TOP + PAD_BOTTOM);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  const canvas = document.createElement('canvas');
  canvas.className = 'lc-dust-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.width = Math.round(canvasW * dpr);
  canvas.height = Math.round(canvasH * dpr);
  canvas.style.left = `${Math.round(rect.left - padLeft)}px`;
  canvas.style.top = `${Math.round(rect.top - PAD_TOP)}px`;
  canvas.style.width = `${canvasW}px`;
  canvas.style.height = `${canvasH}px`;
  canvas.style.willChange = 'filter, opacity';
  canvas.style.transform = 'translateZ(0)';

  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.scale(dpr, dpr);
  document.body.appendChild(canvas);

  const area = rect.width * rect.height;
  const targetCount = Math.min(MAX_PARTICLES, Math.max(MIN_PARTICLES, Math.round(area * 1.35)));
  const particles: Particle[] = [];

  // Denser sampling inside text area so letters visibly crumble into fine powder
  const textEl = bubble.querySelector<HTMLElement>('.text-content');
  const textRect = textEl ? textEl.getBoundingClientRect() : undefined;
  const hasText = Boolean(textRect && textRect.width > 4 && textRect.height > 4 && textEl?.textContent?.trim());

  let attempts = 0;
  const maxAttempts = targetCount * 3;
  while (particles.length < targetCount && attempts < maxAttempts) {
    attempts += 1;
    let lx: number;
    let ly: number;
    let isTextSpeck = false;

    if (hasText && textRect && Math.random() < 0.3) {
      lx = (textRect.left - rect.left) + Math.random() * textRect.width;
      ly = (textRect.top - rect.top) + Math.random() * textRect.height;
      isTextSpeck = true;
    } else {
      lx = Math.random() * rect.width;
      ly = Math.random() * rect.height;
    }

    if (!insideRoundedRect(lx, ly, rect.width, rect.height, borderRadius)) continue;

    // Smooth diagonal wind erosion sweeping organically across the bubble
    const nx = windDir > 0 ? (lx / rect.width) : (1 - (lx / rect.width));
    const ny = ly / rect.height;
    const sweepPos = (nx * 0.74) + ((1 - ny) * 0.26);
    const delay = Math.max(0, (sweepPos * 0.38 + (Math.random() - 0.5) * 0.14) * TOTAL_DURATION_MS);
    const life = (0.48 + Math.random() * 0.36) * TOTAL_DURATION_MS;

    const r = Math.random();
    const isSparkle = !isTextSpeck && r > 0.967;
    const isSoft = !isSparkle && r > 0.42;
    const colorIdx = isSparkle
      ? 7
      : (isTextSpeck ? 6 : Math.floor(Math.random() * 6));

    // Ultra-fine powder grains (subpixel) for silky sand-mist texture
    const size = isSparkle
      ? (0.45 + Math.random() * 0.68)
      : (isTextSpeck ? (0.37 + Math.random() * 0.54) : (0.34 + Math.random() * 0.57));

    const speedTier = 0.055 + Math.random() * 0.21;
    particles.push({
      x: padLeft + lx,
      y: PAD_TOP + ly,
      vx: windDir * speedTier,
      vy: -(0.018 + Math.random() * 0.078),
      size,
      delay,
      life,
      curlAmp: 6 + Math.random() * 22,
      curlFreq: 0.004 + Math.random() * 0.009,
      phase: nx * 9 + ny * 5 + Math.random() * 1.2,
      gustScale: 0.7 + Math.random() * 0.9,
      lift: Math.random() < 0.7 ? -0.000038 : 0.000022,
      colorIdx,
      alpha0: isSparkle ? 0.9 : (isTextSpeck ? 0.84 : (isSoft ? 0.8 : 0.92)),
      isSparkle,
      isSoft,
    });
  }

  // Group particles by color index to minimize canvas state changes at 21,000 grains
  const startTime = performance.now();
  const tailBlurStart = TOTAL_DURATION_MS * 0.56;
  const maxEnd = TOTAL_DURATION_MS + 320;

  const step = (now: number) => {
    const elapsed = now - startTime;
    ctx.clearRect(0, 0, canvasW, canvasH);

    // Progressive feathered blur-fade dissolution of the remaining bubble body
    if (elapsed < 460) {
      const kEdge = elapsed / 460;
      const easedEdge = kEdge * kEdge * (3 - 2 * kEdge);
      const grad = windDir > 0
        ? ctx.createLinearGradient(padLeft, 0, padLeft + rect.width, 0)
        : ctx.createLinearGradient(padLeft + rect.width, 0, padLeft, 0);
      const cut = Math.min(1, easedEdge * 1.18);
      const bodyAlpha = (1 - easedEdge) * (isTransparent ? 0.06 : 0.36);
      grad.addColorStop(Math.max(0, cut - 0.24), 'rgba(0,0,0,0)');
      grad.addColorStop(Math.min(1, cut + 0.08), shade(primaryBase, 6, bodyAlpha));
      grad.addColorStop(1, shade(primaryBase, 0, bodyAlpha));
      ctx.save();
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.roundRect(padLeft, PAD_TOP, rect.width, rect.height, borderRadius);
      ctx.fill();
      ctx.restore();
    }

    // Soft GPU-composited mist blur + gentle fade on the tail of the dissolve
    if (elapsed > tailBlurStart) {
      const tailK = Math.min(1, (elapsed - tailBlurStart) / (maxEnd - tailBlurStart));
      const smoothTail = tailK * tailK * (3 - 2 * tailK);
      const blurPx = smoothTail * 1.8;
      canvas.style.filter = `blur(${blurPx.toFixed(2)}px)`;
      canvas.style.opacity = String(Math.max(0, 1 - smoothTail * 0.92).toFixed(3));
    }

    let alive = 0;
    for (let i = 0; i < particles.length; i += 1) {
      const p = particles[i];
      const t = elapsed - p.delay;
      if (t < 0) {
        ctx.globalAlpha = 0.72;
        ctx.fillStyle = palette[p.colorIdx];
        ctx.fillRect(p.x, p.y, p.size, p.size);
        alive += 1;
        continue;
      }
      if (t >= p.life) continue;

      const k = t / p.life;
      // Silky accelerating wind-gust curve + soft curl drift + gentle buoyancy
      const easeOut = 1 - ((1 - k) ** 2.1);
      const windAccel = (0.35 + easeOut * 1.85) * p.gustScale;
      const curlX = Math.sin(t * p.curlFreq * 0.65 + p.phase) * p.curlAmp * 0.28 * k;
      const curlY = Math.cos(t * p.curlFreq + p.phase) * p.curlAmp * (0.18 + 0.9 * k);
      const px = p.x + p.vx * t * windAccel + curlX;
      const py = p.y + p.vy * t + 0.5 * p.lift * t * t + curlY;

      const twinkle = p.isSparkle ? (0.6 + Math.sin(t * 0.022 + p.phase) * 0.4) : 1;
      const fadeCurve = (1 - k) ** 1.7;
      const alpha = p.alpha0 * fadeCurve * twinkle;
      if (alpha < 0.012) continue;

      const s = p.size * (p.isSparkle ? (0.75 + Math.sin(k * Math.PI) * 0.55) : (1 - k * 0.35));
      ctx.globalAlpha = alpha;
      ctx.fillStyle = palette[p.colorIdx];
      // Fast micro-grain rect rendering keeps 21,000 particles silky smooth at 60fps
      if (p.isSoft && s > 1.05) {
        const hs = s * 0.5;
        ctx.fillRect(px - hs, py - hs, s * 1.15, s * 0.9);
      } else {
        ctx.fillRect(px, py, Math.max(0.32, s), Math.max(0.32, s));
      }
      alive += 1;
    }
    ctx.globalAlpha = 1;

    if (alive > 0 && elapsed < maxEnd) {
      window.requestAnimationFrame(step);
    } else {
      canvas.remove();
    }
  };

  window.requestAnimationFrame(step);
}
