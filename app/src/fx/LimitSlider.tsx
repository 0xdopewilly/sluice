import { useId, useState, type CSSProperties, type KeyboardEvent } from 'react';
import './LimitSlider.css';

/* LimitSlider. The whole row is the slider.
   After the Kites clip "Glassy slider controls with live values" by @mikkmartin:
   the label sits inside the track, a slab fills under it with a handle bar on
   its leading edge, and stepped values show their stops as dots.
   The slab is green only while the value is moving. Let go and it turns to
   chrome: the limit is set.

   Money sliders are not even: the first half of the track covers only the small
   amounts, so a slip of the hand cannot turn 0.01 into 1.

   A real range input does the work underneath, so arrows, Page Up, Home and
   End all behave. The figure on the right is a real field, for exact amounts
   and for anything past the end of the track. */

export type LimitSliderProps = {
  label: string;
  /** Kept as the text the user sees, so the caller parses exactly that. */
  value: string;
  onChange: (v: string) => void;
  min: number;
  max: number;
  step: number;
  unit: string;
  disabled?: boolean;
};

const FINE = 1000, BEND = 2.5;   // positions on the track, and how much room the small amounts get
const places = (step: number) => (String(step).split('.')[1] ?? '').length;

export function LimitSlider({ label, value, onChange, min, max, step, unit, disabled = false }: LimitSliderProps) {
  const id = useId();
  const [live, setLive] = useState(false);
  const n = Number(value);
  const known = value.trim() !== '' && Number.isFinite(n) && n >= 0;
  const count = Math.round((max - min) / step), bend = min > 0 && max / min >= 20 ? BEND : 1;
  const p = known ? Math.min(1, Math.max(0, (n - min) / (max - min))) ** (1 / bend) : 0;
  const stops = count <= 12 ? Array.from({ length: count - 1 }, (_, i) => (i + 1) / count) : [];
  const set = (v: number) => onChange(String(Number(Math.min(max, Math.max(min, v)).toFixed(places(step)))));
  const slide = (t: number) => set(min + Math.round(((max - min) * (t / FINE) ** bend) / step) * step);
  // Keys move by one real step, wherever the handle is.
  const keys = (e: KeyboardEvent) => {
    const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 10, PageDown: -10 }[e.key];
    if (by) { e.preventDefault(); set((known ? n : min) + by * step); }
    setLive(true);
  };
  const note = !known ? '' : n > max ? 'Above the slider' : n === min ? 'Lowest' : '';

  return (
    <div className={`fx-limit ${live ? 'is-live' : ''} ${known ? '' : 'is-bad'} ${disabled ? 'is-off' : ''}`.trim()} style={{ '--p': p } as CSSProperties}>
      <div className="fx-limit-track">
        <label className="fx-limit-label" htmlFor={id}>{label}</label>
        {stops.map((s) => <i key={s} className="fx-limit-stop" style={{ left: `${s * 100}%` }} aria-hidden="true" />)}
        <span className="fx-limit-slab" aria-hidden="true"><span className="fx-limit-label">{label}</span></span>
        <span className="fx-limit-bar" aria-hidden="true" />
        {note && <span className={`fx-limit-note ${n > max ? 'is-over' : ''}`} aria-hidden="true">{note}</span>}
        <input id={id} type="range" min={0} max={FINE} step={1} value={Math.round(p * FINE)} disabled={disabled}
          aria-valuetext={`${value} ${unit}${note ? `, ${note.toLowerCase()}` : ''}`}
          onChange={(e) => slide(Number(e.target.value))}
          onPointerDown={() => setLive(true)} onPointerUp={() => setLive(false)} onPointerCancel={() => setLive(false)}
          onKeyDown={keys} onKeyUp={() => setLive(false)} onBlur={() => setLive(false)} />
      </div>
      <span className="fx-limit-value">
        <input type="text" inputMode="decimal" value={value} disabled={disabled} aria-label={`${label}, exact amount in ${unit}`} aria-invalid={!known}
          onChange={(e) => onChange(e.target.value.replace(',', '.').replace(/[^\d.]/g, ''))} />
        <span className="fx-limit-unit">{unit}</span>
      </span>
    </div>
  );
}
