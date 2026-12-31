import { SplitWords, RollBtn } from '../motion';
import { Model } from '../three/Model';
import { ARENA } from '../site';
import '../styles/home-featured.css';

/* The dare. The door is shut, and pulling at it only makes it rattle. */
export function Featured({ onHack }: { onHack: () => void }) {
  return (
    <section className="rob">
      <div className="rob-say">
        <SplitWords as="h2" preset="rise" text={ARENA ? 'Go on. Rob our vault.' : 'Go on. Rob your own vault.'} className="sec-title" />
        <p>{ARENA ? 'It holds real OKB, and we printed its bot key for everyone.' : 'Pretend the bot key leaked.'} Attack with it and watch the contract refuse. The first two tries are simulations, so they cost nothing.</p>
        <RollBtn variant="ghost" onClick={onHack}>Try the robbery</RollBtn>
      </div>
      <Model kind="vault" within=".rob" />
    </section>
  );
}
