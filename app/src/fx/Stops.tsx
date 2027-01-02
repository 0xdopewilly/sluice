import { useId, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import './Stops.css';

/* A short list where one entry is open and the others say in one line where they stand.
   With `rail` it is a route: each stop is done, now or still ahead. Without it, it is a choice of things to do.
   After the Kites clips "Subway route timeline that expands each step" by @proskuaaa (the line between the stops) and
   "Inline dialog that opens in place" by @guerriero_se (the work opens where you pressed, and the rest stays in view). */
export type Stop = {
  id: string; title: string;
  /** One line under the title. */
  note?: ReactNode;
  /** The right end of the line: an amount, or the word for what a press does. */
  side?: ReactNode;
  done?: boolean;
  icon?: ReactNode;
  body: ReactNode;
};
const SPRING = { type: 'spring', stiffness: 260, damping: 30 } as const;
export const Tick = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5.5 12.5l4.2 4.2L18.5 8" /></svg>;

export function Stops({ list, open, onOpen, label, rail = false }: { list: Stop[]; open: string | null; onOpen: (id: string | null) => void; label: string; rail?: boolean }) {
  const calm = useReducedMotion() ?? false, uid = useId();
  return (
    <ol className={`st ${rail ? 'is-rail' : ''}`} aria-label={label}>
      {list.map((s, i) => {
        const on = s.id === open;
        return (
          <li key={s.id} className={`st-one ${on ? 'is-open' : ''} ${s.done ? 'is-done' : ''}`} data-stop={s.id}>
            <span className="st-dot" aria-hidden="true">{s.icon ?? (s.done && !on ? <Tick /> : i + 1)}</span>
            <h2 className="st-h">
              <button type="button" className="st-head" id={`${uid}${s.id}`} aria-expanded={on} aria-controls={on ? `${uid}${s.id}b` : undefined} onClick={() => onOpen(on ? null : s.id)}>
                <span className="st-words"><span className="st-title">{s.title}{s.done && <span className="vh">, done</span>}</span>{s.note && <span className="st-note">{s.note}</span>}</span>
                {s.side && <span className="st-side">{s.side}</span>}
                <svg className="st-way" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10l5 5 5-5" /></svg>
              </button>
            </h2>
            <AnimatePresence initial={false}>
              {on && (
                <motion.div key="b" className="st-fold" id={`${uid}${s.id}b`} role="region" aria-labelledby={`${uid}${s.id}`}
                  initial={calm ? { opacity: 0 } : { height: 0, opacity: 0 }} animate={calm ? { opacity: 1 } : { height: 'auto', opacity: 1 }}
                  exit={calm ? { opacity: 0, transition: { duration: 0 } } : { height: 0, opacity: 0 }} transition={SPRING}>
                  <div className="st-body">{s.body}</div>
                </motion.div>
              )}
            </AnimatePresence>
          </li>
        );
      })}
    </ol>
  );
}
