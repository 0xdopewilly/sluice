import { SplitWords, Rise } from '../motion';
import { Model } from '../three/Model';
import '../styles/home-services.css';

/* The four working parts, as 3D models. The green piece is live money, the
   metal is what holds it. After the Kites clip "Insight cards with tiny 3D
   scenes" by @kaolti; the models are ours. */
const PARTS = [
  { g: 'gate', k: 'Session firewall', d: 'Your bot trades the tokens you list, at prices you signed. Anything else is refused.' },
  { g: 'ratchet', k: 'One-way savings', d: 'A cut of every sale moves to savings. The bot can never take it back.' },
  { g: 'chamber', k: 'Cold chamber', d: 'Savings sit behind a key your bot never sees.' },
  { g: 'lattice', k: 'Post-quantum keys', d: 'Signatures built to outlast quantum computers, checked by X Layer itself.' },
] as const;

export function Services() {
  return (
    <section className="services">
      <div className="sec-head">
        <SplitWords as="h2" preset="rise" text="Four parts between a leaked key and your savings." className="sec-title" />
      </div>
      <div className="svc-grid">
        {PARTS.map((s, i) => (
          <Rise key={s.g} className="svc" delay={i * 70}>
            <Model kind={s.g} within=".svc" />
            <h3>{s.k}</h3>
            <p>{s.d}</p>
          </Rise>
        ))}
      </div>
    </section>
  );
}
