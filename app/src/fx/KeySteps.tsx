import { useEffect, useId, useLayoutEffect, useRef, type JSX, type KeyboardEvent, type ReactNode } from 'react';
import { AnimatePresence, MotionConfig, animate, motion, preloadFeatures, useReducedMotion } from 'motion/react';
import './KeySteps.css';

/* KeySteps. One list, one open entry, under a light that mixes between steps.
   Rebuilt from Kites "Wallet onboarding with colour-shifting steps" (@nickpyl).

   - The open step shows a large title, its hint and its content slot. A closed
     step is one grey line. The title is a single text: a spring drives one
     number per entry (--fx-keysteps-o, 0 closed to 1 open) and the CSS turns
     it into a scale from the leading edge, a move and the grey. The rows
     themselves glide with a layout animation, so only transforms move.
   - The light is three blurred ellipses whose colours are mixed in linear RGB
     (CSS color-mix in srgb-linear) from the four tones. This file only eases
     the four weights; every colour stays a theme token in KeySteps.css.
   - Reduced motion: no springs and no gliding. The step changes at once, the
     body and the light cross-fade. */

export type KeyStepTone = 'hot' | 'warm' | 'cold' | 'live';
export type KeyStepGlyph = 'key' | 'card' | 'verify' | 'deploy' | 'bolt' | 'shield';

export type KeyStep = {
  id: string;
  title: string;
  hint?: string;
  tone: KeyStepTone;
  done?: boolean;
  content?: ReactNode;
  /** The small symbol of the step. Defaults by tone: bolt, shield, card, deploy. */
  glyph?: KeyStepGlyph;
  /** Work is in flight: a dotted ring turns in place of the glyph. */
  busy?: boolean;
  /** The step cannot be opened yet. It stays readable. */
  disabled?: boolean;
};

export type KeyStepsProps = {
  /** Index of the open step. Any index outside the list closes every step and puts the light out. */
  active: number;
  steps: KeyStep[];
  /** Called with the index of a closed step the user picked. Without it the rows are not buttons. */
  onSelect?: (i: number) => void;
  /** Small caption that sits on the light, and the accessible name of the group. */
  label?: string;
  className?: string;
};

type Bezier = [number, number, number, number];
/* SwiftUI spring(response 0.4, dampingFraction 0.88), as the Kites brief converts it. */
const SPRING = { type: 'spring' as const, stiffness: 247, damping: 28, mass: 1 };
const SNAPPY = { type: 'spring' as const, stiffness: 500, damping: 32 };
const INSTANT = { duration: 0 };
/* the same curves as --ease-out and --ease-move in theme.css */
const EASE_OUT: Bezier = [0.16, 1, 0.3, 1];
const EASE_MOVE: Bezier = [0.65, 0, 0.35, 1];
/* --r-lg, as a number: the layout animation needs pixels to keep the corners round while the panel resizes */
const PLATE_RADIUS = 1.125 * parseFloat(getComputedStyle(document.documentElement).fontSize);

const TONES: readonly KeyStepTone[] = ['hot', 'warm', 'cold', 'live'];
const TONE_GLYPH: Record<KeyStepTone, KeyStepGlyph> = { hot: 'bolt', warm: 'shield', cold: 'card', live: 'deploy' };

const GLYPHS: Record<KeyStepGlyph, JSX.Element> = {
  key: (
    <>
      <circle cx="7.6" cy="12" r="4.3" />
      <path d="M11.9 12h9.1M17.2 12v3.6M21 12v2.7" />
    </>
  ),
  card: (
    <>
      <rect x="3.5" y="5.5" width="17" height="13" rx="2.5" />
      <path d="M3.5 9.6h17M13.4 14.6h3.9" />
      <rect x="6.6" y="12.6" width="3.6" height="3.4" rx="0.7" />
    </>
  ),
  verify: (
    <>
      <path d="M4 8.5v-2A2.5 2.5 0 0 1 6.5 4h2M15.5 4h2A2.5 2.5 0 0 1 20 6.5v2M20 15.5v2a2.5 2.5 0 0 1-2.5 2.5h-2M8.5 20h-2A2.5 2.5 0 0 1 4 17.5v-2" />
      <path d="M8.6 12.3l2.4 2.4 4.6-4.9" />
    </>
  ),
  deploy: (
    <>
      <path d="M12 3.5l7.5 4.2v8.6L12 20.5l-7.5-4.2V7.7z" />
      <path d="M4.5 7.7L12 12l7.5-4.3M12 12v8.5" />
    </>
  ),
  bolt: <path d="M13 3.5L5.5 13.5h6l-1 7 8-10h-6z" />,
  shield: <path d="M12 3.5l7 2.8v5.2c0 4.3-2.9 7.6-7 9-4.1-1.4-7-4.7-7-9V6.3z" />,
};

