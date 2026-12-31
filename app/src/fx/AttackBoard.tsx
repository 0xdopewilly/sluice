import { useLayoutEffect, useRef, useState } from 'react';
import type { Attack, Said } from '../attacks';
import '../styles/attack-board.css';

/* The attacks, one tile each. When the vault refuses one, a scribble crosses out its name and a stamp drops with the
   name the contract gave. The scribble is rebuilt from the Kites clip "To-do checklist with a scribble strike-through"
   by @azhassan_, the landing stamp from "Receipt printer splits the bill" by @UXRishi. */
const HAND = [0, 17, 10, 13, 20, 7, 31, 4, 35, 3, 33, 6, 29, 10, 24, 15, 18, 21, 19, 23, 21, 26, 38, 14, 52, 9, 60, 6, 64, 7, 63, 13, 62, 20, 56, 25, 59, 29, 63, 34, 82, 27, 99, 20];
/* The line is worked out for the real width of the name. Stretching one drawing makes browsers stop it half way. */
function Scribble() {
  const at = useRef<SVGSVGElement>(null), [d, setD] = useState('');
  useLayoutEffect(() => {
    const w = at.current!.parentElement!.offsetWidth / 100, p = HAND.map((v, i) => (i % 2 ? v * .8 : v * w).toFixed(1));
    setD(`M${p[0]} ${p[1]}` + Array.from({ length: (p.length - 2) / 6 }, (_, i) => `C${p.slice(2 + i * 6, 8 + i * 6).join(' ')}`).join(''));
  }, []);
  return <svg ref={at} aria-hidden="true">{d && <path d={d} pathLength={1} />}</svg>;
}

const GROUPS = [['bot', 'With the leaked bot key'], ['pq', 'With real post-quantum signatures, copied from X Layer']] as const;

export function AttackBoard({ list, said, busy, onTry }: { list: Attack[]; said: Record<string, Said>; busy: boolean; onTry: (a: Attack) => void }) {
  return (
    <div className="ab">
      {GROUPS.map(([by, title]) => { const part = list.filter((a) => a.by === by); return part.length > 0 && (
        <section key={by}>
          <h4>{title}</h4>
          <ul data-n={part.length}>{part.map((a, i) => <Tile key={a.id} a={a} said={said[a.id]} i={i + (by === 'pq' ? 1 : 0)} busy={busy} onTry={onTry} />)}</ul>
        </section>
      ); })}
    </div>
  );
}

function Tile({ a, said, i, busy, onTry }: { a: Attack; said?: Said; i: number; busy: boolean; onTry: (a: Attack) => void }) {
  const s = said?.state;
  return (
    <li className={s ? `is-${s}` : ''}>
      <button type="button" onClick={() => onTry(a)} disabled={busy} title={said?.text || undefined}>
        <span className="ab-name"><span>{s === 'no' && <Scribble />}{a.name}</span></span>
        <span className="ab-how">{a.how}</span>
        <span className="ab-end">
          {s === 'no' ? <span className="ab-stamp" style={{ '--tilt': `${[-4, 3, -2.5, 2, -3.5, 4][i % 6]}deg` } as React.CSSProperties}><b>Refused</b><i>{said?.by}</i></span>
            : <span className="ab-say">{s === 'run' ? 'Asking the vault' : s === 'through' ? 'It went through' : s === 'lost' ? 'No answer. Press again' : 'Try it'}</span>}
          {a.pq && <small>{a.pq}</small>}
        </span>
      </button>
    </li>
  );
}
