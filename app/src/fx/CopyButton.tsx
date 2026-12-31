import { useEffect, useRef, useState } from 'react';
import './CopyButton.css';

/* CopyButton. Only the letters that change move: Copy becomes Copied, and a
   small badge in the corner carries the answer.
   After the Kites clip "Save button that morphs through saving to saved" by
   @dev_ya. If the browser refuses the clipboard it says so. */
export function CopyButton({ text, what = 'it', className = '' }: { text: string; what?: string; className?: string }) {
  const [state, setState] = useState<'idle' | 'done' | 'no'>('idle');
  const back = useRef(0);
  useEffect(() => () => clearTimeout(back.current), []);
  const copy = async () => {
    let next: 'done' | 'no' = 'done';
    try { await navigator.clipboard.writeText(text); } catch { next = 'no'; }
    setState(next);
    clearTimeout(back.current);
    back.current = window.setTimeout(() => setState('idle'), 1600);
  };
  return (
    <button type="button" className={`fx-copy is-${state} ${className}`} onClick={copy}>
      <span aria-hidden="true" className="fx-copy-word">Cop<span className="fx-copy-tail"><i>y</i><i>ied</i></span></span>
      <span aria-hidden="true" className="fx-copy-badge">
        <svg viewBox="0 0 16 16"><path className="yes" d="M4 8.4l2.6 2.6L12 5.4" /><path className="nope" d="M5 5l6 6M11 5l-6 6" /></svg>
      </span>
      <span className="vh" aria-live="polite">{state === 'done' ? 'Copied' : state === 'no' ? `Could not copy ${what}` : `Copy ${what}`}</span>
    </button>
  );
}
