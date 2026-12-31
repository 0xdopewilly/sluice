import { useEffect, useRef } from 'react';
import { onThemeChange, token } from '../theme';
import './SealPlate.css';

/* SealPlate. A stamped metal plate of dots that works while the browser is
   working, then settles into a seal.
   After the Kites clip "Dot-matrix app icons that swap logos" by @GabFoulon:
   a mark is drawn by dot size alone, and a new one washes across the plate
   dot by dot. Used for the seconds an SLH-DSA signature takes. */

const N = 21;
/* 1 where the mark is. A lock while working, a check once sealed. */
function lock(x: number, y: number) {
  const body = x >= 5 && x <= 15 && y >= 10 && y <= 16;
  const r = Math.hypot(x - 10, y - 9.5);
  return body && !(x === 10 && y >= 12 && y <= 14) || (y < 10 && r >= 3.4 && r <= 5.2);
}
function check(x: number, y: number) {
  const a = Math.abs((x - 4) - (y - 10)) < 1.6 && x >= 4 && x <= 9;
  const b = Math.abs((x - 9) + (y - 15)) < 1.6 && x >= 8 && x <= 17;
  return a || b;
}

export function SealPlate({ phase, label }: { phase: 'idle' | 'working' | 'sealed'; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const now = useRef(phase);
  now.current = phase;

  useEffect(() => {
    const cv = ref.current, ctx = cv?.getContext('2d');
    if (!cv || !ctx) return;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const dpr = Math.min(devicePixelRatio || 1, 2), size = 168;
    cv.width = cv.height = size * dpr;
    ctx.scale(dpr, dpr);
    const gap = size / N, dots = new Float32Array(N * N).fill(0.9);
    let raf = 0, ink = '', live = '', shown = now.current, turned = -1e9;
    const colours = () => { ink = `rgb(${token('--on-rgb')})`; live = token('--accent-text'); };
    colours();

    const draw = (t: number) => {
      if (now.current !== shown) { shown = now.current; turned = t; }
      ctx.clearRect(0, 0, size, size);
      let still = true;
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const on = shown === 'sealed' ? check(x, y) : lock(x, y);
        let want = on ? 3 : 0.9;
        if (shown === 'working') {
          const swell = Math.sin(Math.hypot(x - 10, y - 10) * 0.75 - t / 190) * 0.5 + 0.5;
          want = on ? 2.1 + swell * 1.2 : 0.7 + swell * 1.1;
        }
        const i = y * N + x;
        if (calm) dots[i] = want;
        else if (t - turned > (x + y) * 14) dots[i] += (want - dots[i]) * 0.2;   // the wave front
        if (Math.abs(want - dots[i]) > 0.03) still = false;
        ctx.globalAlpha = on ? 1 : 0.45;
        ctx.fillStyle = on && shown === 'sealed' ? live : ink;
        ctx.beginPath(); ctx.arc((x + 0.5) * gap, (y + 0.5) * gap, dots[i], 0, 7); ctx.fill();
      }
      raf = calm || (still && shown !== 'working' && t - turned > 900) ? 0 : requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    const off = onThemeChange(() => { colours(); if (!raf) raf = requestAnimationFrame(draw); });
    return () => { cancelAnimationFrame(raf); off(); };
  }, [phase]);

  return (
    <div className={`fx-seal is-${phase}`} role="status">
      <canvas ref={ref} aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}
