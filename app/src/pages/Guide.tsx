import { useState, type ReactNode } from 'react';
import { ARENA, go } from '../site';
import { RollBtn, useInView } from '../motion';
import { SlideTabs } from '../fx/SlideTabs';
import '../styles/guide.css';

/* How to use it, for someone who has never seen a vault. Two ways in: rob ours, or make your own.
   Each step names the button to press, drawn the way it looks on the screen, and what comes back.
   The line that runs through the steps is after the Kites clip "Subway route timeline that expands
   each step" by @proskuaaa. */
type Path = 'rob' | 'own';
type Step = { title: string; body: ReactNode; see?: string };
const PATHS = [['rob', 'Rob our vault'], ['own', 'Make your own']] as const;

/* A picture of a button. It is not one, so it cannot be pressed by mistake. */
const B = ({ children, main }: { children: string; main?: boolean }) => <b className={`gd-b ${main ? 'is-main' : ''}`}>{children}</b>;

const ROB: Step[] = [
  { title: 'Open the vault', body: <p>It is a real vault with real OKB in it. We printed its bot key on the page, so you hold exactly what a thief would hold.</p> },
  { title: 'Open the three locks', body: <p>Turn the dial until you find the biggest trade the guard lets through. Then pick the right order out of eight. Then work out who got paid. It is free, you need no wallet, and X Layer gives every answer. The first lock earns you a robber's card.</p>, see: 'You are standing in front of the money.' },
  { title: 'Go for the money', body: <p>Press <B main>Try all 10 ways to rob it</B>, or plan your own robbery. Six ways use the leaked bot key. Four reuse or change orders the owner really signed on X Layer. If the vault ever says yes, the savings are yours.</p>, see: '10 tries, 10 refusals.' },
  { title: 'Connect a wallet', body: <p>You need a few cents of OKB on X Layer to pay for gas. If your wallet asks to add X Layer, say yes. On a phone, open this site in the browser inside your wallet app.</p> },
  { title: 'Raid it for real', body: <p>Press <B>Raid it on chain</B>. Your wallet may warn you that it will fail. It is right. The vault refuses, and the refusal is written on chain for anyone to see.</p>, see: 'Refused on chain with OverPerTxCap. The cold chamber did not move.' },
  { title: 'Now trade fairly', body: <p>Press <B>Trade inside the limits</B> and confirm twice, once to buy and once to sell. It spends the vault's money, not yours. You pay the gas, which is less than a cent.</p>, see: 'Allowed, because it stayed inside the limits. The cold chamber grew.' },
];

const OWN: Step[] = [
  { title: 'Connect a wallet', body: <p>Keep a little OKB on X Layer in it. Ten cents covers the gas for everything here, and 0.002 OKB is enough for a first trade. Or press <B>Guide me step by step</B> on the Launch page, and it lights up each button for you.</p> },
  { title: 'Make your keys', body: <p>Open Launch, choose a password and press <B main>Generate keys</B>. The keys are made in your browser. The password is what lets you give a bot its limits, so remember it.</p> },
  { title: 'Save your Recovery Card', body: <p>Press <B main>Download the card</B>, then give the file back so the page can check it. Keep it offline and show it to nobody. It is the only thing that opens your savings, and we cannot make you another.</p> },
  { title: 'Create the vault', body: <p>Choose how much your bot may ever spend in a day: up to 2 OKB, or up to 200. Press <B main>Create the vault</B> and confirm once.</p>, see: 'Vault created' },
  { title: 'Set the limits', body: <p>Go to Trade. Choose how much the bot may spend, how far the price may move, and when its key stops working. Then press <B main>Register the session</B>. If it asks for your password first, type it.</p> },
  { title: 'Give it a little OKB', body: <p>Press <B>Fund the hot side</B>. This is the only money the bot can reach. It starts at 0.002 OKB, and every limit starts at its lowest.</p> },
  { title: 'Buy, then sell', body: <p>Press <B main>Buy</B>, then <B>Sell all and skim</B>. A cut of the sale drops into your savings, where the bot cannot follow. The trade itself can still lose money.</p> },
  { title: 'Take your money out', body: <p>Go to Defend whenever you like. <B>Withdraw all of the hot side</B> brings back what the bot was using. <B>Hold to sweep</B> opens the savings with your Recovery Card.</p> },
];

const STUCK: [string, ReactNode][] = [
  ['My wallet says I have no OKB', 'Your OKB has to be on X Layer. OKB on another network does not count. If yours is on an exchange, withdraw it and choose X Layer as the network.'],
  ['The real buttons are grey', 'Connect a wallet first. On a phone, open this site in the browser inside your wallet app.'],
  ['The public vault is used up for today', 'It lets visitors trade a small amount each day. It fills again at midnight UTC, and the free tries always work.'],
  ['I closed the page', 'Your vault is still there. Open this site again in the same browser. Then register a new session, because the bot key is forgotten when you close the tab.'],
  ['I am on a new phone or computer', 'Connect a wallet, go to Trade and press Open with my card. Your card finds its vault and makes a new key for that device. The old key stops, and your savings do not move.'],
  ['I have two vaults', 'Pick one from the list at the top of Trade or Defend. Each vault has its own key, so using the same password for both does not mix them up. Not sure which card is which? Press Open with my card, and it opens the vault that card belongs to.'],
  ['Can I log in with my card every day?', 'Please do not. The card opens your savings, so keep it offline. Your password is for every day, and it can never open the savings.'],
  ['I lost my Recovery Card', 'Then nobody can open those savings, and that includes us. Withdraw the hot side with your password and make a new vault.'],
  ['Is it safe to put real money in?', 'There is no paid audit yet. The contracts are public and tested. Start with an amount you can afford to lose.'],
];

function Stop({ step, n }: { step: Step; n: number }) {
  const { ref, inView } = useInView<HTMLLIElement>({ rootMargin: '0px 0px -38% 0px', threshold: 0 });
  return (
    <li ref={ref} className={inView ? 'is-on' : ''}>
      <span className="gd-n" aria-hidden="true">{n}</span>
      <div>
        <h3>{step.title}</h3>
        {step.body}
        {step.see && <p className="gd-see"><span>You will see</span> {step.see}</p>}
      </div>
    </li>
  );
}

export function GuidePage() {
  const [path, setPath] = useState<Path>(() => (location.hash.includes('/own') || !ARENA ? 'own' : 'rob'));
  const rob = path === 'rob';
  return (
    <div className="gd">
      <section className="gd-way">
        <div className="gd-side">
          <SlideTabs tabs={PATHS} value={path} onChange={setPath} label="What do you want to do" panel="gd-steps" />
          <p>{rob ? 'Start here. The first two steps are free and need no wallet.' : 'Your own vault, with a bot key that has hard limits. Your wallet asks you before anything is sent.'}</p>
          <RollBtn variant="primary" onClick={() => go(rob ? '/rob' : '/app')}>{rob ? 'Take me to the vault' : 'Start my vault'}</RollBtn>
        </div>
        <ol id="gd-steps" role="tabpanel" aria-labelledby={`tab-${path}`} key={path}>
          {(rob ? ROB : OWN).map((s, i) => <Stop key={s.title} step={s} n={i + 1} />)}
        </ol>
      </section>
      <section className="gd-stuck">
        <h2>If you get stuck</h2>
        <dl>{STUCK.map(([q, a]) => <div key={q}><dt>{q}</dt><dd>{a}</dd></div>)}</dl>
        <p>Building a bot? <a href="#/docs">The docs</a> have the code.</p>
      </section>
    </div>
  );
}
