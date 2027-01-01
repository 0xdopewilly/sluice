import { ChromeObject } from '../hero';
import { RollBtn } from '../motion';
import { ARENA } from '../site';
import '../styles/home-hero.css';

/* One title, one object, one sentence, two buttons. Nothing else. The green
   drop sinks into the metal and does not come back: that is the product. */
export function Hero({ onLaunch, onHack }: { onLaunch: () => void; onHack: () => void }) {
  return (
    <header className="hero">
      <div className="hero-art"><ChromeObject cx={0.54} cy={0.47} scale={0.74} mask={false} drop /></div>
      <div className="hero-body">
        <h1 className="mega">
          <span className="line">Leak the key.</span>
          <span className="line accent">Keep your savings.</span>
        </h1>
        <p className="lede">Give a trading bot a key with hard limits. A cut of every sale drops into a post-quantum vault the bot can never open.</p>
        <div className="cta">
          <RollBtn variant="primary" onClick={onLaunch}>Launch the firewall</RollBtn>
          <RollBtn variant="ghost" onClick={onHack}>{ARENA ? 'Rob our vault' : 'Rob your own vault'}</RollBtn>
        </div>
      </div>
    </header>
  );
}
