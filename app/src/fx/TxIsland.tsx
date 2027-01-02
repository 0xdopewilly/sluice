import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type FocusEvent as RFocusEvent,
  type JSX,
  type KeyboardEvent as RKeyboardEvent,
  type PointerEvent as RPointerEvent,
} from 'react';
import {
  AnimatePresence,
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
  useVelocity,
  type MotionValue,
} from 'motion/react';
import './TxIsland.css';

/* TxIsland. One dark pill under the nav that narrates every on-chain action.

   Rebuilt from three Kites Motion ideas:
   - "Dynamic Island pill that morphs between states" (@xezrunner): the body
     leads every change on a spring, a satellite bubble buds off and merges
     back through a liquid neck, content dissolves through a blur.
   - "Agent status island with pixel icons" (@k_grajeda): a tiny glowing pixel
     icon that re-patterns per kind of work, text that cross-fades in place.
   - "One shape morphing through UI states" (@twoclipping): one shape for the
     whole film, never swapped for another one.

   How it is drawn: the body is six plain shapes (four corner discs, two bars)
   plus the satellite, moved with transforms only, under one SVG goo filter.
   Nothing is ever scaled out of round, so the corners stay true at any size,
   and the filter turns two shapes that touch into one liquid shape. The text
   sits in a second, unfiltered layer and rides the animated left edge. */

import { txIsland, type TxIslandState, type TxPhase } from './txStore';
export { txIsland, type TxIslandState, type TxPhase };

const serverSnapshot = (): TxIslandState | null => null;

/* ------------------------------------------------------------------ constants */

const SEED = 12;        // the dot the pill grows from and shrinks back to
const SAT = 44;         // one line of pill, and the satellite while it is a disc
const GAP = 10;         // air between the pill and its satellite (twice the goo blur, so they never pull at rest)
const R_OPEN = 24;      // corner radius once the pill is taller than one line
const NARROW = '(max-width: 640px)';

type Spring = { type: 'spring'; stiffness: number; damping: number };
const SNAPPY: Spring = { type: 'spring', stiffness: 500, damping: 32 };
const SMOOTH: Spring = { type: 'spring', stiffness: 300, damping: 30 };
/* the same spring, played k times as fast (k under 1 is slow motion) */
const paced = (s: Spring, k: number): Spring => ({ type: 'spring', stiffness: s.stiffness * k * k, damping: s.damping * k });
const EASE_OUT = [0.16, 1, 0.3, 1] as const;
const EASE_IN = [0.7, 0, 0.84, 0] as const;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const isTerminal = (p: TxPhase) => p === 'mined' || p === 'failed' || p === 'blocked';

/* ------------------------------------------------------------------ pixel icon
   A 5 by 5 grid. Every cell has its own brightness and eases toward a target
   that the current phase computes from the time since it began. Cell index is
   row * 5 + col. */

const CELLS = Array.from({ length: 25 }, (_, i) => i);

/* a spiral glyph, walked from the outer rim to the centre */
const SPIRAL = [0, 1, 2, 3, 4, 9, 14, 19, 24, 23, 22, 21, 20, 15, 10, 11, 12];
const SPIRAL_AT = CELLS.map((i) => SPIRAL.indexOf(i));
/* a check, in the order a pen would draw it */
const CHECK = [15, 21, 17, 13, 9];
const CHECK_AT = CELLS.map((i) => CHECK.indexOf(i));
/* a cross, by distance from the middle: 0 centre, 1 inner, 2 corners */
const CROSS_AT = CELLS.map((i) => (i === 12 ? 0 : [6, 8, 16, 18].includes(i) ? 1 : [0, 4, 20, 24].includes(i) ? 2 : -1));
/* a shield: a full top edge, two walls, a point */
const SHIELD_EDGE = new Set([0, 1, 2, 3, 4, 5, 9, 10, 14, 16, 18, 22]);
const SHIELD_FILL = new Set([6, 7, 8, 11, 12, 13, 17]);

const OFF = 0.06;
const noise = (i: number, pass: number) => {
  const x = Math.sin(i * 12.9898 + pass * 78.233) * 43758.5453;
  return x - Math.floor(x);
};

