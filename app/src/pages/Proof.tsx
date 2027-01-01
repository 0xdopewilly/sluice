import { useEffect, useState, type ReactNode } from 'react';
import { type Address, decodeEventLog, formatEther, parseAbi } from 'viem';
import { ADDR, explorerTx, pub } from '../chain';
import { ARENA, BIG_POLICY, CANARY, FACTORY, ML_DSA, POLICY, SLH_DSA, go, sayErr } from '../site';
import { SIGNED, checkSigned, type Answer } from '../pqProof';
import { ContractRows } from '../fx/ContractRows';
import { Scan } from '../fx/Scan';
import { WalletCheck } from '../fx/WalletCheck';
import { Freeze } from '../console/Freeze';
import '../styles/console-defense.css';
import '../styles/proof.css';

/* Check it yourself. Everything the site claims, with a way to test it that needs no wallet and no trust in us.
   Each part says whether it is a real transaction, a live read or a simulation. */
type Kind = 'Real transactions' | 'Simulation' | 'Live on X Layer';
const SALE = '0xcd4c1ed491e282b6a39853f79ef43c5a52683d2f639abf67b2ac89ce3433cef4';
const REFUSED = '0xd608127491e2e6495d321ae4f0658e9bc815835ad1bd31f17f10426b2ab4915a';
const events = parseAbi([
  'event ProtocolFeePaid(address indexed to, uint256 amount)', 'event SluiceSkimmed(uint256 riffleSkim, uint256 weirOverflow, uint256 newColdBalance)',
  'event Transfer(address indexed from, address indexed to, uint256 value)',
]);
const Tx = ({ hash, children }: { hash: string; children?: ReactNode }) => <Scan mono href={explorerTx(hash)}>{children ?? `${hash.slice(0, 8)}…${hash.slice(-6)}`}</Scan>;

function Part({ title, kind, say, children }: { title: string; kind?: Kind; say?: ReactNode; children: ReactNode }) {
  return (
    <section className="pf-part">
      <div className="pf-say">{kind && <span className={`pf-kind ${kind === 'Simulation' ? 'is-sim' : ''}`}>{kind}</span>}<h2>{title}</h2>{say}</div>
      <div className="pf-do">{children}</div>
    </section>
  );
}

function Signatures() {
  const [got, setGot] = useState<Record<string, Answer | string>>({});
  const [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true); setGot({});
    await Promise.all(SIGNED.map((s) => checkSigned(s).then((a) => a, (e) => `Could not be read. ${sayErr(e)}`).then((a) => setGot((g) => ({ ...g, [s.hash]: a })))));
    setBusy(false);
  }
  const all = Object.values(got).filter((a): a is Answer => typeof a !== 'string'), ended = !busy && Object.keys(got).length > 0;
  const good = all.filter((a) => a.signed && !a.changed).length;
  return (
    <>
      <button className="primary" onClick={run} disabled={busy}>{busy ? 'Asking X Layer' : ended ? 'Check them again' : `Check all ${SIGNED.length} now`}</button>
      <ol className="pf-sigs">
        {SIGNED.map((s) => {
          const a = got[s.hash];
          return (
            <li key={s.hash}>
              <span>{s.what}</span><Tx hash={s.hash} />
              <em className={!a ? '' : typeof a !== 'string' && a.signed && !a.changed ? 'ok' : 'no'}>{!a ? (busy ? 'Checking' : 'Not checked yet') : typeof a === 'string' ? a : `${a.scheme}: ${a.signed ? 'accepted' : 'refused'}. One bit changed: ${a.changed ? 'accepted' : 'refused'}.`}</em>
            </li>
          );
        })}
      </ol>
      <p role="status">{ended ? (good === SIGNED.length ? `All ${good} are real. X Layer accepted each one, and refused it as soon as one bit changed.` : `${good} of ${SIGNED.length} checked out. Try again if a line could not be read.`) : ''}</p>
    </>
  );
}

