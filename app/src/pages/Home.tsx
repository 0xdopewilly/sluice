import { Hero } from '../home/Hero';
import { Paid } from '../home/Paid';
import { BOUNTY, BOUNTY_SHOWN } from '../site';
import { Services } from '../home/Services';
import { Ratchet } from '../home/Ratchet';
import { KeyJourney } from '../home/Keys';
import { Featured } from '../home/Featured';
import { Faq } from '../home/Faq';
import { CtaBand } from '../home/Cta';

/* The home page is only the order of its sections. Each section lives in src/home. */
export function HomePage({ onLaunch, onHack }: { onLaunch: () => void; onHack: () => void }) {
  return (
    <>
      <Hero onLaunch={onLaunch} onHack={onHack} />
      {BOUNTY_SHOWN && Date.now() < BOUNTY.reportsEnd && <Paid />}
      <Services />
      <Ratchet />
      <KeyJourney />
      <Featured onHack={onHack} />
      <Faq />
      <CtaBand onLaunch={onLaunch} />
    </>
  );
}
