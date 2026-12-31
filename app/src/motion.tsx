import { createElement, useEffect, useRef, useState, type ReactNode, type MouseEvent as RMouseEvent } from 'react';

/* Scroll reveals and the shared button. Reveals follow the Kites clip "Text
   reveal on scroll presets": word by word, 40ms apart, a short rise out of a
   soft blur. CSS does the motion, so only transform, opacity and filter move.
   Under reduced motion nothing is ever held back. */

export function useInView<T extends HTMLElement>(opts?: IntersectionObserverInit) {
  const ref = useRef<T>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const o = new IntersectionObserver(
      ([e]) => { if (e.isIntersecting) { setInView(true); o.disconnect(); } },
      opts ?? { threshold: 0.15, rootMargin: '0px 0px -8% 0px' },
    );
    o.observe(el);
    return () => o.disconnect();
  }, []);
  return { ref, inView };
}

/* Reveals are static first. Everything is visible at rest, so a page that is
   never scrolled (a screenshot, a print, a crawler) shows all of its content.
   The first real scroll arms the reveals: only things still below the fold at
   that moment are held back, and each one plays once as it comes into view. */
const calm = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
let armed = false;
const waiting = new Set<() => void>();
function arm() {
  if (armed) return;
  armed = true;
  waiting.forEach((f) => f());
  waiting.clear();
}
if (typeof window !== 'undefined') {
  const once = { once: true, passive: true } as const;
  window.addEventListener('scroll', arm, once);
  window.addEventListener('wheel', arm, once);
  window.addEventListener('touchmove', arm, once);
}

type RevealState = 'still' | 'wait' | 'in';
export function useReveal<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [state, setState] = useState<RevealState>('still');
  useEffect(() => {
    const el = ref.current;
    if (!el || calm()) return;
    let io: IntersectionObserver | undefined;
    const begin = () => {
      if (el.getBoundingClientRect().top < window.innerHeight) return;   // already seen: leave it alone
      setState('wait');
      io = new IntersectionObserver(
        ([e]) => { if (e.isIntersecting) { setState('in'); io?.disconnect(); } },
        { rootMargin: '0px 0px -10% 0px' },
      );
      io.observe(el);
    };
    if (armed) begin(); else waiting.add(begin);
    return () => { waiting.delete(begin); io?.disconnect(); };
  }, []);
  return { ref, state };
}
const revealClass = (state: RevealState) => (state === 'still' ? '' : state);

type Tag = 'h1' | 'h2' | 'h3' | 'p' | 'span';
type Preset = 'rise' | 'blur' | 'color';

/* Split a line into words and reveal them one by one as it scrolls in. */
export function SplitWords(
  { text, as = 'h2', preset = 'rise', className = '' }:
  { text: string; as?: Tag; preset?: Preset; className?: string },
) {
  const { ref, state } = useReveal<HTMLElement>();
  const words = text.split(' ');
  return createElement(
    as,
    { ref, className: `split split-${preset} ${revealClass(state)} ${className}`.trim() },
    words.map((w, i) =>
      createElement('span', { className: 'word', key: i, style: { ['--i' as string]: i } }, `${w}\u00A0`),
    ),
  );
}

/* A simple reveal wrapper (block fades + rises in). */
export function Rise({ children, className = '', delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  const { ref, state } = useReveal<HTMLDivElement>();
  return (
    <div ref={ref} className={`rise ${revealClass(state)} ${className}`.trim()} style={{ ['--d' as string]: `${delay}ms` }}>
      {children}
    </div>
  );
}

/* Badass CTA button, per the Kites micro-interactions skill:
   - magnetic pull toward the cursor (outer wrapper, so it never fights the press scale)
   - label vertical roll on hover (two stacked copies)
   - diagonal shine sweep
   - press scale 0.97, hover lift, focus ring (all in CSS) */
export function RollBtn(
  { children, onClick, variant = 'primary', className = '', href, target, rel }:
  {
    children: ReactNode; onClick?: () => void; variant?: 'primary' | 'ghost';
    className?: string; href?: string; target?: string; rel?: string;
  },
) {
  const wrap = useRef<HTMLSpanElement>(null);
  const reduce = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const onMove = (e: RMouseEvent) => {
    if (reduce) return;
    const el = wrap.current; if (!el) return;
    const r = el.getBoundingClientRect();
    const mx = e.clientX - (r.left + r.width / 2);
    const my = e.clientY - (r.top + r.height / 2);
    el.style.transform = `translate(${mx * 0.22}px, ${my * 0.34}px)`;
  };
  const reset = () => { if (wrap.current) wrap.current.style.transform = ''; };
  const inner = (
    <>
      <span className="roll-stack">
        <span>{children}</span>
        <span aria-hidden="true">{children}</span>
      </span>
      <span className="btn-shine" aria-hidden="true" />
    </>
  );
  const cls = `btn-k ${variant} ${className}`.trim();
  return (
    <span className="magnet" ref={wrap} onMouseMove={onMove} onMouseLeave={reset}>
      {href
        ? <a className={cls} href={href} target={target} rel={rel} onClick={onClick}>{inner}</a>
        : <button className={cls} onClick={onClick}>{inner}</button>}
    </span>
  );
}

