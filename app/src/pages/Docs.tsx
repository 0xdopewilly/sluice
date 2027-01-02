import { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { ARENA, BIG_POLICY, CANARY, FACTORY, POLICY, ML_DSA, SLH_DSA, go } from '../site';
import { BOT_SAMPLE } from '../console/botSample';
import { CopyButton } from '../fx/CopyButton';
import { ContractRows } from '../fx/ContractRows';
import '../styles/docs.css';

const SECTIONS = [
  ['overview', 'Overview'],
  ['quickstart', 'Quickstart'],
  ['keys', 'The three keys'],
  ['limits', 'Limits and the skim'],
  ['bot', 'Connect a bot'],
  ['pump', 'Coins from Pump.fun'],
  ['partners', 'Partners'],
  ['pq', 'Post-quantum signatures'],
  ['canary', 'The quantum canary'],
  ['security', 'Security model'],
  ['contracts', 'Contracts'],
] as const;

export function CodeBlock({ code, what }: { code: string; what: string }) {
  return (
    <div className="codeblock">
      <div className="codeblock-bar"><span>TypeScript with viem</span><CopyButton text={code} what={what} /></div>
      <pre tabIndex={0} aria-label={what}><code>{code}</code></pre>
    </div>
  );
}

/* One pill marks where you are. The hand can borrow it, and it goes back to
   the section being read. After the Kites clip "Docs sidebar with a liquid
   glass lens" by @edo_lunardi. */
function SideNav({ active }: { active: string }) {
  const [hover, setHover] = useState<string | null>(null);
  const calm = useReducedMotion();
  const at = hover ?? active;
  return (
    <nav className="docnav" aria-label="On this page" onMouseLeave={() => setHover(null)}>
      {SECTIONS.map(([id, label]) => (
        <a key={id} href="#/docs" aria-current={active === id ? 'true' : undefined} onMouseEnter={() => setHover(id)}
          onClick={(e) => { e.preventDefault(); document.getElementById(id)?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth' }); }}>
          {at === id && <motion.i layoutId="docnav-pill" transition={calm ? { duration: 0 } : { type: 'spring', stiffness: 380, damping: 30 }} style={{ borderRadius: 12 }} />}
          <span>{label}</span>
        </a>
      ))}
    </nav>
  );
}

export function DocsPage() {
  const [active, setActive] = useState<string>('overview');
  useEffect(() => {
    let raf = 0;
    const read = () => {
      raf = 0;
      if (innerHeight + scrollY >= document.getElementById('contracts')!.getBoundingClientRect().bottom + scrollY) { setActive('contracts'); return; }
      let now: string = SECTIONS[0][0];
      for (const [id] of SECTIONS) if (document.getElementById(id)!.getBoundingClientRect().top < innerHeight * 0.35) now = id;
      setActive(now);
    };
    const on = () => { raf ||= requestAnimationFrame(read); };
    addEventListener('scroll', on, { passive: true });
    return () => { removeEventListener('scroll', on); cancelAnimationFrame(raf); };
  }, []);
  return (
    <>
      <div className="docs">
        <SideNav active={active} />
        <article className="docbody">
          <section id="overview">
            <h2>Overview</h2>
            <p>Sluice is a vault for people who let a bot trade for them. The bot gets a key with hard limits. Each time it sells, a cut of the money moves into a cold chamber, and that cut only moves one way.</p>
            <p>If the bot key leaks, the thief can trade the tokens you listed, at prices inside the range you signed, until you kill the session or it ends. They cannot reach the cold chamber, because it opens only with a post-quantum signature made from your Recovery Card.</p>
            <p>Sluice runs on X Layer mainnet, chain 196. A small contract, the session policy, checks the limits each time a session starts. It has no owner and costs nothing to ask.</p>
          </section>
          <section id="quickstart">
            <h2>Quickstart</h2>
            <p>This is the short version. <a href="#/guide/own">How to use</a> walks you through it button by button.</p>
            <ol>
              <li>Add X Layer to your wallet. The chain id is 196 and the RPC is <code>https://rpc.xlayer.tech</code>.</li>
              <li>Open the <a href="#/app" onClick={(e) => { e.preventDefault(); go('/app'); }}>console</a> and connect.</li>
              <li>Pick a password and make the keys. Your browser makes both of them.</li>
              <li>The Recovery Card saves itself as a file. Load it back once. The vault does not deploy until you do, because nothing else can open the cold chamber.</li>
              <li>Create the vault.</li>
              <li>Press Start the bot. That one press registers a session with your limits and puts a little OKB on the hot side.</li>
            </ol>
          </section>
          <section id="keys">
            <h2>The three keys</h2>
            <h3>Hot</h3>
            <p>An ECDSA session key that signs trades. It holds no OKB, so there is nothing on it to steal. It cannot register itself, add a token, raise a limit or reach the cold chamber.</p>
            <h3>Warm</h3>
            <p>An ML-DSA-65 key that registers sessions, kills them, and takes back the hot side after a leak. It is stored in your browser, encrypted with your password. It cannot move cold funds.</p>
            <h3>Cold</h3>
            <p>An SLH-DSA-SHA2-128s key on your Recovery Card. It opens the cold chamber, and it can replace the warm key, which also brings a killed vault back. Your browser makes it once and wipes it when the vault goes live. After that it exists only on your card. You load it again to sweep or to replace the warm key.</p>
            <h3>Handing the warm key over</h3>
            <p>The warm key does not have to live in this browser. When a wallet can sign with ML-DSA-65 for apps, one signature from your Recovery Card makes it the warm key. You keep the same vault, and no cold funds move. Its sessions end, so you register them again.</p>
          </section>
          <section id="limits">
            <h2>Limits and the skim</h2>
            <p>You sign these for each session, and the vault checks them on every trade:</p>
            <ul>
              <li>Which tokens the bot may trade. Any other token is refused.</li>
              <li>A price range for each token. The bot cannot sell below the bottom or buy above the top.</li>
              <li>The most it may spend in one buy, and in one day. The day resets at midnight UTC.</li>
              <li>When the session ends. Seven days is the longest the vault accepts.</li>
            </ul>
            <p>The price range works both ways. If a token falls below the bottom, your bot cannot sell it until you register again with a new range.</p>
            <p>You set two more when you deploy: how much may stay on the hot side, and what share of each sale moves to the cold chamber. These cannot be changed later.</p>
            <h3>Two sizes</h3>
            <p>You pick how much a bot may ever be allowed to spend in a day: up to 2 OKB, or up to 200 OKB. Each session you sign has to fit under that. It is fixed when the vault is made.</p>
            <h3>Who checks the daily limit</h3>
            <p>The vault checks it on every trade. When a session starts, the session policy checks it too, and a session over the limit is refused before it exists. Vaults made before the evening of Jan 1 2027 (UTC) use an older policy that also asks Fusebox, an earlier project by the same builder. Each of those checks costs $0.001, which we prepay. We changed it because somebody could have used up that balance on purpose and blocked new sessions.</p>
            <h3>The fee</h3>
            <p>Sluice takes 0.25% of each sale, before the skim. That includes a sale that loses money. The rate is fixed in the contract and nobody can change it. Buying, deposits, withdrawals and opening the cold chamber are free.</p>
          </section>
          <section id="bot">
            <h2>Connect a bot</h2>
            <p>There is no package to install. The bot signs an order with the session key, and any funded account can send it. The vault checks who signed.</p>
            <CodeBlock code={BOT_SAMPLE} what="the bot sample" />
          </section>
          <section id="pump">
            <h2>Coins from Pump.fun</h2>
            <p>Pump.fun shows coins from X Layer, and people buy them there with the dollars in their Pump.fun account. Sluice is for the same coins when a bot does the trading.</p>
            <ul>
              <li>Copy the link of an X Layer coin on Pump.fun and paste it on the <a href="#/app">Launch page</a>. The bot can then trade it inside your limits.</li>
              <li>Each coin you trade here has a link back to its Pump.fun page.</li>
              <li>If you launched a coin, the <a href="#/partners">Partners page</a> makes a link that suggests it. You earn half of our fee from everyone who makes a vault through that link.</li>
            </ul>
            <p>The trade itself goes to the coin's WOKB pool on X Layer, not through Pump.fun. A coin with no WOKB pool on the exchange our vaults use cannot be traded, and coins on Solana cannot either. Pump.fun does not run Sluice and has not checked it.</p>
          </section>
          <section id="partners">
            <h2>Partners</h2>
            <p>An app or a bot that brings a trader earns half of the fee from that trader's vault, for as long as the vault exists. There is nothing to sign up for. Put your address in the link, or pass it as the last argument of <code>createVault</code>.</p>
            <ul>
              <li>The trader pays 0.25% of each sale either way.</li>
              <li>Your half collects in a small contract of its own. Anyone can press pay, and it sends both halves out in WOKB.</li>
              <li>The shares are fixed. We cannot change them, and you cannot either.</li>
              <li>A partner holds no key. You cannot stop a vault, trade from it or see anything the chain does not already show.</li>
            </ul>
            <p>The <a href="#/partners">Partners page</a> makes the link and shows what you have earned.</p>
          </section>
          <section id="pq">
            <h2>Post-quantum signatures</h2>
            <p>X Layer has two post-quantum signature checks built in as precompiles. The vault uses both.</p>
            <ul>
              <li>The warm key uses ML-DSA-65, the lattice scheme in FIPS 204.</li>
              <li>The cold key uses SLH-DSA-SHA2-128s, the hash-based scheme in FIPS 205.</li>
            </ul>
            <p>Every signature covers the chain id, the vault address, the action, a counter and an end time. A signature for one action on one vault cannot be used again or used elsewhere, and this app gives each one five minutes.</p>
            <h3>When your wallet becomes post-quantum</h3>
            <p>A wallet on X Layer can switch off its old key and keep its address. On Jan 1 2027 we counted 157 wallets with the old key switched off in five hours. Most of the ones we looked at were brand new wallets. Your vault does not depend on your wallet's key. It never records which wallet made it, and any wallet can pay the gas for a signed action. So nothing in the vault has to move when you upgrade.</p>
          </section>
          <section id="canary">
            <h2>The quantum canary</h2>
            <p>The canary is a contract that shows the public key of a wallet nobody owns. The key was made from a fixed line of text by a public rule, so nobody picked it and nobody knows its private key. The only way to trip the canary is to work that private key out, which would mean the signatures wallets use today are broken.</p>
            <p>If it trips, every vault that watches it refuses bot trades and new sessions. The kill switch, the withdrawal and the Recovery Card still work, because they use post-quantum keys.</p>
            <ul>
              <li>It has no owner and no admin. We cannot trip it, and nobody can reset it.</li>
              <li>It holds a small OKB reward for whoever trips it first. Anyone can add to it.</li>
              <li>You can attack a vault on the <a href="#/rob">Rob page</a>. The free tries are simulations against the real contract.</li>
            </ul>
          </section>
          <section id="security">
            <h2>Security model</h2>
            <p>One rule matters most: nothing but the cold key can take money out of the cold chamber. A Foundry invariant test tries to break it with 65,536 random moves per run, and it holds.</p>
            <p>A leaked session key can still lose money on the hot side. A thief can buy at the top of your price range and sell at the bottom, over and over, up to the daily limit. That limit counts per bot key and starts again at midnight UTC. With the starting range of 10% either side, that loses at most 19% of the daily limit each day. A wider range risks more. They can also sell the listed tokens the vault already holds at the bottom of the range, so sign a new range after a price climbs. Keep the hot side small, and kill the session when something looks wrong.</p>
            <p>An earlier version of the vault had no token list and no price range, and our own tests emptied its hot side with a leaked key. Those two attacks are now tests that must fail.</p>
            <p>A stolen warm key can take the hot side and register new sessions. It cannot touch the cold chamber. If you lose the Recovery Card, nobody can open the chamber.</p>
            <p>The contracts have tests but no outside audit yet. Start with a small amount.</p>
          </section>
          <section id="contracts">
            <h2>Contracts</h2>
            <ContractRows rows={[
              { name: 'Vault factory', note: 'Verified on Sourcify', addr: FACTORY },
              { name: 'Session policy', note: 'Up to 2 OKB a day', addr: POLICY },
              { name: 'Large session policy', note: 'Up to 200 OKB a day', addr: BIG_POLICY },
              { name: 'Quantum canary', note: 'Freezes bots if it trips', addr: CANARY },
              ...(ARENA ? [{ name: 'Public vault', note: 'The one you can rob', addr: ARENA.vault }] : []),
              { name: 'Fusebox registry', note: 'Older vaults only. Takes the fee for each check', addr: '0x852a278322667BB86A2665a38CbC5Bfd551B20d7' },
              { name: 'Circuit processor', note: 'Older vaults only. Runs the daily limit circuit', addr: '0x57F319CF056F72F48cF1dbb670F2A3DB007Aa355' },
              { name: 'ML-DSA-65 check', note: 'X Layer precompile', addr: ML_DSA, scan: false },
              { name: 'SLH-DSA check', note: 'X Layer precompile', addr: SLH_DSA, scan: false },
            ]} />
          </section>
        </article>
      </div>
    </>
  );
}
