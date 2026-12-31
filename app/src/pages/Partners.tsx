import { useEffect, useState } from 'react';
import { Scan } from '../fx/Scan';
import { type Address, formatEther, getAddress, isAddress } from 'viem';
import { ADDR, explorerAddr, factoryAbi, policyAbi, pub, splitAbi } from '../chain';
import { send } from '../actions';
import { refLink, sayErr } from '../site';
import { readCoin } from '../pump';
import { island } from '../console/tx';
import { NumberFlow } from '../ui';
import { Rise, SplitWords } from '../motion';
import { CopyButton } from '../fx/CopyButton';
import { LimitSlider } from '../fx/LimitSlider';
import { CodeBlock } from './Docs';
import type { PartnerProps } from './load';
import '../styles/partners.css';

const FEE = 0.0025, SHARE = 0.5;   // the same two numbers the contract was deployed with
const usd = (n: number) => '$' + Math.round(n).toLocaleString('en');
const okb = (v: bigint) => Number(formatEther(v)).toLocaleString('en', { maximumSignificantDigits: 4, maximumFractionDigits: 18 });

const CREATE = `// A piece of your app, not a full program. The contract's abi is on Sourcify.
// Your app makes the vault for the trader. The last argument is you.
await wallet.writeContract({
  address: '${ADDR.factory}', abi, functionName: 'createVault',
  args: [
    '${ADDR.policy}',   // the session policy
    parseEther('0.5'),       // the most that stays on the hot side
    2000n,                   // 20% of each sale goes to savings
    '${ADDR.mainnetCanary}',   // the quantum canary
    warmKeyHash, coldKey,    // made on the trader's device, never on yours
    '0xYourAddress',         // earns half of the fee, for good
  ],
})`;

type Totals = { fees: bigint; vaults: bigint; partners: bigint; sessions: bigint; perSession: bigint };
type Mine = { split: Address | null; vaults: number; earned: bigint; waiting: bigint };

function useTotals(beat: number) {
  const [t, setT] = useState<Totals | 'none' | null>(null);
  useEffect(() => {
    let on = true;
    (async () => {
      const at = { address: ADDR.factory, abi: factoryAbi } as const;
      const policies = [ADDR.policy, ADDR.bigPolicy] as const;
      // A hundred partners at a time, so the call never outgrows what a node allows. The first hundred need no count.
      const fees100 = (from: bigint) => pub.readContract({ ...at, functionName: 'feesReceived', args: [from, from + 100n] });
      const [splits, first, vaults, perSession, ...left] = await Promise.all([
        pub.readContract({ ...at, functionName: 'splitCount' }),
        fees100(0n),
        pub.readContract({ ...at, functionName: 'vaultCount' }),
        pub.readContract({ address: ADDR.policy, abi: policyAbi, functionName: 'feePerRegistration' }),
        ...policies.map((address) => pub.readContract({ address, abi: policyAbi, functionName: 'sponsoredBalance' })),
      ]);
      const more = await Promise.all(Array.from({ length: Math.max(0, Math.ceil(Number(splits) / 100) - 1) }, (_, i) => fees100(BigInt(i + 1) * 100n)));
      if (on) setT({ fees: more.reduce((a, b) => a + b, first), vaults, partners: splits - 1n, perSession, sessions: perSession ? left.reduce((a, b) => a + b, 0n) / perSession : 0n });
    })().catch(() => on && setT('none'));
    return () => { on = false; };
  }, [beat]);
  return t;
}

function useMine(who: Address | null, beat: number) {
  const [m, setM] = useState<Mine | null>(null);
  useEffect(() => {
    let on = true; setM(null);
    if (!who) return;
    (async () => {
      const at = { address: ADDR.factory, abi: factoryAbi } as const;
      const [split, vaults] = await Promise.all([pub.readContract({ ...at, functionName: 'splitOf', args: [who] }), pub.readContract({ ...at, functionName: 'broughtBy', args: [who] })]);
      if (/^0x0+$/.test(split)) return on && setM({ split: null, vaults: 0, earned: 0n, waiting: 0n });
      const [received, paid] = await Promise.all([pub.readContract({ address: split, abi: splitAbi, functionName: 'received' }), pub.readContract({ address: split, abi: splitAbi, functionName: 'totalPaid' })]);
      if (on) setM({ split, vaults: vaults.length, earned: received / 2n, waiting: (received - paid) / 2n });
    })().catch(() => {});
    return () => { on = false; };
  }, [who, beat]);
  return m;
}

/* For the apps that bring traders: what they would earn, their link, and why
   not holding keys is worth something to them. */
