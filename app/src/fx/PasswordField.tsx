import {
  useEffect, useId, useLayoutEffect, useRef, useState,
  type FocusEvent, type JSX, type KeyboardEvent, type MouseEvent,
} from 'react';
import {
  animate, clamp, cubicBezier, motion, useMotionValue, useReducedMotion, useSpring, useTransform,
  type MotionValue,
} from 'motion/react';
import { token } from '../theme';
import './PasswordField.css';

/* PasswordField. A rebuild of the Kites idea "Password field that counts and
   confirms" by @jh3yy, in Sluice's look.

   The idea, as the footage shows it: progress lives where the eyes are. A small
   vial rides right behind the last character and fills a little with every
   key. At the required length that same vial lets go of the text, flies to the
   trailing edge and lands as a round check, and the field lights up. Delete
   below the length and the check flies back and is a vial again. Leave the
   field too short and the vial becomes a cross instead. The counter above only
   rolls its digit.

   The reference drives all of it with the View Transitions API. Here it is
   motion springs: local to the field, and a key pressed mid flight bends the
   flight instead of cutting it short. One spring (morph) carries both the
   position and the shape of the token, so the two can never drift apart.

   One rule of the house: green is for value that is live or confirmed, so the
   vial fills in the green family and only the confirmed field glows. Red is
   kept for the one failed state. */

export type PasswordFieldProps = {
  value: string;
  onChange: (v: string) => void;
  /** Required length. Default 8. */
  min?: number;
  placeholder?: string;
  label?: string;
  id?: string;
  autoComplete?: string;
  /** Fires on every Enter key, met or not. When not met the field also shakes and shows the cross. */
  onEnter?: () => void;
  disabled?: boolean;
  /** Show the show and hide control. Default true. */
  showToggle?: boolean;
  /** Force the failed look, for when the parent's own check said no. Ignored once the length is met. */
  invalid?: boolean;
  name?: string;
  autoFocus?: boolean;
  className?: string;
};

type Face = 'gauge' | 'ok' | 'fail';

const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const SNAPPY = { stiffness: 500, damping: 32 };

/* Sizes shared with PasswordField.css (the token is 24px, the vial 6px wide). */
const TOKEN = 24;
const VIAL = 6;
const GAP = 6;       /* air between the last character and the vial */
const SLOT_GAP = 8;  /* air between the text area and the landing slot */

/* Motion tokens, for the animations that JS runs by hand. */
function durToken(name: string, fallbackMs: number): number {
  const raw = token(name);
  const n = parseFloat(raw);
  if (!Number.isFinite(n)) return fallbackMs / 1000;
  return raw.endsWith('ms') ? n / 1000 : n;
}
let easeOutFn: ((t: number) => number) | null = null;
function easeOut(t: number): number {
  if (!easeOutFn) {
    const m = /cubic-bezier\(([^)]+)\)/.exec(token('--ease-out'));
    const p = m ? m[1].split(',').map(Number) : [];
    easeOutFn = p.length === 4 && p.every(Number.isFinite) ? cubicBezier(p[0], p[1], p[2], p[3]) : cubicBezier(0.16, 1, 0.3, 1);
  }
  return easeOutFn(clamp(0, 1, t));
}

/* Width of the visible text when it is NOT masked. A canvas does the measuring
   so the password is never copied into a second DOM node. */
let measureCtx: CanvasRenderingContext2D | null = null;
function measureShown(text: string, cs: CSSStyleDeclaration): number {
  measureCtx ??= document.createElement('canvas').getContext('2d');
  if (!measureCtx) return 0;
  measureCtx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  const spacing = parseFloat(cs.letterSpacing) || 0;
  return measureCtx.measureText(text).width + spacing * text.length;
}

/* One number of a rolling column. Its place comes from the column's spring, so
   a new count mid roll simply bends the roll. */
function Num({ mv, n }: { mv: MotionValue<number>; n: number }) {
  const y = useTransform(mv, (latest) => {
    const at = ((latest % 10) + 10) % 10;
    let offset = (10 + n - at) % 10;
    if (offset > 5) offset -= 10;
    return `${offset * 100}%`;
  });
  return <motion.span className="fx-passwordfield-num" style={{ y }}>{n}</motion.span>;
}

function Column({ value, place, reduce }: { value: number; place: number; reduce: boolean }) {
  const target = Math.floor(value / place);
  const mv = useSpring(target, SNAPPY);
  useEffect(() => {
    if (reduce) mv.jump(target);
    else mv.set(target);
  }, [mv, target, reduce]);
  const lead = place > 1 && value < place;
  return (
    <span className={`fx-passwordfield-col${lead ? ' is-lead' : ''}`}>
      {DIGITS.map((n) => <Num key={n} mv={mv} n={n} />)}
    </span>
  );
}