function Svg({ children }: { children: ReactNode }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">{children}</svg>;
}

/* The symbol of a step: its glyph (grey when closed, tone colour when open),
   a dotted ring while it works, a green check once it is done. */
function Glyph({ step }: { step: KeyStep }) {
  const state = step.done ? 'check' : step.busy ? 'busy' : 'glyph';
  const pop = { initial: { opacity: 0, scale: 0.5 }, animate: { opacity: 1, scale: 1 }, exit: { opacity: 0, scale: 0.5 }, transition: SNAPPY };
  return (
    <span className="fx-keysteps-glyph" aria-hidden="true">
      <AnimatePresence initial={false}>
        {state === 'check' && (
          <motion.span key="check" className="fx-keysteps-ico fx-keysteps-ico-check" {...pop}>
            <Svg><path d="M5 12.6l4.4 4.4L19 7.4" /></Svg>
          </motion.span>
        )}
        {state === 'busy' && (
          <motion.span key="busy" className="fx-keysteps-ico fx-keysteps-ico-busy" {...pop}>
            <Svg><circle cx="12" cy="12" r="8.5" strokeDasharray="0.1 4.35" /></Svg>
          </motion.span>
        )}
        {state === 'glyph' && (
          <motion.span key="glyph" className="fx-keysteps-ico" {...pop}>
            <span className="fx-keysteps-ico fx-keysteps-ico-rest"><Svg>{GLYPHS[step.glyph ?? TONE_GLYPH[step.tone]]}</Svg></span>
            <span className="fx-keysteps-ico fx-keysteps-ico-lit"><Svg>{GLYPHS[step.glyph ?? TONE_GLYPH[step.tone]]}</Svg></span>
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  );
}

const pct = (v: number) => `${(Math.min(1, Math.max(0, v)) * 100).toFixed(2)}%`;

/* Hand the four tone weights to the CSS as the three shares its nested color-mix reads. */
function writeMix(el: HTMLElement, w: number[]) {
  const s12 = w[0] + w[1];
  const s34 = w[2] + w[3];
  el.style.setProperty('--fx-keysteps-q', pct(s12 / (s12 + s34 || 1)));
  el.style.setProperty('--fx-keysteps-p12', pct(s12 > 1e-4 ? w[0] / s12 : 1));
  el.style.setProperty('--fx-keysteps-p34', pct(s34 > 1e-4 ? w[2] / s34 : 1));
}

/* The light field. A change of tone eases the weights from wherever they are,
   so a second change mid-mix carries on from the colour on screen. */
function Light({ tone }: { tone: KeyStepTone }) {
  const ref = useRef<HTMLDivElement>(null);
  const weights = useRef<number[] | null>(null);
  const reduce = useReducedMotion();
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const to = TONES.map((t) => (t === tone ? 1 : 0));
    const from = weights.current;
    if (!from || from.every((v, i) => Math.abs(v - to[i]) < 1e-3)) {
      weights.current = to;
      writeMix(el, to);
      return;
    }
    const start = from.slice();
    const run = animate(0, 1, {
      duration: reduce ? 0.14 : 0.3,
      ease: EASE_MOVE,
      onUpdate: (t) => {
        const w = start.map((v, i) => v + (to[i] - v) * t);
        weights.current = w;
        writeMix(el, w);
      },
    });
    return () => run.stop();
  }, [tone, reduce]);
  return (
    <div ref={ref} className="fx-keysteps-light" data-tone={tone} aria-hidden="true">
      <i className="fx-keysteps-orb fx-keysteps-orb-c" />
      <i className="fx-keysteps-orb fx-keysteps-orb-b" />
      <i className="fx-keysteps-orb fx-keysteps-orb-a" />
    </div>
  );
}

const two = (n: number) => String(n).padStart(2, '0');