export function PartnersPage({ wallet, account }: PartnerProps) {
  const [sales, setSales] = useState('1000000');
  const [typed, setTyped] = useState('');
  const [coinRaw, setCoinRaw] = useState('');
  const [beat, setBeat] = useState(0);
  const [busy, setBusy] = useState(false);
  const who = typed.trim() ? (isAddress(typed.trim(), { strict: false }) ? getAddress(typed.trim()) : null) : account;
  const coin = coinRaw.trim() ? readCoin(coinRaw) : null, link = who ? refLink(who, coin && typeof coin === 'object' ? coin.coin : undefined) : '';
  const mine = useMine(who, beat);
  const totals = useTotals(beat);
  const fee = (Number(sales) || 0) * FEE;

  async function pay() {
    if (!mine?.split) return;
    if (!wallet) return island.failed('No wallet connected', 'Connect any wallet to send the payout. It always goes to the partner.');
    setBusy(true); island.pending('Paying out', 'Half to the partner, half to Sluice.');
    try { const h = await send(wallet, mine.split, splitAbi, 'pay', []); island.mined('Paid out', h); setBeat((b) => b + 1); }
    catch (e) { island.failed('Not paid out', sayErr(e)); } finally { setBusy(false); }
  }

  return (
    <div className="pt">
      <section className="pt-calc" aria-label="What you would earn">
        <div className="pt-ask">
          <h2>What would you earn?</h2>
          <LimitSlider label="Sales a month" value={sales} onChange={setSales} min={0} max={5_000_000} step={50_000} unit="USD" />
          <p>Set what your traders sell in a month. The fee is 0.25% of sales. Buying is free. A trader who sells $1,000 pays $2.50, with you or without you.</p>
        </div>
        <div className="pt-split">
          <div className="is-you"><span>You</span><strong><NumberFlow value={usd(fee * SHARE)} /></strong><small>a month</small></div>
          <div><span>Sluice</span><strong><NumberFlow value={usd(fee * (1 - SHARE))} /></strong><small>a month</small></div>
        </div>
      </section>

      <section className="pt-link">
        <div>
          <SplitWords as="h2" preset="rise" text="Your link. No sign-up." className="sec-title" />
          <p>Anyone who makes a vault through it is yours for good. The contract pays you, so there is no invoice and nobody to chase.</p>
        </div>
        <div className="pt-box">
          <label>{account ? 'Paid to the wallet you connected, or to another address' : 'The address that gets paid'}
            <input spellCheck={false} placeholder={account ?? '0x…'} value={typed} aria-invalid={!!typed.trim() && !who} onChange={(e) => setTyped(e.target.value)} /></label>
          {typed.trim() && !who && <p className="cv-error" role="alert">That is not an address.</p>}
          <label>Launched a coin on X Layer? Paste its Pump.fun link and your link will suggest it
            <input spellCheck={false} placeholder="pump.fun/coin/0x…" value={coinRaw} aria-invalid={typeof coin === 'string'} onChange={(e) => setCoinRaw(e.target.value)} /></label>
          {typeof coin === 'string' && <p className="cv-error" role="alert">{coin}</p>}
          {who && <>
            <div className="pt-url"><code>{link}</code><CopyButton text={link} what="your partner link" /></div>
            {mine && <dl>
              <div><dt>Vaults you brought</dt><dd>{mine.vaults}</dd></div>
              <div><dt>Earned so far</dt><dd>{okb(mine.earned)} WOKB</dd></div>
              <div><dt>Waiting for you</dt><dd>{okb(mine.waiting)} WOKB</dd></div>
            </dl>}
            {mine?.split && mine.waiting > 0n && <button className="primary" onClick={pay} disabled={busy}>{busy ? 'Paying out' : 'Pay it out'}</button>}
          </>}
        </div>
      </section>

      <section className="pt-why">
        <SplitWords as="h2" preset="rise" text="Holding keys is the expensive part." className="sec-title" />
        <dl>
          <Rise><dt>94 seconds</dt><dd>In October 2026, $953,000 left 48 wallets tied to one trading bot. Bitquery says the wallets' own keys signed it. The bot's team disputes that, and promised to repay everyone. <a href="https://cointelegraph.com/news/bloom-bot-hackers-953k-faster-popcorn" target="_blank" rel="noreferrer">Cointelegraph</a></dd></Rise>
          <Rise delay={70}><dt>$3,000,000</dt><dd>In September 2024, attackers took this from 11 users of another bot. The team said it would repay them from its own treasury. <a href="https://cointelegraph.com/news/banana-gun-crypto-bot-refunds-3m" target="_blank" rel="noreferrer">Cointelegraph</a></dd></Rise>
          <Rise delay={140}><dt>Your version</dt><dd>Your server holds a key that can trade listed tokens inside signed limits, and nothing more. If it leaks, the savings stay shut. What a thief can lose for each trader is capped by the limits and price ranges that trader signed.</dd></Rise>
        </dl>
      </section>

      <section className="pt-live">
        <SplitWords as="h2" preset="rise" text="Our own numbers, live." className="sec-title" />
        <p>Read from the contract as this page opened. They are small because this is new. The public vault you can rob is older than this contract, so it is not counted here.</p>
        {totals === 'none' ? <p role="status">The partner contract could not be read. Try again in a minute.</p> : <dl>
          <div><dt>Fees collected</dt><dd>{totals ? `${okb(totals.fees)} WOKB` : '…'}</dd></div>
          <div><dt>Vaults</dt><dd>{totals ? String(totals.vaults) : '…'}</dd></div>
          <div><dt>Partners</dt><dd>{totals ? String(totals.partners) : '…'}</dd></div>
          <div><dt>What a new session costs us</dt><dd>{totals ? `$${Number(totals.perSession) / 1e6}` : '…'}</dd></div>
          <div><dt>Sales that pay for a session</dt><dd>{totals ? `$${(Number(totals.perSession) / 1e6 / FEE).toFixed(2)}, or $${(Number(totals.perSession) / 1e6 / FEE / (1 - SHARE)).toFixed(2)} with a partner` : '…'}</dd></div>
          <div><dt>Sessions already paid for</dt><dd>{totals ? String(totals.sessions) : '…'}</dd></div>
        </dl>}
        <p><Scan href={explorerAddr(ADDR.factory)}>See the contract</Scan></p>
      </section>

      <section className="pt-code">
        <SplitWords as="h2" preset="rise" text="Or build it in." className="sec-title" />
        <p>Make the vault from your own screen and pass your address last. Your bot then signs orders with its session key, as in the <a href="#/docs">docs</a>.</p>
        <CodeBlock code={CREATE} what="the partner sample" />
      </section>
    </div>
  );
}
