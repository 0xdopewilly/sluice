import { useEffect, useRef } from 'react';
import './LensList.css';

/* A column of links with one glass lens between them. At rest it is a flat plate
   on the page you are on. On the way to another link it swells into a clear lens
   that enlarges the words it passes, then settles flat again.
   After the Kites clip "Docs sidebar with a liquid glass lens" by @edo_lunardi. */
export type LensLink = { label: string; href: string; out?: boolean; current?: boolean; onClick?: () => void };

const Arrow = () => <svg className="lens-out" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 9l6-6M4.200 3H9v4.800" /></svg>;
const Words = ({ l }: { l: LensLink }) => <>{l.label}{l.out && <Arrow />}</>;

export function LensList({ title, links }: { title: string; links: LensLink[] }) {
  const box = useRef<HTMLDivElement>(null), lens = useRef<HTMLSpanElement>(null), copy = useRef<HTMLSpanElement>(null);
  const home = links.findIndex((l) => l.current);

  useEffect(() => {
    const el = box.current!, glass = lens.current!, inner = copy.current!;
    const rows = [...el.querySelectorAll<HTMLElement>('a')], calm = matchMedia('(prefers-reduced-motion: reduce)');
    // value, speed, target, stiffness, damping
    const y = [0, 0, 0, 420, 34], w = [0, 0, 0, 300, 30], g = [0, 0, 0, 500, 32], o = [0, 0, 0, 260, 34], all = [y, w, g, o];
    let raf = 0, last = 0, calmDown = 0, at = -1;

    const paint = () => {
      const px = parseFloat(getComputedStyle(document.documentElement).fontSize), k = Math.max(0, Math.min(1, g[0]));
      const row = rows[0].offsetHeight, h = row * (0.86 + 0.3 * k), wide = w[0] + (1.5 + 1.1 * k) * px, top = y[0] + (row - h) / 2, left = -((0.75 + 0.55 * k) * px);
      glass.style.cssText = `opacity:${Math.max(0, Math.min(1, o[0]))};width:${wide}px;height:${h}px;border-radius:${(0.5 + (h / px / 2 - 0.5) * k) * px}px;transform:translate(${left}px,${top}px);--k:${k}`;
      inner.style.transformOrigin = `${wide / 2}px ${row / 2 + y[0]}px`;
      inner.style.transform = `translate(${-left}px,${-top}px) scale(${1 + 0.06 * k})`;
    };
    const tick = (now: number) => {
      const dt = Math.min(0.032, last ? (now - last) / 1000 : 1 / 60); last = now;
      let busy = false;
      for (const s of all) {
        for (let i = 0; i < 4; i++) { s[1] += ((s[2] - s[0]) * s[3] - s[1] * s[4]) * (dt / 4); s[0] += s[1] * (dt / 4); }
        if (Math.abs(s[2] - s[0]) < 0.002 && Math.abs(s[1]) < 0.02) { s[0] = s[2]; s[1] = 0; } else busy = true;
      }
      paint();
      if (busy) raf = requestAnimationFrame(tick); else { raf = 0; last = 0; }
    };
    const run = () => { raf ||= requestAnimationFrame(tick); };
    const jump = () => { for (const s of all) { s[0] = s[2]; s[1] = 0; } paint(); };
    const go = (i: number) => {
      if (i === at) return;
      const was = at; at = i;
      rows.forEach((r, n) => r.classList.toggle('is-lit', n === i));
      clearTimeout(calmDown);
      if (i < 0) { o[2] = 0; g[2] = 0; } else {
        y[2] = rows[i].offsetTop; w[2] = rows[i].offsetWidth; o[2] = 1;
        if (was < 0 && o[0] < 0.05) { y[0] = y[2]; w[0] = w[2]; }   // nothing to travel from: appear in place
        else { g[2] = 1; g[3] = 500; calmDown = window.setTimeout(() => { g[2] = 0; g[3] = 220; run(); }, 150); }
      }
      if (calm.matches) { g[2] = 0; clearTimeout(calmDown); jump(); } else run();
    };
    const over = (e: Event) => { if ((e as PointerEvent).pointerType !== 'touch') { const i = rows.indexOf((e.target as Element).closest('a') as HTMLElement); if (i >= 0) go(i); } };
    const away = () => go(home);
    const fit = () => { if (at >= 0) { y[2] = rows[at].offsetTop; w[2] = rows[at].offsetWidth; } jump(); };

    at = -2; go(home); jump();
    el.addEventListener('pointerover', over); el.addEventListener('pointerleave', away);
    el.addEventListener('focusin', over); el.addEventListener('focusout', away);
    const ro = new ResizeObserver(fit); ro.observe(el);
    return () => {
      cancelAnimationFrame(raf); clearTimeout(calmDown); ro.disconnect();
      el.removeEventListener('pointerover', over); el.removeEventListener('pointerleave', away);
      el.removeEventListener('focusin', over); el.removeEventListener('focusout', away);
    };
  }, [home]);

  return (
    <nav className="lens-list" aria-label={title}>
      <p className="lens-title">{title}</p>
      <div className="lens-rows" ref={box}>
        {links.map((l) => (
          <a key={l.label} href={l.href} aria-current={l.current ? 'page' : undefined}
             {...(l.out ? { target: '_blank', rel: 'noreferrer' } : {})}
             onClick={l.onClick && ((e) => { e.preventDefault(); l.onClick!(); })}><Words l={l} /></a>
        ))}
        <span className="lens" ref={lens} aria-hidden="true"><span className="lens-copy" ref={copy}>{links.map((l) => <span key={l.label}><Words l={l} /></span>)}</span></span>
      </div>
    </nav>
  );
}