function Split() {
  const [s, setS] = useState<{ sale: bigint; fee: bigint; saved: bigint } | null>(null), [failed, setFailed] = useState(false);
  useEffect(() => {
    let on = true;
    pub.getTransactionReceipt({ hash: SALE }).then((r) => {
      let sale = 0n, fee = 0n, saved = 0n; const vault = ARENA!.vault.toLowerCase();
      for (const l of r.logs) {
        try {
          const e = decodeEventLog({ abi: events, data: l.data, topics: l.topics });
          if (e.eventName === 'Transfer' && l.address.toLowerCase() === ADDR.wokb.toLowerCase() && e.args.to.toLowerCase() === vault) sale = e.args.value;
          if (e.eventName === 'ProtocolFeePaid') fee = e.args.amount;
          if (e.eventName === 'SluiceSkimmed') saved = e.args.riffleSkim + e.args.weirOverflow;
        } catch { /* a log of the exchange, not of the vault */ }
      }
      if (on) setS({ sale, fee, saved });
    }, () => on && setFailed(true));
    return () => { on = false; };
  }, []);
  if (failed) return <p>X Layer did not answer. The receipt is here: <Tx hash={SALE} /></p>;
  const n = (v?: bigint) => (v === undefined ? 'Reading' : `${Number(formatEther(v)).toFixed(9)} WOKB`), pct = (v: bigint) => `${(Number(v * 100000n / s!.sale) / 1000).toFixed(2)}%`;
  return (
    <dl className="pf-split">
      <div><dt>The bot sold for</dt><dd>{n(s?.sale)}</dd></div>
      <div className="is-saved"><dt>Into the savings {s && pct(s.saved)}</dt><dd>{n(s?.saved)}</dd></div>
      <div><dt>Sluice's fee {s && pct(s.fee)}</dt><dd>{n(s?.fee)}</dd></div>
      <div><dt>Back to the bot's side</dt><dd>{n(s ? s.sale - s.fee - s.saved : undefined)}</dd></div>
    </dl>
  );
}

const Source = ({ of }: { of: string }) => <a href={`https://repo.sourcify.dev/196/${of}`} target="_blank" rel="noreferrer">source</a>;