const PATTERN: Record<TxPhase, (i: number, ms: number) => number> = {
  /* a bright row scans down and reads a fresh line of bits on every pass */
  signing(i, ms) {
    const row = Math.floor(i / 5);
    const period = 1000;
    const y = (ms / period) * 5;
    const d = (((y - row) % 5) + 5) % 5;            // rows since the scan line passed this one
    const lit = d < 0.7 ? 1 : Math.exp(-(d - 0.7) * 2.4);   // the line holds on a row, then lets go
    const bit = noise(i, Math.floor((y - row) / 5)) > 0.3 ? 1 : 0.3;
    return 0.06 + 0.94 * lit * bit;
  },
  /* a comet runs the spiral inward, toward the chain, and never leaves it dark */
  pending(i, ms) {
    const k = SPIRAL_AT[i];
    if (k < 0) return 0.03;
    const tail = 8;
    const n = SPIRAL.length;
    const d = ((((ms / 1400) * n - k) % n) + n) % n;   // cells since the head passed this one
    return 0.12 + 0.88 * (d < 1.6 ? 1 : d < tail ? (1 - (d - 1.6) / (tail - 1.6)) ** 1.5 : 0);
  },
  /* one ring of light leaves the centre, then the check is drawn */
  mined(i, ms) {
    const dist = Math.hypot(Math.floor(i / 5) - 2, (i % 5) - 2);
    const ring = ms < 380 ? Math.max(0, 1 - Math.abs(dist - ms / 80)) * 0.45 : 0;
    const k = CHECK_AT[i];
    if (k < 0) return OFF + ring;
    return ms > 90 + k * 60 ? 1 : OFF + ring;
  },
  /* the cross opens from the middle, then blinks once */
  failed(i, ms) {
    const g = CROSS_AT[i];
    if (g < 0 || ms < 50 + g * 70) return OFF;
    return ms > 380 && ms < 470 ? 0.35 : 1;
  },
  /* the hit flashes, then the shield stands */
  blocked(i, ms) {
    const flash = ms < 170 ? 0.5 * (1 - ms / 170) : 0;
    const up = ms > 40 + Math.floor(i / 5) * 55;
    if (SHIELD_EDGE.has(i)) return up ? 1 : OFF + flash;
    if (SHIELD_FILL.has(i)) return up ? 0.32 : OFF + flash;
    return 0.04 + flash;
  },
};

/* the still glyph of each phase: the first paint, and all of reduced motion */
const REST: Record<TxPhase, (i: number) => number> = {
  signing: (i) => 0.06 + 0.94 * [0.02, 0.3, 1, 0, 0][Math.floor(i / 5)] * (noise(i, 2) > 0.3 ? 1 : 0.3),
  pending: (i) => (SPIRAL_AT[i] < 0 ? 0.03 : 0.2 + 0.8 * (SPIRAL_AT[i] / (SPIRAL.length - 1)) ** 1.3),
  mined: (i) => PATTERN.mined(i, 5000),
  failed: (i) => PATTERN.failed(i, 5000),
  blocked: (i) => PATTERN.blocked(i, 5000),
};

const LOOPS: Record<TxPhase, boolean> = { signing: true, pending: true, mined: false, failed: false, blocked: false };

/* where a cell sits on the teal to lime run of the pending spiral */
const CELL_STYLE = CELLS.map((i) => ({ ['--k' as string]: SPIRAL_AT[i] < 0 ? 0.5 : +(SPIRAL_AT[i] / (SPIRAL.length - 1)).toFixed(3) }));

