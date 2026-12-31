import { useId, useState, type CSSProperties } from 'react';
import './LimitSlider.css';

/* LimitSlider. The whole row is the slider.
   After the Kites clip "Glassy slider controls with live values" by @mikkmartin:
   the label sits inside the track, a slab fills under it with a handle bar on
   its leading edge, and stepped values show their stops as dots.
   The slab is green only while the value is moving. Let go and it turns to
   chrome: the limit is set.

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

const places = (step: number) => (String(step).split('.')[1] ?? '').length;

export function LimitSlider({ label, value, onChange, min, max, step, unit, disabled = false }: LimitSliderProps) {
  const id = useId();
  const [live, setLive] = useState(false);
  const n = Number(value);
  const known = value.trim() !== '' && Number.isFinite(n) && n >= 0;
  const p = known ? Math.min(1, Math.max(0, (n - min) / (max - min))) : 0;
  const count = Math.round((max - min) / step);
  const stops = count <= 12 ? Array.from({ length: count - 1 }, (_, i) => (i + 1) / count) : [];
  const set = (v: number) => onChange(String(Number(v.toFixed(places(step)))));

  return (
    <div className={`fx-limit ${live ? 'is-live' : ''} ${known ? '' : 'is-bad'} ${disabled ? 'is-off' : ''}`.trim()} style={{ '--p': p } as CSSProperties}>
      <div className="fx-limit-track">
        <label className="fx-limit-label" htmlFor={id}>{label}</label>
        {stops.map((s) => <i key={s} className="fx-limit-stop" style={{ left: `${s * 100}%` }} aria-hidden="true" />)}
        <span className="fx-limit-slab" aria-hidden="true"><span className="fx-limit-label">{label}</span></span>
        <span className="fx-limit-bar" aria-hidden="true" />
        <input id={id} type="range" min={min} max={max} step={step} value={known ? Math.min(max, Math.max(min, n)) : min} disabled={disabled}
          aria-valuetext={`${value} ${unit}`}
          onChange={(e) => set(Number(e.target.value))}
          onPointerDown={() => setLive(true)} onPointerUp={() => setLive(false)} onPointerCancel={() => setLive(false)}
          onKeyDown={() => setLive(true)} onKeyUp={() => setLive(false)} onBlur={() => setLive(false)} />
      </div>
      <span className="fx-limit-value">
        <input type="text" inputMode="decimal" value={value} disabled={disabled} aria-label={`${label}, exact amount in ${unit}`} aria-invalid={!known}
          onChange={(e) => onChange(e.target.value.replace(',', '.').replace(/[^\d.]/g, ''))} />
        <span className="fx-limit-unit">{unit}</span>
      </span>
    </div>
  );
}
