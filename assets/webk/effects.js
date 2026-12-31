/* Telegram Web K / morethanwords/tweb @ 1ae8c3d; GPL-3.0, see COPYING.txt and NOTICE.txt.
   Liquid Chat browser adapter: 2026-12-30. */
(() => {
"use strict";
const fastRaf = fn => requestAnimationFrame(fn);
const sequentialDom = { mutate: fastRaf };
/*
 * Copyright (C) 2019-2021 Artem Kolnogorov and unknown creator of the script taken from http://useless.altervista.org/gradient.html
 */

                                            

const GRADIENT_SIZE = 50;

const GRADIENT_POSITIONS                  = [
  {x: 0.80, y: 0.10},
  {x: 0.60, y: 0.20},
  {x: 0.35, y: 0.25},
  {x: 0.25, y: 0.60},
  {x: 0.20, y: 0.90},
  {x: 0.40, y: 0.80},
  {x: 0.65, y: 0.75},
  {x: 0.75, y: 0.40}
];

const GRADIENT_PHASES = GRADIENT_POSITIONS.length;

/**
 * The freeform gradient of up to four colours at a phase, `progress` of the way to it from the phase after it
 * (1 is the phase itself): RGBA pixels of a picture of `width`×`height`
 */
function getGradientPixels(
  colors                                     ,
  phase        ,
  progress = 1,
  width = GRADIENT_SIZE,
  height = GRADIENT_SIZE,
  pixels = new Uint8ClampedArray(width * height * 4)
) {
  const colorsLength = colors.length;

  const positionsForPhase = (phase        ) => {
    const result                  = [];
    for(let i = 0; i != 4; ++i) {
      result[i] = {...GRADIENT_POSITIONS[(phase + i * 2) % GRADIENT_POSITIONS.length]};
      result[i].y = 1.0 - result[i].y;
    }
    return result;
  };

  const previousPhase = (phase + 1) % GRADIENT_POSITIONS.length;
  const previous = positionsForPhase(previousPhase);
  const current = positionsForPhase(phase);

  let offset = 0;
  for(let y = 0; y < height; ++y) {
    const directPixelY = y / height;
    const centerDistanceY = directPixelY - 0.5;
    const centerDistanceY2 = centerDistanceY * centerDistanceY;
    for(let x = 0; x < width; ++x) {
      const directPixelX = x / width;
      const centerDistanceX = directPixelX - 0.5;
      const centerDistance = Math.sqrt(centerDistanceX * centerDistanceX + centerDistanceY2);

      const swirlFactor = 0.35 * centerDistance;
      const theta = swirlFactor * swirlFactor * 0.8 * 8.0;
      const sinTheta = Math.sin(theta);
      const cosTheta = Math.cos(theta);

      const pixelX = Math.max(0.0, Math.min(1.0, 0.5 + centerDistanceX * cosTheta - centerDistanceY * sinTheta));
      const pixelY = Math.max(0.0, Math.min(1.0, 0.5 + centerDistanceX * sinTheta + centerDistanceY * cosTheta));

      let distanceSum = 0.0;
      let r = 0.0;
      let g = 0.0;
      let b = 0.0;
      for(let i = 0; i < colorsLength; ++i) {
        const colorX = previous[i].x + (current[i].x - previous[i].x) * progress;
        const colorY = previous[i].y + (current[i].y - previous[i].y) * progress;

        const distanceX = pixelX - colorX;
        const distanceY = pixelY - colorY;

        let distance = Math.max(0.0, 0.9 - Math.sqrt(distanceX * distanceX + distanceY * distanceY));
        distance = distance * distance * distance * distance;
        distanceSum += distance;

        r += distance * colors[i].r;
        g += distance * colors[i].g;
        b += distance * colors[i].b;
      }

      pixels[offset++] = r / distanceSum;
      pixels[offset++] = g / distanceSum;
      pixels[offset++] = b / distanceSum;
      pixels[offset++] = 0xFF;
    }
  }

  return pixels;
}

function startRippleWave(
  container             ,
  clientX        ,
  clientY        ,
  {isStale, onEnd}                                                = {}
) {
  const startTime = Date.now();
  const circle = document.createElement('div');
  const duration = +(container.ownerDocument.defaultView || window).getComputedStyle(container).getPropertyValue('--ripple-duration').replace('s', '') * 1000;

  fastRaf(() => {
    if(isStale?.()) {
      return;
    }

    const rect = container.getBoundingClientRect();
    circle.classList.add('c-ripple__circle');

    const clickX = clientX - rect.left;
    const clickY = clientY - rect.top;

    const radius = Math.sqrt((Math.abs(clickY - rect.height / 2) + rect.height / 2) ** 2 + (Math.abs(clickX - rect.width / 2) + rect.width / 2) ** 2);
    const size = radius;

    const x = clickX - size / 2;
    const y = clickY - size / 2;

    circle.style.width = circle.style.height = size + 'px';
    circle.style.left = x + 'px';
    circle.style.top = y + 'px';
    circle.style.opacity = '0';

    container.append(circle);

    void circle.offsetWidth;
    circle.style.opacity = '';
  });

  return () => {
    const elapsedTime = Date.now() - startTime;
    const cb = () => {
      sequentialDom.mutate(() => {
        circle.remove();
      });

      onEnd?.();
    };
    if(elapsedTime < duration) {
      const delay = Math.max(duration - elapsedTime, duration / 2);
      setTimeout(() => circle.classList.add('hiding'), Math.max(delay - duration / 2, 0));

      setTimeout(cb, delay);
    } else {
      circle.classList.add('hiding');
      setTimeout(cb, duration / 2);
    }
  };
}


const curve = [
    0, 0.25, 0.50, 0.75, 1, 1.5, 2, 2.5, 3, 3.5, 4, 5, 6, 7, 8, 9, 10, 11, 12,
    13, 14, 15, 16, 17, 18, 18.3, 18.6, 18.9, 19.2, 19.5, 19.8, 20.1, 20.4, 20.7,
    21.0, 21.3, 21.6, 21.9, 22.2, 22.5, 22.8, 23.1, 23.4, 23.7, 24.0, 24.3, 24.6,
    24.9, 25.2, 25.5, 25.8, 26.1, 26.3, 26.4, 26.5, 26.6, 26.7, 26.8, 26.9, 27
  ];
// Connect K's stateless renderer to Liquid's local chat lifecycle.
const host = document.querySelector(".chat-container");
if (!host) return;
const wallpaper = document.createElement("div");
wallpaper.className = "k-wallpaper";
wallpaper.setAttribute("aria-hidden","true");
const canvas = document.createElement("canvas");
canvas.width = canvas.height = GRADIENT_SIZE;
wallpaper.append(canvas);
host.prepend(wallpaper);
const ctx = canvas.getContext("2d", {alpha:false});
const pixels = ctx.createImageData(GRADIENT_SIZE,GRADIENT_SIZE);
const motion = matchMedia("(prefers-reduced-motion: reduce)");
const root = document.documentElement;
const active = () => root.dataset.theme === "telegram-z";
let colors, phase = 0, frame = 0, lastScheme;
function draw(progress) {
  getGradientPixels(colors,phase,progress,GRADIENT_SIZE,GRADIENT_SIZE,pixels.data);
  ctx.putImageData(pixels,0,0);
}
function paint() {
  const scheme = active() ? root.dataset.telegramScheme || "dark" : "";
  if (lastScheme === scheme) return;
  lastScheme = scheme;
  cancelAnimationFrame(frame);
  frame = 0;
  if (!scheme) return;
  colors = (scheme === "light" ? [0xdbddbb,0x6ba587,0xd5d88d,0x88b884] :
    [0xfec496,0xdd6cb9,0x962fbf,0x4f5bd5]).map(c => ({r:c>>16,g:(c>>8)&255,b:c&255}));
  draw(1);
}
paint();
new MutationObserver(paint).observe(root,{attributes:true,attributeFilter:["data-telegram-scheme","data-theme"]});
canvas.addEventListener("contextrestored",()=>{if(active())draw(1)});
function nextPosition() {
  if (!active() || motion.matches || frame || document.hidden) return;
  phase = (phase+GRADIENT_PHASES-1) % GRADIENT_PHASES;
  const start = performance.now();
  const step = time => {
    const idx = Math.min(curve.length-1,Math.max(0,Math.floor((time-start)*.06)));
    draw(curve[idx]/curve[curve.length-1]);
    frame = idx < curve.length-1 ? requestAnimationFrame(step) : 0;
  };
  frame = requestAnimationFrame(step);
}
const feed = document.querySelector("#message-container");
new MutationObserver(changes=>{
  if (!active()) return;
  for(const c of changes) for(const row of c.addedNodes) {
    if(row.nodeType===1 && row.matches(".message.outgoing:is(.pending,.just-arrived)")) {
      nextPosition();
      return;
    }
  }
}).observe(feed,{childList:true});

const pressed = new Map();
function release(e) {
  pressed.get(e.pointerId)?.();
  pressed.delete(e.pointerId);
}
document.addEventListener("pointerdown",e=>{
  if (!active() || motion.matches || e.button!==0) return;
  const target = e.target.closest(".conversation-item,.tg-drawer-item,.tg-folder-tab,.tg-fab-new-chat,.tg-list-row,.tg-speed-dial-item,.context-menu .menu-item");
  if(!target || target.disabled) return;
  release(e);
  const ripple=document.createElement("span");
  ripple.setAttribute("aria-hidden","true");
  ripple.className="c-ripple";
  target.append(ripple);
  pressed.set(e.pointerId,startRippleWave(ripple,e.clientX,e.clientY,{onEnd:()=>ripple.remove()}));
},{passive:true,capture:true});
for(const name of ["pointerup","pointercancel"]) window.addEventListener(name,release,true);
window.addEventListener("blur",()=>{pressed.forEach(stop=>stop());pressed.clear()});
})();