/* The counter is drawn once per tone and the tones cross-fade, so the colour
   change is an opacity change. */
function Counter({ count, min, tone, reduce }: { count: number; min: number; tone: 'idle' | 'ok' | 'fail'; reduce: boolean }) {
  const places: number[] = [];
  for (let p = 10 ** (String(min).length - 1); p >= 1; p /= 10) places.push(p);
  return (
    <span className="fx-passwordfield-count" aria-hidden="true">
      {(['idle', 'ok', 'fail'] as const).map((t) => (
        <span key={t} className={`fx-passwordfield-face is-${t}${t === tone ? ' is-on' : ''}`}>
          <span className="fx-passwordfield-cols">
            {places.map((p) => <Column key={p} value={count} place={p} reduce={reduce} />)}
          </span>
          <span className="fx-passwordfield-of">/{min}</span>
        </span>
      ))}
    </span>
  );
}

export function PasswordField(props: PasswordFieldProps): JSX.Element {
  const {
    value, onChange, min: minProp = 8, placeholder, label, id, autoComplete = 'new-password',
    onEnter, disabled = false, showToggle = true, invalid = false, name, autoFocus, className = '',
  } = props;

  const min = Math.max(1, Math.floor(minProp));
  const autoId = useId();
  const inputId = id ?? `${autoId}-pw`;
  const statusId = `${inputId}-status`;
  const reduce = useReducedMotion() === true;

  const [shown, setShown] = useState(false);
  const [focused, setFocused] = useState(false);
  const [touched, setTouched] = useState(false);
  const [nudged, setNudged] = useState(false);
  const [boxW, setBoxW] = useState(0);
  const [fontTick, setFontTick] = useState(0);

  const rootRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const mirrorRef = useRef<HTMLSpanElement>(null);
  const layoutKey = useRef('');
  const prevFace = useRef<Face | null>(null);
  const caret = useRef<[number, number] | null>(null);

  const len = value.length;
  const met = len >= min;
  const failed = !met && !disabled && (invalid || nudged || (touched && !focused && len > 0));
  const face: Face = met ? 'ok' : failed ? 'fail' : 'gauge';
  const fill = Math.min(len / min, 1);

  /* ---- the motion values. All of it runs on these: nothing waits in a queue. */
  const textEnd = useSpring(0, SNAPPY);                        /* where the vial rides, just behind the last character */
  const slot = useMotionValue(0);                              /* where a badge sits */
  const morph = useSpring(face === 'gauge' ? 0 : 1, SNAPPY);   /* 0 is the vial at the text, 1 is a badge in the slot */
  const kind = useSpring(face === 'fail' ? 0 : 1, SNAPPY);     /* which badge: 1 check, 0 cross */
  const level = useSpring(fill, SNAPPY);                       /* how full the vial is */
  const burst = useMotionValue(1);                             /* runs 0 to 1 once per confirmation, 1 is rest */
  const shake = useMotionValue(0);
  const tokenFade = useMotionValue(1);

  /* The token: position and shape both read the one morph spring. The face that
     leaves stretches to the size of the one arriving and fades, the one that
     arrives starts squeezed to the size of the one leaving. */
  const x = useTransform(() => {
    const p = morph.get();
    const from = textEnd.get();
    /* the landing overshoots a little, the return to the text not at all */
    const travel = p > 1 ? 1 + (p - 1) * 0.35 : Math.max(p, 0);
    return from + (slot.get() - from) * travel;
  });
  const vialOpacity = useTransform(morph, (p) => clamp(0, 1, 1 - p / 0.6));
  const vialScaleX = useTransform(morph, (p) => 1 + (TOKEN / VIAL - 1) * Math.max(p, 0));
  const vialScaleY = useTransform(morph, (p) => 1 + 0.09 * Math.max(p, 0));
  const badgeScaleX = useTransform(morph, (p) => VIAL / TOKEN + (1 - VIAL / TOKEN) * p);
  const badgeScaleY = useTransform(morph, (p) => 0.92 + 0.08 * p);
  const okOpacity = useTransform(() => clamp(0, 1, (morph.get() - 0.1) / 0.5) * clamp(0, 1, kind.get()));
  const failOpacity = useTransform(() => clamp(0, 1, (morph.get() - 0.1) / 0.5) * clamp(0, 1, 1 - kind.get()));
  const markRotate = useTransform(morph, (p) => (1 - Math.min(p, 1.15)) * -40);
  const markScale = useTransform(morph, (p) => 0.45 + 0.55 * p);
  const levelY = useTransform(level, (f) => `${(1 - clamp(0, 1, f)) * 100}%`);

  /* The moment of confirmation, all read from burst: a light leaves with the
     token and trails it across the field, the glow blooms, the badge rings once
     as it lands. */
  const sweepX = useTransform(burst, (b) => `${-100 + 360 * easeOut(b)}%`);
  const sweepOpacity = useTransform(burst, (b) => (b >= 1 ? 0 : b < 0.18 ? b / 0.18 : 1 - (b - 0.18) / 0.82));
  const bloomOpacity = useTransform(burst, (b) => (b >= 1 ? 0 : b < 0.3 ? easeOut(b / 0.3) : 1 - (b - 0.3) / 0.7));
  const pulseScale = useTransform(burst, (b) => 1 + 1.3 * easeOut((b - 0.2) / 0.6));
  const pulseOpacity = useTransform(burst, (b) => {
    const q = (b - 0.2) / 0.6;
    if (q <= 0 || q >= 1) return 0;
    return q < 0.12 ? (q / 0.12) * 0.8 : 0.8 * (1 - (q - 0.12) / 0.88);
  });

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const ro = new ResizeObserver(() => setBoxW(box.clientWidth));
    ro.observe(box);
    return () => ro.disconnect();
  }, []);

  /* Webfonts change the width of the dots: measure again when they arrive. */
  useEffect(() => {
    const fonts = document.fonts;
    if (!fonts) return;
    let live = true;
    const bump = () => { if (live) setFontTick((t) => t + 1); };
    fonts.ready.then(bump).catch(() => { /* no font set */ });
    fonts.addEventListener('loadingdone', bump);
    return () => { live = false; fonts.removeEventListener('loadingdone', bump); };
  }, []);

  /* Where the text ends and where the slot is. A resize or a late font moves
     them at once, a key moves the vial on its spring. */
  useLayoutEffect(() => {
    const box = boxRef.current;
    const input = inputRef.current;
    if (!box || !input) return;
    const cs = getComputedStyle(input);
    const padL = parseFloat(cs.paddingLeft) || 0;
    const padR = parseFloat(cs.paddingRight) || 0;
    const w = box.clientWidth;
    const slotX = w - padR + SLOT_GAP;
    let textW = 0;
    if (len > 0) textW = shown ? measureShown(value, cs) : (mirrorRef.current?.offsetWidth ?? 0);
    /* Empty with a placeholder: the vial leads and the placeholder is indented past it. */
    const lead = len === 0 && placeholder ? 0 : GAP;
    const endX = Math.min(padL + textW + lead - ((TOKEN - VIAL) / 2) * (parseFloat(getComputedStyle(document.documentElement).fontSize) / 16), slotX);
    const key = `${w}|${fontTick}`;
    const instant = reduce || layoutKey.current !== key;
    layoutKey.current = key;
    slot.set(slotX);
    if (instant) { textEnd.jump(endX); level.jump(fill); } else { textEnd.set(endX); level.set(fill); }
  }, [textEnd, slot, level, fill, len, value, shown, placeholder, boxW, fontTick, reduce]);

  /* A change of face. Never animated on first paint. With reduced motion the
     token changes place at once and fades in. */
  useLayoutEffect(() => {
    const before = prevFace.current;
    prevFace.current = face;
    if (before === face) return;
    const to = face === 'gauge' ? 0 : 1;
    const which = face === 'fail' ? 0 : 1;
    if (before === null || reduce) {
      morph.jump(to);
      if (face !== 'gauge') kind.jump(which);
      if (before === null) return;
      const fade = animate(tokenFade, [0, 1], { duration: 0.15, ease: 'linear' });
      return () => { fade.stop(); tokenFade.jump(1); };
    }
    if (face !== 'gauge') {
      /* still a vial: pick the badge outright. Already a badge: cross-fade to the other one. */
      if (morph.get() < 0.08) kind.jump(which);
      else kind.set(which);
    }
    morph.set(to);
    if (face !== 'ok') return;
    burst.jump(0);
    const run = animate(burst, 1, { duration: durToken('--dur-4', 420) * 1.6, ease: 'linear' });
    return () => { run.stop(); burst.jump(1); };
  }, [face, reduce, morph, kind, burst, tokenFade]);

  /* Switching between dots and text can move the caret: put it back. */
  useLayoutEffect(() => {
    const input = inputRef.current;
    const at = caret.current;
    caret.current = null;
    if (!input || !at || document.activeElement !== input) return;
    try { input.setSelectionRange(at[0], at[1]); } catch { /* not selectable */ }
  }, [shown]);

  function onRootFocus() { setFocused(true); }
  function onRootBlur(e: FocusEvent<HTMLDivElement>) {
    if (rootRef.current?.contains(e.relatedTarget)) return;
    setFocused(false);
    if (len > 0) setTouched(true);
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
    if (!met) {
      setNudged(true);
      if (!reduce) animate(shake, [0, -6, 6, -4, 4, 0], { duration: durToken('--dur-3', 320), ease: 'easeOut' });
    }
    onEnter?.();
  }

  function toggle() {
    const input = inputRef.current;
    if (input && document.activeElement === input) {
      caret.current = [input.selectionStart ?? len, input.selectionEnd ?? len];
    }
    setShown((s) => !s);
  }
  /* A pointer press on the control must not take focus from the input. */
  function keepFocus(e: MouseEvent<HTMLButtonElement>) { e.preventDefault(); }

  const tone = face === 'gauge' ? 'idle' : face;
  const status = met
    ? `Minimum met. ${min} of ${min} characters.`
    : `${len} of ${min} characters.${failed ? ` Too short. ${min - len} more needed.` : ''}`;

  const cls = [
    'fx-passwordfield',
    `is-${face}`,
    shown ? 'is-shown' : 'is-masked',
    showToggle ? 'has-toggle' : '',
    placeholder ? 'has-placeholder' : '',
    disabled ? 'is-disabled' : '',
    className,
  ].filter(Boolean).join(' ');

  return (
    <div ref={rootRef} className={cls} onFocus={onRootFocus} onBlur={onRootBlur}>
      <div className="fx-passwordfield-head">
        {label ? <label className="fx-passwordfield-label" htmlFor={inputId}>{label}</label> : <span />}
        <Counter count={Math.min(len, min)} min={min} tone={tone} reduce={reduce} />
      </div>

      <motion.div ref={boxRef} className="fx-passwordfield-box" style={{ x: shake }}>
        <span className="fx-passwordfield-clip" aria-hidden="true">
          <motion.span className="fx-passwordfield-sweep" style={{ x: sweepX, opacity: sweepOpacity }} />
        </span>

        <input
          ref={inputRef}
          id={inputId}
          className="fx-passwordfield-input"
          type={shown ? 'text' : 'password'}
          name={name}
          value={value}
          placeholder={placeholder}
          autoComplete={autoComplete}
          autoFocus={autoFocus}
          disabled={disabled}
          minLength={min}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          aria-label={label ? undefined : (placeholder ?? 'Password')}
          aria-describedby={statusId}
          aria-invalid={failed || undefined}
          onChange={(e) => { setNudged(false); onChange(e.target.value); }}
          onKeyDown={onKeyDown}
        />

        <motion.span className="fx-passwordfield-bloom" aria-hidden="true" style={{ opacity: bloomOpacity }} />
        <span className="fx-passwordfield-lit" aria-hidden="true" />
        <span className="fx-passwordfield-bad" aria-hidden="true" />

        {/* Same type and the same masking as the input, so its width is the width of the dots.
            It holds one filler letter per character, never the password itself. */}
        <span ref={mirrorRef} className="fx-passwordfield-mirror" aria-hidden="true">{'x'.repeat(shown ? 0 : len)}</span>

        <motion.span className="fx-passwordfield-token" aria-hidden="true" style={{ x, opacity: tokenFade }}>
          <motion.span className="fx-passwordfield-pulse" style={{ scale: pulseScale, opacity: pulseOpacity }} />
          <motion.span className="fx-passwordfield-vial" style={{ scaleX: vialScaleX, scaleY: vialScaleY, opacity: vialOpacity }}>
            <motion.span className="fx-passwordfield-fill" style={{ y: levelY }} />
          </motion.span>
          <motion.span className="fx-passwordfield-badge is-fail" style={{ scaleX: badgeScaleX, scaleY: badgeScaleY, opacity: failOpacity }}>
            <motion.svg viewBox="0 0 16 16" style={{ rotate: markRotate, scale: markScale }}>
              <path d="M4.6 4.6l6.8 6.8M11.4 4.6l-6.8 6.8" />
            </motion.svg>
          </motion.span>
          <motion.span className="fx-passwordfield-badge is-ok" style={{ scaleX: badgeScaleX, scaleY: badgeScaleY, opacity: okOpacity }}>
            <motion.svg viewBox="0 0 16 16" style={{ rotate: markRotate, scale: markScale }}>
              <path d="M3.9 8.4l2.7 2.7 5.5-5.9" />
            </motion.svg>
          </motion.span>
        </motion.span>

        {showToggle && (
          <button
            type="button"
            className="fx-passwordfield-toggle"
            aria-label="Show password"
            aria-pressed={shown}
            aria-controls={inputId}
            disabled={disabled}
            onMouseDown={keepFocus}
            onClick={toggle}
          >
            <span className="fx-passwordfield-roll" aria-hidden="true">
              <span className={shown ? 'is-up' : ''}>Show</span>
              <span className={shown ? '' : 'is-down'}>Hide</span>
            </span>
          </button>
        )}
      </motion.div>

      <span id={statusId} className="fx-passwordfield-sr" role="status" aria-live="polite">{status}</span>
    </div>
  );
}

export default PasswordField;
