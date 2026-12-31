import { useEffect, useRef, useState } from 'react';
import type { Bow } from './models';

/* A 3D model on the page. The library is fetched when the first model comes
   near the screen, so it never delays the page. Pictures only: everything a
   model says is also in the words beside it. */
export type ModelKind = 'gate' | 'ratchet' | 'chamber' | 'lattice' | 'vault' | 'logo' | 'coin' | { bow: Bow; can: number[] };

export function Model({ kind, className = '', within }: { kind: ModelKind; className?: string; /** the block whose hover drives the model */ within?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<'wait' | 'on' | 'off'>('wait');
  useEffect(() => {
    const canvas = ref.current; if (!canvas) return;
    let gone = false, stop = () => {};
    const near = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      near.disconnect();
      Promise.all([import('./stage'), import('./models')]).then(([{ getStage }, m]) => {
        if (gone) return;
        const build = typeof kind === 'object' ? m.key(kind.bow, kind.can) : kind === 'vault' ? (k: Parameters<typeof m.chamber>[0]) => m.chamber(k, true) : m[kind];
        const h = getStage().mount(canvas, build, () => setState('on'));
        const zone = (within ? canvas.closest<HTMLElement>(within) : null) ?? canvas;
        const move = (e: PointerEvent) => { if (e.pointerType === 'touch') return; const r = zone.getBoundingClientRect(); h.point(true, ((e.clientX - r.left) / r.width) * 2 - 1, ((e.clientY - r.top) / r.height) * 2 - 1); };
        const leave = () => h.point(false);
        zone.addEventListener('pointermove', move); zone.addEventListener('pointerleave', leave);
        stop = () => { zone.removeEventListener('pointermove', move); zone.removeEventListener('pointerleave', leave); h.destroy(); };
      }).catch(() => { if (!gone) setState('off'); });   // no WebGL here: the words carry it
    }, { rootMargin: '700px' });
    near.observe(canvas);
    return () => { gone = true; near.disconnect(); stop(); };
    // a model never changes kind once it is placed
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <canvas ref={ref} className={`m3 is-${state} ${className}`} aria-hidden="true" />;
}
