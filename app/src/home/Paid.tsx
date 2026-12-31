import { SplitWords, RollBtn } from '../motion';
import { Model } from '../three/Model';
import { BOUNTY, go } from '../site';
import '../styles/home-paid.css';

/* The bounty, on the home page while it is open. The coin says what you get, the words say what you do for it. */
export function Paid() {
  return (
    <section className="paid">
      <Model kind="coin" within=".paid" />
      <div>
        <SplitWords as="h2" preset="rise" text={`Try to break it. Win $${BOUNTY.prize}.`} className="sec-title" />
        <p>Make a vault, let a bot trade in it, then tell us what is wrong with it. The {BOUNTY.winners} most useful reports get {BOUNTY.prize} USDT0 each, paid on X Layer. We light up every button you need to press.</p>
        <RollBtn variant="primary" onClick={() => go('/bounty')}>See the bounty</RollBtn>
        <p className="paid-by">Start by {BOUNTY.startBy}. Reports close on {BOUNTY.closes}.</p>
      </div>
    </section>
  );
}
