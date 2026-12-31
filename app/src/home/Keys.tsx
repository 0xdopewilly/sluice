import { SplitWords } from '../motion';
import { Model } from '../three/Model';
import type { Bow } from '../three/models';
import '../styles/home-keys.css';

/* Three keys, in metal. Every tooth is one power: a tall green tooth is
   something the key can do, a stub is something it cannot. After the Kites
   clip "One-time code that turns into a 3D key" by @seanaiux. */
const POWERS = ['Trade inside the limits', 'Start and kill sessions', 'Take back the hot side', 'Open the cold chamber', 'Replace the warm key'];
const KEYS: { k: string; bow: Bow; can: number[]; d: string }[] = [
  { k: 'Hot', bow: 'ring', can: [1, 0, 0, 0, 0], d: 'Lives with your bot. If it leaks, the thief can trade the hot side, but never reach your savings.' },
  { k: 'Warm', bow: 'hex', can: [0, 1, 1, 0, 0], d: 'Stays in your browser. It starts bots and stops them, and cannot touch savings.' },
  { k: 'Cold', bow: 'plate', can: [0, 0, 1, 1, 1], d: 'Lives on your Recovery Card. It is the only one that opens the chamber.' },
];

export function KeyJourney() {
  return (
    <section className="kj">
      <div className="sec-head">
        <SplitWords as="h2" preset="rise" text="Three keys. Only one opens the savings." className="sec-title" />
        <p>Each green tooth is something that key can do.</p>
      </div>
      <div className="kj-grid">
        {KEYS.map((s) => (
          <article key={s.k} className="kj-col">
            <Model kind={{ bow: s.bow, can: s.can }} within=".kj-col" />
            <h3>{s.k}</h3>
            <p>{s.d}</p>
            <ul className="vh">{POWERS.map((p, i) => <li key={p}>{s.can[i] ? 'Can: ' : 'Cannot: '}{p}</li>)}</ul>
          </article>
        ))}
      </div>
    </section>
  );
}
