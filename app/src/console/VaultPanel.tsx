import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { type Address, formatUnits } from 'viem';
import { ADDR, explorerAddr, pub, vaultAbi } from '../chain';
import { keepReading } from './keepReading';
import { balanceOf, vaultsMadeBy, vaultsOfCard } from '../actions';
import { keystore, loadWarmBlob } from '../keystore';
import { cardEnd, cardName } from '../cardName';
import { useCard } from './useCard';
import { island } from './tx';
import { readWalletKey, type WalletKey } from '../walletKey';
import type { LogFn } from '../site';
import { NumberFlow } from '../ui';
import { Scan } from '../fx/Scan';
import { NoVault } from './NoVault';
import { amount, type Money } from './vaultMoney';
import { DAY, type SessionInfo } from './session';
import '../styles/vault-panel.css';
import '../styles/wallet-check.css';

/* The vault, beside everything you do with it: which one it is, whether its bot is on, and where its money sits.
   The tube is the vault itself. Green is money the bot can use, and its level is how full that side is. Metal is the
   savings. When a sale is done, the part that is saved falls through the gate.

   One wallet can own several vaults, and each has its own keys. Pick one from the list, or give the Recovery Card and
   Sluice finds the vault it belongs to. The card is read on this device and nothing is sent. */
type Mine = { at: Address; n: number; okb: bigint; here: boolean; root: string };
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const TICKS = 24;
const when = (s: number) => new Date(s * 1000).toLocaleString('en', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
const left = (s: number) => { const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return h ? `${h} h ${m} min` : `${Math.max(1, m)} min`; };

async function readMine(who: Address, block?: bigint): Promise<Mine[]> {
  const all = await vaultsMadeBy(who, block);
  const rows = await Promise.all(all.map(async (at, i) => {
    const [hash, root, okb] = await Promise.all([
      pub.readContract({ address: at, abi: vaultAbi, functionName: 'mldsaPkHash', blockNumber: block }) as Promise<string>,
      pub.readContract({ address: at, abi: vaultAbi, functionName: 'slhRootPk', blockNumber: block }) as Promise<string>, balanceOf(ADDR.wokb as Address, at, block),
    ]);
    return { at, n: i + 1, okb, here: !!loadWarmBlob(hash), root: root.toLowerCase() };
  }));
  return rows.reverse();   // newest first
}

export function VaultPanel({ account, vault, setVault, connect, log, money, info, onAway }: {
  account: Address | null; vault: Address | null; setVault: (v: Address) => void; connect: () => void; log: LogFn;
  money: Money | null; info: SessionInfo | null;
  /** The card found its vault, but this browser has no everyday key for it. */
  onAway: (seed: string) => void;
}) {
  const [mine, setMine] = useState<Mine[] | null>(null), [note, setNote] = useState<{ bad?: boolean; text: string } | null>(null), [busy, setBusy] = useState(false);
  useEffect(() => {
    setMine(null);
    if (account) return keepReading((at) => readMine(account, at), setMine, true);
  }, [account, vault]);

  const [key, setKey] = useState<WalletKey | null>(null);   // does the connected wallet still use its old key?
  useEffect(() => {
    let on = true; setKey(null);
    if (account) readWalletKey(account).then((k) => on && setKey(k), () => {});
    return () => { on = false; };
  }, [account]);

  const root = useCard(vault);
  const miss = (text: string) => { setNote({ bad: true, text }); log(text); };
  async function openWith(file: File) {
    setNote(null);
    if (file.type.startsWith('image/')) return miss('That is a picture, and it has no key in it. Choose the card file, which ends in .json.');
    setBusy(true);
    try {
      let seed = '';
      try { seed = String(JSON.parse(await file.text()).sluiceColdSeed ?? '').trim().replace(/^0x/, ''); } catch { /* said below */ }
      if (!seed) return miss('That file is not a Recovery Card.');
      const { slhRootPk } = await keystore.verifyCold(seed), own = mine?.find((v) => v.root === slhRootPk.toLowerCase());
      // Not one of this wallet's? The card still opens it, whoever made it. If somebody copied its public key, the oldest is the real one.
      const all = own ? [] : await vaultsOfCard(slhRootPk), at = own?.at ?? all[0];
      if (!at) return miss(`No Sluice vault was made with that card, ${cardName(slhRootPk)}. Choose another card.`);
      const here = own?.here ?? !!loadWarmBlob(await pub.readContract({ address: at, abi: vaultAbi, functionName: 'mldsaPkHash' }) as string), name = own ? `Vault ${own.n}` : 'Your vault';
      setVault(at); log(`Your card belongs to vault ${at}.`); island.mined(`${name} is open`, undefined, short(at));
      if (all.length > 1) setNote({ bad: true, text: `${all.length} vaults use the public key of this card, and somebody else may have made the newer ones to trick you. This is the oldest, ${at}. Check that address before you add money.` });
      else if (here) setNote({ text: `That card belongs to ${own ? `vault ${own.n}` : 'vault'} ${short(at)}, and it is on screen now. Type its password to use it.` });
      if (!here) onAway(seed);
    } catch { miss('X Layer did not answer. Try again in a moment.'); } finally { setBusy(false); }
  }

  const now = mine?.find((v) => v.at.toLowerCase() === vault?.toLowerCase()), many = !!mine && (mine.length > 1 || (mine.length === 1 && !!vault && !now));
  const byCard = (
    <label className="linkbtn cv-file vp-card">{busy ? 'Reading the card' : 'Open with my card'}
      <input className="vh" type="file" accept="application/json,.json" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) openWith(f); }} />
    </label>
  );
  return (
    <aside className="vp" aria-label="Your vault">
      <div className="vp-id">
        {many ? <label>Your vault<select value={now?.at ?? ''} onChange={(e) => { setNote(null); setVault(e.target.value as Address); }}>
            {!now && <option value="">{vault ? `${short(vault)}, made by another wallet` : 'Choose one'}</option>}
            {mine!.map((v) => <option key={v.at} value={v.at}>Vault {v.n}, {amount(v.okb)} OKB{v.here ? '' : ', key not in this browser'}</option>)}
          </select></label>
          : <strong>{vault ? 'Your vault' : account && !mine ? 'Looking for your vaults' : 'No vault yet'}</strong>}
        {vault && <Scan mono href={explorerAddr(vault)}>{short(vault)}</Scan>}
        {vault && root && <p className="vp-its">Its card is <b>{cardName(root)}</b>, the file that ends in <b className="mono">{cardEnd(root)}</b></p>}
      </div>
      {vault ? <><Bot info={info} /><Tube money={money} on={info?.state === 'live'} /></>
        : <p className="vp-note">Made one before? {account ? 'Your card opens it.' : 'The wallet that made it finds it, and so does its card.'}</p>}
      {mine && vault && !now && <p className="vp-note is-odd" role="status">Another wallet made this vault. Add money only if you made its card yourself.</p>}
      <div className={`vp-foot ${vault ? '' : 'is-first'}`}>
        {!account && <button type="button" onClick={connect}>Connect wallet</button>}
        {byCard}
        {vault ? <p>For another vault, or on a new computer.</p> : <NoVault setVault={setVault} />}
      </div>
      {note && <p className={note.bad ? 'cv-error' : 'vp-note'} role={note.bad ? 'alert' : 'status'}>{note.text}</p>}
      {(key === 'on' || key === 'off') && <p className="vp-key">{key === 'off' ? 'Your wallet is quantum ready. Its old key is switched off.' : 'Your wallet still uses its old key. That key cannot open your savings here.'} <a href="#/proof">What is this?</a></p>}
    </aside>
  );
}

