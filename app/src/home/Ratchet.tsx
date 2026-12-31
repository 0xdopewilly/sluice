import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { SplitWords } from '../motion';
import { NumberFlow } from '../ui';
import type { Place, TrackState } from '../three/track';
import '../styles/home-ratchet.css';

/* A ratchet you can turn. Pull the chip right and it clicks tooth by tooth;
   pull it left and it holds. At the end it is sealed: green turns to metal.
   After the Kites clips "Drag the last 3% onto your boarding pass" and "Zip,
   coin and eraser swipe buttons" by @RaotoleAditya. It sends nothing. */
const TEETH = 24;
const STEP = 0.02;

export function Ratchet() {
  const track = useRef<HTMLDivElement>(null);
  const chip = useRef<HTMLDivElement>(null);
  const grab = useRef<{ px: number; from: number } | null>(null);
  const [at, setAt] = useState(0);          // last tooth passed, it never goes down
  const [sealed, setSealed] = useState(0);  // chips in the chamber
  const [docking, setDocking] = useState(false);
  const [no, setNo] = useState(0);
  const [held, setHeld] = useState(false);  // the last pull was the wrong way
  const timer = useRef(0);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [deep, setDeep] = useState<'wait' | 'on' | 'off'>('wait');   // is the 3D track drawing?
  const spot = useRef<Place | null>(null);
  const shared = useRef<TrackState>({ at: 0, give: 0, docking: false, no: 0, label: `${STEP} OKB` });
  const redraw = useRef(() => {});
  shared.current.at = at / TEETH; shared.current.docking = docking; shared.current.no = no;
  useEffect(() => { redraw.current(); }, [at, docking, no]);

  // the 3D library arrives when the toy is near the screen; without it the flat one stands in
  useEffect(() => {
    const c = canvas.current; if (!c) return;
    let gone = false, stop = () => {};
    const near = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      near.disconnect();
      Promise.all([import('../three/stage'), import('../three/track')]).then(([{ getStage }, m]) => {
        if (gone) return;
        const h = getStage().mount(c, m.track(shared, (p) => {
          spot.current = p;
          const el = chip.current; if (!el) return;
          el.style.left = `${p.left}px`; el.style.top = `${p.top}px`; el.style.width = `${p.width}px`; el.style.height = `${p.height}px`;
        }), () => setDeep('on'));
        redraw.current = h.redraw; stop = h.destroy;
      }).catch(() => { if (!gone) setDeep('off'); });
    }, { rootMargin: '700px' });
    near.observe(c);
    return () => { gone = true; near.disconnect(); stop(); };
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);

  const room = () => spot.current?.room ?? (track.current?.clientWidth ?? 0) - (chip.current?.offsetWidth ?? 0);
  const place = (extra: number) => { shared.current.give = extra; chip.current?.style.setProperty('--give', `${extra}px`); };

  const advance = (to: number) => {
    if (docking) return;
    const t = Math.min(TEETH, to);
    if (t <= at) return;
    setAt(t); setHeld(false);
    if (t < TEETH) return;
    grab.current = null; place(0);
    setDocking(true); setSealed((n) => n + 1);
    timer.current = window.setTimeout(() => { setAt(0); setDocking(false); }, 900);
  };
  const refuse = () => { setNo((n) => n + 1); setHeld(true); };

  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (docking) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    grab.current = { px: e.clientX, from: (at / TEETH) * room() };
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const g = grab.current; if (!g) return;
    const x = g.from + e.clientX - g.px, pitch = room() / TEETH;
    const tooth = Math.floor(x / pitch + 0.15);
    if (tooth > at) { advance(tooth); return; }
    const back = x - at * pitch;
    place(back < 0 ? Math.max(-10, back * 0.12) : Math.min(pitch, back));   // it gives a little, then holds
    if (back < -40) { refuse(); g.px = e.clientX; g.from = at * pitch; }
  };
  const up = () => { grab.current = null; place(0); };
  const key = (e: KeyboardEvent) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { e.preventDefault(); advance(at + 2); }
    else if (e.key === 'End') { e.preventDefault(); advance(TEETH); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown' || e.key === 'Home') { e.preventDefault(); refuse(); }
  };

  const teeth = <path d={`M0 20${Array.from({ length: TEETH }, (_, i) => `L${i * 20 + 18} 3V20`).join('')}Z`} />;
  return (
    <section className="rt">
      <div className="sec-head">
        <SplitWords as="h2" preset="rise" text="Pull the profit in. Then try to pull it back." className="sec-title" />
      </div>
      <div className={`rt-track is-${deep} ${docking ? 'is-docked' : ''}`} ref={track} style={{ '--at': at / TEETH } as React.CSSProperties}>
        <canvas ref={canvas} aria-hidden="true" />
        {deep === 'off' && <>
          <svg className="rt-teeth" viewBox={`0 0 ${TEETH * 20} 20`} preserveAspectRatio="none" aria-hidden="true">{teeth}</svg>
          <svg className="rt-teeth rt-lit" viewBox={`0 0 ${TEETH * 20} 20`} preserveAspectRatio="none" aria-hidden="true">{teeth}</svg>
        </>}
        <div ref={chip} className="rt-chip" role="slider" tabIndex={0} aria-label="Pull profit into the cold chamber" aria-valuemin={0} aria-valuemax={TEETH} aria-valuenow={at}
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={key}>
          {deep === 'off' && (docking ? 'Sealed' : `${STEP} OKB`)}
        </div>
      </div>
      <div className="rt-foot">
        <p aria-live="polite">{held ? 'It holds. Only your Recovery Card opens the chamber.' : sealed > 0 ? 'Sealed. The bot keeps trading, and that part is safe.' : 'Drag the green block. It is a toy, so nothing is sent.'}</p>
        <strong><NumberFlow value={(sealed * STEP).toFixed(2)} /> <em>OKB sealed</em></strong>
      </div>
    </section>
  );
}