function PixelIcon({ phase, still, speed }: { phase: TxPhase; still: boolean; speed: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const levels = useRef<Float32Array | null>(null);

  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const sharp = root.querySelectorAll<HTMLElement>('.fx-txisland-px > i');
    const glow = root.querySelectorAll<HTMLElement>('.fx-txisland-pxg > i');
    const first = levels.current === null;
    const cur = levels.current ?? (levels.current = new Float32Array(25));
    const paint = () => {
      for (let i = 0; i < 25; i++) {
        sharp[i].style.opacity = cur[i].toFixed(3);
        glow[i].style.opacity = (cur[i] * cur[i]).toFixed(3);   // only lit cells throw light
      }
    };
    if (first || still) {
      for (let i = 0; i < 25; i++) cur[i] = REST[phase](i);
      paint();
    }
    if (still) return;

    const t0 = performance.now();
    let last = t0;
    let raf = 0;
    let visible = true;
    const frame = (now: number) => {
      raf = 0;
      const dt = Math.min(64, now - last) * speed;
      last = now;
      const ms = (now - t0) * speed;
      const ease = 1 - Math.exp(-dt / 48);
      let moving = false;
      for (let i = 0; i < 25; i++) {
        const d = PATTERN[phase](i, ms) - cur[i];
        if (Math.abs(d) > 0.004) moving = true;
        cur[i] += d * ease;
      }
      paint();
      if (LOOPS[phase] || moving || ms < 900) start();
    };
    const start = () => { if (!raf && visible && !document.hidden) raf = requestAnimationFrame(frame); };
    const stop = () => { if (raf) cancelAnimationFrame(raf); raf = 0; };
    const wake = () => { last = performance.now(); start(); };
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      if (visible) wake(); else stop();
    });
    io.observe(root);
    const onVisibility = () => { if (document.hidden) stop(); else wake(); };
    document.addEventListener('visibilitychange', onVisibility);
    start();
    return () => {
      stop();
      io.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [phase, still, speed]);

  return (
    <span ref={ref} className="fx-txisland-icon" data-phase={phase} aria-hidden="true">
      <span className="fx-txisland-pxg">{CELLS.map((i) => <i key={i} style={CELL_STYLE[i]} />)}</span>
      <span className="fx-txisland-px">{CELLS.map((i) => <i key={i} style={CELL_STYLE[i]} />)}</span>
    </span>
  );
}

/* the satellite's arrow, in the same pixel language (5 by 5, points up and out) */
const ARROW = [2, 3, 4, 8, 9, 12, 14, 16, 20];

function PixelArrow() {
  return (
    <svg className="fx-txisland-arrow" viewBox="0 0 5 5" width="15" height="15" aria-hidden="true" focusable="false">
      {ARROW.map((i) => <rect key={i} x={i % 5} y={Math.floor(i / 5)} width="1" height="1" />)}
    </svg>
  );
}

/* ------------------------------------------------------------------ goo filter
   Blur, then cut the alpha back to a hard edge: two shapes that come close
   grow a neck between them. The last steps draw a one pixel rim on the result. */

function GooDefs() {
  return (
    <svg className="fx-txisland-defs" width="0" height="0" aria-hidden="true" focusable="false">
      <defs>
        <filter id="fx-txisland-goo" x="-5%" y="-5%" width="110%" height="110%" colorInterpolationFilters="sRGB">
          <feGaussianBlur in="SourceGraphic" stdDeviation="5" result="soft" />
          <feColorMatrix in="soft" mode="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -10" result="goo" />
          <feMorphology in="goo" operator="erode" radius="1" result="core" />
          <feComposite in="goo" in2="core" operator="out" result="ring" />
          <feFlood className="fx-txisland-rim" result="tint" />
          <feComposite in="tint" in2="ring" operator="in" result="rim" />
          <feMerge>
            <feMergeNode in="goo" />
            <feMergeNode in="rim" />
          </feMerge>
        </filter>
      </defs>
    </svg>
  );
}

/* ------------------------------------------------------------------ the pill */

type Box = { w: number; h: number };

type StageProps = {
  s: TxIslandState;
  leaving: boolean;
  open: boolean;
  reduced: boolean;
  bottom: boolean;
  speed: number;
  onGone: () => void;
  onBox: (b: Box) => void;
  onHover: (on: boolean) => void;
  onFocusIn: (on: boolean) => void;
  onToggle: () => void;
  onEscape: () => void;
};