/* Is the bot on, until when, and how much of its day is gone. */
function Bot({ info }: { info: SessionInfo | null }) {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => { const h = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 20_000); return () => clearInterval(h); }, []);
  const live = info?.state === 'live', share = live && info.daily > 0n ? Math.min(1, Number((info.spent * 10_000n) / info.daily) / 10_000) : 0;
  const used = share > 0 ? Math.max(1, Math.round(share * TICKS)) : 0;
  return (
    <div className={`vp-bot ${live ? 'is-on' : ''}`}>
      <p className="vp-state"><i aria-hidden="true" />{!info ? 'Reading the bot' : { live: 'The bot is on', none: 'The bot is off', ended: 'The bot is off', killed: 'The bot was stopped' }[info.state]}</p>
      {live && <>
        <div className="vp-ticks" aria-hidden="true">{Array.from({ length: TICKS }, (_, i) => <i key={i} className={i < used ? 'on' : ''} />)}</div>
        <p>It used {amount(info.spent)} of {amount(info.daily)} OKB today. That starts again in {left(DAY - (now % DAY))}. It stops by itself on {when(info.expiry)}.</p>
      </>}
    </div>
  );
}

function Tube({ money, on }: { money: Money | null; on: boolean }) {
  // The savings went up while this was on screen: let the saved part fall.
  const was = useRef<bigint | null>(null), [drop, setDrop] = useState(0);
  useEffect(() => { if (!money) return; if (was.current !== null && money.cold > was.current) setDrop((d) => d + 1); was.current = money.cold; }, [money]);
  const level = money && money.cap > 0n && money.free > 0n ? Math.max(0.12, Math.min(1, Number((money.free * 1000n) / money.cap) / 1000)) : 0;
  return (
    <div className="vp-tank">
      <div className={`vp-tube ${on ? 'is-on' : ''}`} style={{ '--level': level } as CSSProperties} aria-hidden="true">
        <div className="vp-glass"><i className="vp-liquid"><svg viewBox="0 0 120 12" preserveAspectRatio="none"><path d="M0 6c10-6 20-6 30 0s20 6 30 0 20-6 30 0 20 6 30 0v6H0z" /></svg></i></div>
        <div className="vp-gate">{drop > 0 && <i key={drop} />}</div>
        <div className={`vp-metal ${money && money.cold > 0n ? 'has' : ''}`}><svg viewBox="0 0 24 24"><path d="M8 11V8a4 4 0 018 0v3M6.5 11h11v8.5h-11z" /></svg></div>
      </div>
      <div className="vp-read">
        <div><h3>Bot money</h3><strong>{money ? <><NumberFlow value={amount(money.free)} /> <em>OKB</em></> : 'Reading'}</strong>
          <p>{money?.coins.length ? money.coins.map((c) => `and ${Number(formatUnits(c.held, c.decimals)).toLocaleString('en', { maximumSignificantDigits: 4 })} ${c.symbol}`).join(', ') : 'The bot can only reach this.'}</p></div>
        <p className="vp-falls">{money && `${money.skim / 100}% of every sale falls into the savings.`}</p>
        <div><h3>Savings</h3><strong>{money ? <><NumberFlow value={amount(money.cold)} /> <em>OKB</em></> : 'Reading'}</strong><p>Only your Recovery Card opens this.</p></div>
      </div>
    </div>
  );
}
