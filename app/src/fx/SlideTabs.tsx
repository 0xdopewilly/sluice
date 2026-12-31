import { motion, useReducedMotion } from 'motion/react';
import type { KeyboardEvent } from 'react';
import './SlideTabs.css';

/* SlideTabs. One stamped plate slides to the chosen tab, resizes to its label
   and lets a glint run round its rim when it lands.
   After the Kites clip "Glass switcher with light around its rim" by
   @RaminNasibov, in metal instead of glass. */
export function SlideTabs<T extends string>({ tabs, value, onChange, label, panel }: {
  tabs: readonly (readonly [T, string])[]; value: T; onChange: (t: T) => void; label: string; panel: string;
}) {
  const calm = useReducedMotion();
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = tabs.findIndex(([id]) => id === value);
    const to = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : -1;
    if (to < 0 || to >= tabs.length) return;
    e.preventDefault();
    onChange(tabs[to][0]);
    (e.currentTarget.children[to] as HTMLElement).focus();
  };
  return (
    <div className="fx-tabs" role="tablist" aria-label={label} onKeyDown={onKey}>
      {tabs.map(([id, text]) => (
        <button key={id} type="button" role="tab" id={`tab-${id}`} aria-controls={panel} aria-selected={id === value} tabIndex={id === value ? 0 : -1} onClick={() => onChange(id)}>
          {id === value && <motion.i className="fx-tabs-plate" layoutId="fx-tabs-plate" transition={calm ? { duration: 0 } : { type: 'spring', stiffness: 420, damping: 34 }} style={{ borderRadius: 999 }} />}
          <span>{text}</span>
        </button>
      ))}
    </div>
  );
}
