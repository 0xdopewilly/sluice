import { useRef, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { tick } from './sound';

/* The dial of a safe. After the Kites clip "Rotary knob slider with rolling digits" by @nitishkmrk: a ring of thin
   ticks, a pointer that rides on it, and the value in the middle. Ours is metal, and the ring remembers what the vault
   said: lime got through, struck out was too big. */
const SWEEP = 270, FROM = -135;
export function SafeDial({ at, top, low, high, text, unit, label, onTurn, disabled }: {
  at: number; top: number; /** The biggest one that got through and the smallest one that did not. */ low: number; high: number;
  text: string; unit: string; label: string; onTurn: (n: number) => void; disabled?: boolean;
}) {
  const disc = useRef<HTMLDivElement>(null), hand = useRef<{ was: number; n: number } | null>(null);
  const set = (n: number) => { const to = Math.min(top, Math.max(1, Math.round(n))); if (to !== at) { tick(); navigator.vibrate?.(4); onTurn(to); } };
  const angle = (e: PointerEvent) => { const r = disc.current!.getBoundingClientRect(); return Math.atan2(e.clientY - r.top - r.height / 2, e.clientX - r.left - r.width / 2) * 180 / Math.PI; };
  // It turns by as much as the hand turns, so grabbing it never makes it jump.
  const down = (e: PointerEvent) => { if (disabled) return; hand.current = { was: angle(e), n: at }; e.currentTarget.setPointerCapture(e.pointerId); };
  const move = (e: PointerEvent) => { const h = hand.current; if (!h) return; const a = angle(e); let d = a - h.was; if (d > 180) d -= 360; if (d < -180) d += 360; h.was = a; h.n = Math.min(top, Math.max(1, h.n + d / SWEEP * top)); set(h.n); };
  const up = () => { hand.current = null; };
  const keys = (e: KeyboardEvent) => { const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 10, PageDown: -10 }[e.key]; if (by) { e.preventDefault(); set(at + by); } };
  const turn = FROM + SWEEP * at / top;
  return (
    <div className={`sd ${disabled ? 'is-off' : ''}`}>
      <svg viewBox="-200 -200 400 400" aria-hidden="true">
        {Array.from({ length: top }, (_, i) => { const n = i + 1, big = n % 10 === 0; return <line key={n} className={n <= low ? 'is-in' : n >= high ? 'is-out' : ''} y1={n === at ? -194 : big ? -188 : -182} y2={-166} transform={`rotate(${FROM + SWEEP * n / top})`} />; })}
      </svg>
      <div ref={disc} className="sd-disc" role="slider" tabIndex={disabled ? -1 : 0} aria-label={label} aria-valuemin={1} aria-valuemax={top} aria-valuenow={at} aria-valuetext={`${text} ${unit}`} aria-disabled={disabled}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={keys}>
        <i className="sd-rim" style={{ '--a': `${turn}deg` } as CSSProperties} />
        <span><b>{text}</b><small>{unit}</small></span>
      </div>
      <div className="sd-step"><button type="button" onClick={() => set(at - 1)} disabled={disabled} aria-label="One step smaller">−</button><button type="button" onClick={() => set(at + 1)} disabled={disabled} aria-label="One step bigger">+</button></div>
    </div>
  );
}