function Stage({ s, leaving, open, reduced, bottom, speed: k, onGone, onBox, onHover, onFocusIn, onToggle, onEscape }: StageProps) {
  const mainRef = useRef<HTMLDivElement>(null);
  const satRef = useRef<HTMLAnchorElement>(null);
  const detailId = useId();

  /* geometry, all springs */
  const w = useMotionValue(SEED);
  const h = useMotionValue(SEED);
  const r = useMotionValue(SEED / 2);
  const sw = useMotionValue(SAT);      // satellite width
  const swBox = useMotionValue(SAT);   // satellite width as laid out, no spring
  const t = useMotionValue(0);         // satellite: 0 merged into the pill, 1 free
  const o = useMotionValue(0);         // presence
  const kick = useMotionValue(0);      // one squash per change
  const shake = useMotionValue(0);     // a failed action shakes its head

  const live = useRef({ leaving, reduced, k, onGone, onBox });
  live.current = { leaving, reduced, k, onGone, onBox };
  const target = useRef({ w: -1, h: -1, sw: -1 });

  const drive = (mv: MotionValue<number>, to: number, spring: Spring) => {
    if (live.current.reduced) { mv.stop(); mv.set(to); } else animate(mv, to, paced(spring, live.current.k));
  };

  /* The text layer is laid out by the browser at once. Read its size and send
     the body after it. The old title stays in the layout until it has faded,
     so a shrink starts only when the old words are gone. */
  const retarget = () => {
    const main = mainRef.current;
    if (!main || live.current.leaving) return;
    const W = main.offsetWidth;
    const H = main.offsetHeight;
    const SW = satRef.current ? satRef.current.offsetWidth : SAT;
    const was = target.current;
    if (W !== was.w) drive(w, W, SNAPPY);
    if (H !== was.h) { drive(h, H, SMOOTH); drive(r, Math.min(H / 2, R_OPEN), SMOOTH); }
    if (SW !== was.sw) { swBox.set(SW); drive(sw, SW, SNAPPY); }
    if (W !== was.w || H !== was.h || SW !== was.sw) {
      target.current = { w: W, h: H, sw: SW };
      live.current.onBox({ w: W + (satRef.current ? GAP + SW : 0), h: H });
    }
  };

  /* the satellite stays mounted while it merges back */
  const hasSat = !!s.href && !leaving;
  const [satHref, setSatHref] = useState(s.href);
  if (s.href && s.href !== satHref) setSatHref(s.href);
  const [satUp, setSatUp] = useState(hasSat);
  if (hasSat && !satUp) setSatUp(true);

  /* keep the open width until the detail has faded, so the body never
     shrinks under words that are still on screen */
  const hasDetail = open && !!s.detail;
  const [wide, setWide] = useState(open);
  if (open && !wide) setWide(true);
  if (!open && wide && !s.detail) setWide(false);

  useLayoutEffect(() => {
    retarget();
    const ro = new ResizeObserver(retarget);
    if (mainRef.current) ro.observe(mainRef.current);
    if (satRef.current) ro.observe(satRef.current);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [satUp]);

  /* arrive, or leave: shrink back to the dot, then fade */
  useEffect(() => {
    if (!leaving) {
      target.current = { w: -1, h: -1, sw: -1 };
      const c = animate(o, 1, { duration: (reduced ? 0.15 : 0.12) / k, ease: EASE_OUT });
      retarget();
      return () => c.stop();
    }
    let dead = false;
    const done = () => { if (!dead) live.current.onGone(); };
    if (reduced) {
      const c = animate(o, 0, { duration: 0.15 });
      c.then(done);
      return () => { dead = true; c.stop(); };
    }
    const cs = [
      animate(w, SEED, { ...paced(SMOOTH, k), delay: 0.09 / k }),
      animate(h, SEED, { ...paced(SMOOTH, k), delay: 0.09 / k }),
      animate(r, SEED / 2, { ...paced(SMOOTH, k), delay: 0.09 / k }),
      animate(o, 0, { duration: 0.14 / k, delay: 0.26 / k, ease: EASE_IN }),
    ];
    cs[3].then(done);
    return () => { dead = true; cs.forEach((c) => c.stop()); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leaving, reduced, k]);

  /* the satellite buds off a beat after the pill has taken its new size */
  useEffect(() => {
    if (reduced) {
      t.stop();
      t.set(hasSat ? 1 : 0);
      if (!hasSat) setSatUp(false);
      return;
    }
    let dead = false;
    const c = animate(t, hasSat ? 1 : 0, { ...paced(SMOOTH, k), delay: hasSat ? 0.14 / k : 0 });
    if (!hasSat) c.then(() => { if (!dead) setSatUp(false); });
    return () => { dead = true; c.stop(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasSat, reduced]);

  /* every change lands with one squash, a failure also shakes */
  const born = useRef(false);
  useEffect(() => {
    if (!born.current) { born.current = true; return; }
    if (reduced) return;
    const amp = s.phase === 'blocked' ? 1.3 : s.phase === 'mined' ? 1 : 0.7;
    const a = animate(kick, [0, amp, 0], { duration: 0.42 / k, times: [0, 0.26, 1], ease: 'easeOut' });
    const b = s.phase === 'failed' ? animate(shake, [0, -6, 5, -3, 0], { duration: 0.36 / k, ease: 'easeOut' }) : null;
    return () => { a.stop(); b?.stop(); kick.set(0); shake.set(0); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.phase, s.title, reduced]);

  /* body: four corner discs and two bars */
  const cxR = useTransform(() => Math.max(0, w.get() / 2 - r.get()));
  const cxL = useTransform(() => -Math.max(0, w.get() / 2 - r.get()));
  const cyB = useTransform(() => Math.max(r.get(), h.get() - r.get()));
  const cScale = useTransform(() => r.get() / 28);
  const wFull = useTransform(() => w.get() / 100);
  const hFull = useTransform(() => h.get() / 100);
  const wInner = useTransform(() => Math.max(0, w.get() - 2 * r.get()) / 100);
  const hInner = useTransform(() => Math.max(0, h.get() - 2 * r.get()) / 100);

  /* satellite: hidden inside the right end at t 0, free at t 1 */
  const satX = useTransform(() => w.get() / 2 - sw.get() + t.get() * (sw.get() + GAP));
  const satScale = useTransform(() => clamp(t.get() / 0.45, 0, 1));
  const satMid = useTransform(() => Math.max(0, sw.get() - SAT) / 100);
  const satEnd = useTransform(() => Math.max(0, sw.get() - SAT));
  const satFade = useTransform(() => clamp((t.get() - 0.55) / 0.45, 0, 1));
  /* the arrow rides the animated right end, the label the left */
  const arrowX = useTransform(() => sw.get() - swBox.get());

  /* text rides the animated edge of the body, not its own layout box */
  const mainX = useTransform(() => -w.get() / 2);
  const lift = useTransform(() => -h.get());   // bottom placement grows upward
  /* the pair stays centred as the satellite leaves */
  const groupX = useTransform(() => -t.get() * (sw.get() + GAP) / 2 + shake.get());

  /* squash and stretch from the speed of the body itself */
  const vw = useVelocity(w);
  const vh = useVelocity(h);
  const sxRaw = useTransform(() => 1 + clamp((vw.get() - 0.5 * vh.get()) / live.current.k * 3.4e-5, -0.045, 0.05) + kick.get() * 0.028);
  const syRaw = useTransform(() => 1 + clamp((0.7 * vh.get() - vw.get()) / live.current.k * 5e-5, -0.07, 0.05) - kick.get() * 0.06);
  const sx = useSpring(sxRaw, { stiffness: 700 * k * k, damping: 34 * k });
  const sy = useSpring(syRaw, { stiffness: 700 * k * k, damping: 34 * k });

  const blur = reduced ? 'blur(0px)' : 'blur(6px)';
  const fade = (duration: number, delay = 0, ease: typeof EASE_OUT | typeof EASE_IN = EASE_OUT) =>
    ({ duration: duration / k, delay: reduced ? 0 : delay / k, ease });
  const expandable = !!s.detail;
  const label = s.linkLabel ?? 'Explorer';

  const onPointerEnter = (e: RPointerEvent) => { if (e.pointerType !== 'touch') onHover(true); };
  const onPointerLeave = (e: RPointerEvent) => { if (e.pointerType !== 'touch') onHover(false); };
  const onFocus = (e: RFocusEvent) => { if ((e.target as HTMLElement).matches(':focus-visible')) onFocusIn(true); };
  const onBlur = (e: RFocusEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onFocusIn(false); };
  const onKeyDown = (e: RKeyboardEvent) => {
    if (e.key === 'Escape') { onEscape(); return; }
    if (e.target !== mainRef.current || !expandable) return;
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onToggle(); }
  };

  return (
    <motion.div
      className="fx-txisland-stage"
      style={{ x: groupX, scaleX: reduced ? 1 : sx, scaleY: reduced ? 1 : sy, opacity: o }}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      onFocus={onFocus}
      onBlur={onBlur}
      onKeyDown={onKeyDown}
    >
      <div className="fx-txisland-goo" aria-hidden="true">
        <div className="fx-txisland-ink">
          <motion.span className="fx-txisland-disc" style={{ x: cxL, y: r, scale: cScale }} />
          <motion.span className="fx-txisland-disc" style={{ x: cxR, y: r, scale: cScale }} />
          <motion.span className="fx-txisland-disc" style={{ x: cxL, y: cyB, scale: cScale }} />
          <motion.span className="fx-txisland-disc" style={{ x: cxR, y: cyB, scale: cScale }} />
          <motion.span className="fx-txisland-bar" style={{ y: r, scaleX: wFull, scaleY: hInner }} />
          <motion.span className="fx-txisland-bar" style={{ scaleX: wInner, scaleY: hFull }} />
          <motion.span className="fx-txisland-satbody" style={{ x: satX, scale: satScale }}>
            <span className="fx-txisland-cap" />
            <motion.span className="fx-txisland-mid" style={{ scaleX: satMid }} />
            <motion.span className="fx-txisland-cap" style={{ x: satEnd }} />
          </motion.span>
        </div>
      </div>

      <motion.div
        ref={mainRef}
        className="fx-txisland-main"
        data-wide={wide || undefined}
        style={{ x: mainX, y: bottom ? lift : 0 }}
        role={expandable ? 'button' : undefined}
        tabIndex={expandable && !leaving ? 0 : undefined}
        aria-expanded={expandable ? hasDetail : undefined}
        aria-controls={expandable ? detailId : undefined}
        onClick={expandable ? onToggle : undefined}
      >
        <motion.span
          className="fx-txisland-body"
          initial={{ opacity: 0, filter: blur }}
          animate={leaving
            ? { opacity: 0, filter: blur, transition: fade(0.1, 0, EASE_IN) }
            : { opacity: 1, filter: 'blur(0px)', transition: fade(0.2, 0.15) }}
        >
          <span className="fx-txisland-row">
            <PixelIcon phase={s.phase} still={reduced} speed={k} />
            <span className="fx-txisland-titles">
              <AnimatePresence initial={false}>
                <motion.span
                  key={s.title}
                  className="fx-txisland-title"
                  initial={{ opacity: 0, filter: blur }}
                  animate={{ opacity: 1, filter: 'blur(0px)', transition: fade(0.18, 0.1) }}
                  exit={{ opacity: 0, filter: blur, transition: fade(0.1, 0, EASE_IN) }}
                >
                  {s.title}
                </motion.span>
              </AnimatePresence>
            </span>
          </span>
          <span className="fx-txisland-details" id={detailId}>
            <AnimatePresence initial={false} onExitComplete={() => { if (!hasDetail) setWide(false); }}>
              {hasDetail ? (
                <motion.span
                  key={s.detail}
                  className="fx-txisland-detail"
                  initial={{ opacity: 0, filter: blur }}
                  animate={{ opacity: 1, filter: 'blur(0px)', transition: fade(0.2, 0.12) }}
                  exit={{ opacity: 0, filter: blur, transition: fade(0.1, 0, EASE_IN) }}
                >
                  {s.detail}
                </motion.span>
              ) : null}
            </AnimatePresence>
          </span>
        </motion.span>
      </motion.div>

      {satUp && satHref ? (
        <motion.a
          ref={satRef}
          className="fx-txisland-sat"
          data-phase={s.phase}
          style={{ x: satX, y: bottom ? -SAT : 0, opacity: satFade }}
          href={satHref}
          target="_blank"
          rel="noreferrer noopener"
          aria-label={`View on ${label}, opens in a new tab`}
          aria-hidden={hasSat ? undefined : true}
          tabIndex={hasSat ? undefined : -1}
        >
          <AnimatePresence initial={false}>
            {open && hasSat ? (
              <motion.span
                key="label"
                className="fx-txisland-satlabel"
                initial={{ opacity: 0, filter: blur }}
                animate={{ opacity: 1, filter: 'blur(0px)', transition: fade(0.18, 0.1) }}
                exit={{ opacity: 0, filter: blur, transition: fade(0.09, 0, EASE_IN) }}
              >
                {label}
              </motion.span>
            ) : null}
          </AnimatePresence>
          <motion.span className="fx-txisland-arrowbox" style={{ x: arrowX }}><PixelArrow /></motion.span>
        </motion.a>
      ) : null}
    </motion.div>
  );
}

/* ------------------------------------------------------------------ public component */

export type TxIslandProps = {
  /** Controlled state. When given, the txIsland store is ignored. For specimens and tests. */
  state?: TxIslandState | null;
  /** Sit in the page flow instead of fixed under the nav. */
  inline?: boolean;
  /** Force the expanded view on or off. Default: hover, keyboard focus or a tap. */
  open?: boolean;
  /** How long mined, failed and blocked stay before they leave, in ms. 0 keeps them. Default 4500. */
  dismissAfter?: number;
  /** Edge the fixed island hangs from. Default "auto": top, bottom under 640px. */
  placement?: 'auto' | 'top' | 'bottom';
  /** Playback rate of every animation. 0.2 is five times slower, for inspecting the morph. Default 1. */
  speed?: number;
};

function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.matchMedia(NARROW).matches);
  useEffect(() => {
    const mq = window.matchMedia(NARROW);
    const on = () => setNarrow(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return narrow;
}

export function TxIsland(props: TxIslandProps = {}): JSX.Element | null {
  const { state, inline = false, open: forcedOpen, dismissAfter = 4500, placement = 'auto' } = props;
  const speed = clamp(props.speed ?? 1, 0.02, 4);
  const stored = useSyncExternalStore(txIsland.subscribe, txIsland.get, serverSnapshot);
  const controlled = state !== undefined;
  const now = controlled ? state : stored;
  const reduced = !!useReducedMotion();
  const narrow = useNarrow();
  const bottom = !inline && (placement === 'bottom' || (placement === 'auto' && narrow));

  /* keep the last state on screen while the pill shrinks away */
  const [view, setView] = useState<TxIslandState | null>(now);
  const [leaving, setLeaving] = useState(false);
  if (now) {
    if (view !== now) setView(now);
    if (leaving) setLeaving(false);
  } else if (view && !leaving) {
    setLeaving(true);
  }

  const [hover, setHover] = useState(false);
  const [focusIn, setFocusIn] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [box, setBox] = useState<Box | null>(null);
  const hoverTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(hoverTimer.current), []);

  const canOpen = !!view && !leaving && !!(view.detail || view.href);
  /* What to check in the wallet, and why something failed, must be read without pressing anything. While the guide is on, its card says it. */
  const looking = hover || focusIn || pinned, tells = !!view?.detail && (view.at === 'wallet' || view.phase === 'failed') && !document.body.classList.contains('is-guided');
  const open = canOpen && (forcedOpen ?? (looking || tells));
  const terminal = !!now && isTerminal(now.phase);

  /* mined, failed and blocked leave by themselves; looking at one holds it */
  useEffect(() => {
    if (controlled || !now || !terminal || forcedOpen || looking || dismissAfter <= 0) return;
    const id = window.setTimeout(() => txIsland.hide(), (tells ? dismissAfter * 2 : dismissAfter) / speed);   // a reason takes longer to read
    return () => window.clearTimeout(id);
  }, [controlled, now, terminal, forcedOpen, looking, tells, dismissAfter, speed]);

  const onHover = (on: boolean) => {
    window.clearTimeout(hoverTimer.current);
    if (on) setHover(true);
    else hoverTimer.current = window.setTimeout(() => setHover(false), 160);
  };
  const onGone = () => {
    setView(null);
    setLeaving(false);
    setHover(false);
    setFocusIn(false);
    setPinned(false);
    setBox(null);
  };
  const onEscape = () => {
    setPinned(false);
    setHover(false);
    setFocusIn(false);
    if (!controlled && terminal) txIsland.hide();
  };
  const onBox = (b: Box) => { if (inline) setBox(b); };

  return (
    <div
      className="fx-txisland"
      data-pos={bottom ? 'bottom' : 'top'}
      data-inline={inline || undefined}
      data-open={open || undefined}
      data-sat={view?.href && !leaving ? '' : undefined}
      style={inline ? { width: box?.w ?? 0, height: box?.h ?? SAT } : undefined}
    >
      <span className="fx-txisland-live" role="status" aria-live="polite" aria-atomic="true">
        {view && !leaving ? `${view.title}. ${view.detail ?? ''}` : ''}
      </span>
      {view ? (
        <>
          <GooDefs />
          <Stage
            s={view}
            leaving={leaving}
            open={open}
            reduced={reduced}
            bottom={bottom}
            speed={speed}
            onGone={onGone}
            onBox={onBox}
            onHover={onHover}
            onFocusIn={setFocusIn}
            onToggle={() => setPinned((p) => !p)}
            onEscape={onEscape}
          />
        </>
      ) : null}
    </div>
  );
}