export function ProofPage() {
  return (
    <div className="pf">
      <Part title="The post-quantum signatures" kind="Real transactions" say={<p>These are the first {SIGNED.length} post-quantum actions the public vault accepted. The button reads each one from X Layer, rebuilds the exact 32 bytes that were signed, and asks X Layer's own signature check. Then it changes one bit and asks again.</p>}><p>OKX's explorer marks them too. Open any of these and it says on a green bar that the transaction uses a post-quantum signature. A normal trade by the bot does not get that bar: <Tx hash={SALE} />.</p><Signatures /></Part>
      <Part title="Is your wallet quantum ready?" kind="Live on X Layer" say={<p>Paste any wallet. X Layer keeps its own record of wallets that switched off the old kind of key, and this asks it. It is free, and you do not connect or sign anything.</p>}><WalletCheck /></Part>
      <Part title="X Layer's post-quantum list" kind="Live on X Layer" say={<p>X Layer keeps a <a href="https://web3.okx.com/explorer/x-layer/evm/post-quantum" target="_blank" rel="noreferrer">page of what it has built</a> for this. Here is what Sluice does with each part.</p>}>
        <dl className="pf-list">
          <div><dt>ML-DSA-65</dt><dd>In use. The warm key signs with it to start a session, stop every session and take back the trading balance.</dd></div>
          <div><dt>SLH-DSA-SHA2-128s</dt><dd>In use. The Recovery Card signs with it to open the savings and to replace the warm key.</dd></div>
          <div><dt>The check built into X Layer</dt><dd>In use. The vault asks X Layer's own code to check every one of these signatures. Trades inside a session use the bot's ordinary key, and that is why they have limits.</dd></div>
          <div><dt>The developer SDK</dt><dd>In use. This app makes its keys and signatures with it.</dd></div>
          <div><dt>Quantum Protection badge</dt><dd>Read only. The wallet check above says if a wallet holds it. Nothing in a vault depends on it.</dd></div>
          <div><dt>Labels on the explorer</dt><dd>All {SIGNED.length} transactions above have one.</dd></div>
          <div><dt>The wallet upgrade</dt><dd>Ready for it. X Layer already keeps <a href="https://web3.okx.com/explorer/x-layer/evm/address/0x97cfa1f04861fec1d3093caae908261fbe4e61ae" target="_blank" rel="noreferrer">a record of wallets</a> that switched off their old key. We ran this whole app as one of them on a private copy of X Layer, and all 27 steps passed. If you upgrade your wallet later and keep your address, your vault needs no change. We have not tested signing inside OKX Wallet with an upgraded account.</dd></div>
        </dl>
      </Part>
      <Part title="Where one sale went" kind="Real transactions" say={<p>The bot sold a little of what it held. In the same transaction the vault split the money. We made this sale ourselves: <Tx hash={SALE} />. A sale that loses money is split the same way.</p>}><Split /></Part>
      <Part title="A stolen bot key" kind="Simulation" say={<p>Take the public bot key and try to rob the vault. The free attacks run against the real contract and send nothing.</p>}>
        <button className="primary" onClick={() => go('/rob')}>Rob it for free</button>
        <p>We also sent one raid for real. It asked for 1,000 WOKB, and X Layer kept the refusal: <Tx hash={REFUSED} />.</p>
      </Part>
      <section className="df pf-freeze"><span className="pf-kind is-sim">Simulation</span><Freeze /></section>
      <Part title="The contracts" kind="Live on X Layer" say={<p>All of our code is <a href="https://github.com/0xdopewilly/sluice" target="_blank" rel="noreferrer">open on GitHub</a>. The source of each contract is also published on Sourcify as an exact match: <Source of={FACTORY} /> of the factory, <Source of={ARENA!.vault} /> of the public vault, <Source of={CANARY} /> of the canary.</p>}>
        <ContractRows rows={[
          { name: 'Vault factory', note: 'Makes every new vault', addr: FACTORY },
          { name: 'Session policy', note: 'Up to 2 OKB a day', addr: POLICY },
          { name: 'Large session policy', note: 'Up to 200 OKB a day', addr: BIG_POLICY },
          { name: 'Quantum canary', note: 'Freezes the bot keys if it trips', addr: CANARY },
          { name: 'Public vault', note: 'From our first factory, same vault code', addr: ARENA!.vault as Address },
          { name: 'ML-DSA-65 check', note: "X Layer's own, for the warm key", addr: ML_DSA, scan: false },
          { name: 'SLH-DSA check', note: "X Layer's own, for the cold key", addr: SLH_DSA, scan: false },
        ]} />
      </Part>
      <Part title="What is new">
        <dl className="pf-list">
          <div><dt>Built for this hackathon, since Dec 30 2026</dt><dd>The vault, the three keys, the one-way savings, the price ranges, the canary, the partner share and this site. Keys and signatures are made with X Layer's own post-quantum SDK.</dd></div>
          <div><dt>Here before</dt><dd>Fusebox, an earlier project by the same builder. Vaults made before the evening of Jan 1 2027 (UTC) pay it $0.001 to check the daily limit when a session starts. New vaults do not use it. Every vault checks the limit itself on every trade.</dd></div>
        </dl>
      </Part>
      <Part title="What we do not claim">
        <ul className="pf-not">
          <li>No outside audit has been done yet. There are tests, and the source is public.</li>
          <li>A stolen bot key can still make bad trades inside the limits you signed. It cannot touch the savings.</li>
          <li>If you lose the Recovery Card, nobody can open the savings.</li>
          <li>The canary has never tripped. What you see here is what the contract would do.</li>
        </ul>
      </Part>
    </div>
  );
}
