import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import './HoldConfirm.css';

/* HoldConfirm. A button for things that cannot be undone.
   After the Kites clip "Hold to sign a document" by @nickpyl: the mark that
   draws itself inside the button while you hold IS the progress. Here the mark
   is the site's own ratchet, so every tooth is one click further, and letting
   go before the last tooth slides it all back.

   Pointer: press and hold. Keyboard: hold Space or Enter.
   A press that is too short to hold (voice control, a switch, a screen reader)
   arms the button instead, and a second press within four seconds confirms. */

const TEETH = 18;
const ARMED_MS = 4000;

export type HoldConfirmProps = {
  children: ReactNode;
  onConfirm: () => void;
  /** Shown while the action runs. */
  busy?: boolean;
  busyLabel?: string;
  disabled?: boolean;
  tone?: 'danger' | 'live';
  /** How long to hold, in ms. */
  hold?: number;
  className?: string;
  /** What the guide calls this button (see console/Coach). */
  guide?: string;
};

export function HoldConfirm({ children, onConfirm, busy = false, busyLabel = 'Working', disabled = false, tone = 'danger', hold = 1300, className = '', guide }: HoldConfirmProps) {
  const ref = useRef<HTMLButtonElement>(null);
  const raf = useRef(0);
  const down = useRef(false);
  const fired = useRef(false);
  const timer = useRef(0);
  const [phase, setPhase] = useState<'idle' | 'holding' | 'armed'>('idle');
  const off = disabled || busy;

  const paint = (p: number) => ref.current?.style.setProperty('--hold', String(Math.floor(p * TEETH) / TEETH));

  const release = useCallback(() => {
    if (!down.current) return;
    down.current = false;
    cancelAnimationFrame(raf.current);
    paint(0);
    setPhase((s) => (s === 'holding' ? 'idle' : s));
  }, []);

  const press = () => {
    if (off || down.current) return;
    down.current = true;
    fired.current = false;
    window.clearTimeout(timer.current);
    setPhase('holding');
    const start = performance.now();
    const step = (now: number) => {
      const p = Math.min(1, (now - start) / hold);
      paint(p);
      if (p < 1) { raf.current = requestAnimationFrame(step); return; }
      fired.current = true;
      release();
      onConfirm();
    };
    raf.current = requestAnimationFrame(step);
  };

  // The browser's own click: ignored after a hold, otherwise it arms, then confirms.
  const click = () => {
    if (off) return;
    if (fired.current) { fired.current = false; return; }
    window.clearTimeout(timer.current);
    if (phase === 'armed') { setPhase('idle'); onConfirm(); return; }
    setPhase('armed');
    timer.current = window.setTimeout(() => setPhase('idle'), ARMED_MS);
  };

  const key = (e: KeyboardEvent) => {
    if (e.key !== ' ' && e.key !== 'Enter') return;
    if (e.key === 'Enter') e.preventDefault();   // Enter clicks on key down: the hold decides instead
    if (!e.repeat) press();
  };
  const keyUp = (e: KeyboardEvent) => {
    if (e.key !== ' ' && e.key !== 'Enter') return;
    const early = down.current;
    release();
    if (e.key === 'Enter' && early) click();
  };

  useEffect(() => () => { cancelAnimationFrame(raf.current); window.clearTimeout(timer.current); }, []);
  useEffect(() => { if (off) release(); }, [off, release]);

  return (
    <button ref={ref} type="button" disabled={off} aria-busy={busy} data-guide={guide}
      className={`fx-hold fx-hold-${tone} is-${busy ? 'busy' : phase} ${className}`.trim()}
      onPointerDown={(e: PointerEvent<HTMLButtonElement>) => { if (e.button === 0) { e.currentTarget.setPointerCapture(e.pointerId); press(); } }}
      onPointerUp={release} onPointerCancel={release} onBlur={release}
      onContextMenu={(e) => { if (down.current) e.preventDefault(); }}
      onKeyDown={key} onKeyUp={keyUp} onClick={click}>
      <span className="fx-hold-label">{busy ? busyLabel : children}</span>
      <span className="fx-hold-hint" aria-live="polite">{phase === 'armed' && !busy ? 'Hold, or press again' : ''}</span>
      <span className="fx-hold-teeth" aria-hidden="true" />
    </button>
  );
}
