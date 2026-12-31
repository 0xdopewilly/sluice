import { useState } from 'react';
import { SplitWords } from '../motion';
import '../styles/home-faq.css';

const FAQS = [
  { q: 'What happens if my bot key leaks?', a: 'The thief can only trade the tokens you listed, at prices inside the range you signed, until you kill the session or it ends by itself. They can still make bad trades inside that range, so keep the hot side small. The savings need the Recovery Card, so they stay where they are.' },
  { q: 'Does it work with coins from Pump.fun?', a: 'Yes, with the X Layer coins it shows, when they have a pool on the exchange our vaults use. Paste the Pump.fun link on the Launch page and your bot can trade that coin inside your limits. Coins on Solana do not work here.' },
  { q: 'Can Sluice move my funds?', a: 'No. Your browser makes the keys, and you keep the Recovery Card. The contract only enforces the rules you set.' },
  { q: 'What if I lose the Recovery Card?', a: 'Then the cold chamber cannot be opened, by you or by anyone. That is why the vault only deploys after you prove you saved the card.' },
  { q: 'Why post-quantum?', a: 'Savings sit for a long time. The chamber opens with a hash-based signature, so it holds even against someone who can break the signatures wallets use today.' },
  { q: 'What does it cost?', a: 'Sluice takes 0.25% of each sale your bot makes, even one that loses money. Buying, deposits, withdrawals and opening the cold chamber are free. If an app brought you here, it gets half of that fee and you pay the same. You pay gas on X Layer. Starting a session also costs $0.001. That pays Fusebox, our earlier project, to check your daily limit on chain. We prepay it for you while the balance lasts.' },
];

export function Faq() {
  const [open, setOpen] = useState<number>(0);
  return (
    <section className="faq">
      <div className="sec-head">
        <SplitWords as="h2" preset="rise" text="Traders ask this first." className="sec-title" />
      </div>
      <div className="faq-list">
        {FAQS.map((f, i) => (
          <div key={i} className={`faq-item ${open === i ? 'open' : ''}`}>
            <button className="faq-q" onClick={() => setOpen(open === i ? -1 : i)} aria-expanded={open === i}>
              <span>{f.q}</span>
              <span className="faq-plus" aria-hidden="true" />
            </button>
            <div className="faq-a"><p>{f.a}</p></div>
          </div>
        ))}
      </div>
    </section>
  );
}
