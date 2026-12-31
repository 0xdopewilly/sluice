import { SplitWords, Rise, RollBtn } from '../motion';
import { go } from '../site';
import '../styles/home-cta.css';

export function CtaBand({ onLaunch }: { onLaunch: () => void }) {
  return (
    <section className="ctaband">
      <Rise>
        <SplitWords as="h2" preset="rise" text="Make a vault. Keep what it earns." className="cta-title" />
        <p>It runs on X Layer mainnet. The keys are made in your browser and stay with you.</p>
        <div className="cta">
          <RollBtn variant="primary" onClick={onLaunch}>Launch the firewall</RollBtn>
          <RollBtn variant="ghost" onClick={() => go('/docs')}>Read the docs</RollBtn>
        </div>
      </Rise>
    </section>
  );
}