export function KeySteps({ active, steps, onSelect, label, className }: KeyStepsProps): JSX.Element {
  const uid = useId();
  const reduce = useReducedMotion();
  const listRef = useRef<HTMLOListElement>(null);
  const n = steps.length;
  const on = active >= 0 && active < n;

  /* with every step closed the light keeps its last colour while it fades out */
  const lastTone = useRef<KeyStepTone>(steps[0]?.tone ?? 'live');
  const tone = on ? steps[active].tone : lastTone.current;
  useEffect(() => { lastTone.current = tone; }, [tone]);

  /* the layout code is fetched on first need: ask early so the first step change already glides */
  useEffect(() => { void preloadFeatures(); }, []);

  const doneCount = steps.filter((s) => s.done).length;
  const move = reduce ? INSTANT : SPRING;

  function onKey(e: KeyboardEvent<HTMLButtonElement>) {
    const dir = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (!dir && e.key !== 'Home' && e.key !== 'End') return;
    const heads = Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>('button.fx-keysteps-head:not(:disabled)') ?? []);
    if (!heads.length) return;
    e.preventDefault();
    const at = heads.indexOf(e.currentTarget);
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? heads.length - 1 : (at + dir + heads.length) % heads.length;
    heads[next].focus();
  }

  return (
    <MotionConfig reducedMotion="user">
      <div
        className={`fx-keysteps${on ? '' : ' is-off'}${className ? ` ${className}` : ''}`}
        role="group"
        aria-label={label ?? 'Steps'}
      >
        <motion.div
          className="fx-keysteps-plate"
          layout={!reduce}
          transition={move}
          style={{ borderRadius: PLATE_RADIUS }}
        />
        <Light tone={tone} />

        <div className="fx-keysteps-in">
          <div className="fx-keysteps-top">
            {label && <span className="fx-keysteps-label">{label}</span>}
            <span className="fx-keysteps-count" aria-hidden="true">
              {on ? (
                <>
                  <span>Step</span>
                  <span className="fx-keysteps-count-n">
                    <AnimatePresence initial={false} mode="popLayout">
                      <motion.span
                        key={active}
                        initial={{ opacity: 0, y: 6, filter: 'blur(4px)' }}
                        animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                        exit={{ opacity: 0, y: -6, filter: 'blur(4px)' }}
                        transition={{ duration: 0.22, ease: EASE_OUT }}
                      >
                        {active + 1}
                      </motion.span>
                    </AnimatePresence>
                  </span>
                  <span>of</span>
                  <span>{n}</span>
                </>
              ) : (
                <span>{doneCount} of {n} done</span>
              )}
            </span>
            <span className="fx-keysteps-sr" role="status">
              {on ? `Step ${active + 1} of ${n}, ${steps[active].title}` : `${doneCount} of ${n} steps done`}
            </span>
          </div>

          <ol className="fx-keysteps-list" ref={listRef}>
            {steps.map((s, i) => {
              const open = i === active;
              const headId = `${uid}-h-${s.id}`;
              const bodyId = `${uid}-b-${s.id}`;
              const inner = (
                <>
                  <Glyph step={s} />
                  <span className="fx-keysteps-title">
                    <span className="fx-keysteps-sr">Step {i + 1} of {n}. </span>
                    {s.title}
                    <span className="fx-keysteps-sr">{s.done ? ', done' : s.busy ? ', working' : ''}</span>
                  </span>
                  <span className="fx-keysteps-num" aria-hidden="true">{two(i + 1)}</span>
                </>
              );
              return (
                <motion.li
                  key={s.id}
                  className={`fx-keysteps-step${open ? ' is-open' : ''}${s.done ? ' is-done' : ''}`}
                  data-tone={s.tone}
                  aria-current={open ? 'step' : undefined}
                  layout={reduce ? false : 'position'}
                  initial={false}
                  animate={{ '--fx-keysteps-o': open ? 1 : 0 }}
                  transition={move}
                >
                  {onSelect ? (
                    <button
                      type="button"
                      id={headId}
                      className="fx-keysteps-head"
                      aria-expanded={open}
                      aria-controls={open ? bodyId : undefined}
                      aria-disabled={open ? true : undefined}
                      disabled={!open && s.disabled}
                      onClick={() => { if (!open) onSelect(i); }}
                      onKeyDown={onKey}
                    >
                      {inner}
                    </button>
                  ) : (
                    <div id={headId} className="fx-keysteps-head">{inner}</div>
                  )}
                  <AnimatePresence initial={false} mode="popLayout">
                    {open && (
                      <motion.div
                        key="body"
                        id={bodyId}
                        className="fx-keysteps-body"
                        role="region"
                        aria-labelledby={headId}
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1, transition: { duration: 0.26, delay: reduce ? 0 : 0.1, ease: EASE_MOVE } }}
                        exit={{ opacity: 0, transition: { duration: 0.12, ease: EASE_OUT } }}
                      >
                        {s.hint && <p className="fx-keysteps-hint">{s.hint}</p>}
                        {s.content != null && <div className="fx-keysteps-slot">{s.content}</div>}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </motion.li>
              );
            })}
          </ol>
        </div>
      </div>
    </MotionConfig>
  );
}

export default KeySteps;
