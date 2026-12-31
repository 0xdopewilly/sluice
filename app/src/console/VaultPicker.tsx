import { useEffect, useState } from 'react';
import { type Address, formatEther } from 'viem';
import { ADDR, pub, vaultAbi } from '../chain';
import { balanceOf, vaultsMadeBy, vaultsOfCard } from '../actions';
import { keystore, loadWarmBlob } from '../keystore';
import { island } from './tx';
import { readWalletKey, type WalletKey } from '../walletKey';
import type { LogFn } from '../site';
import '../styles/vault-picker.css';
import '../styles/wallet-check.css';

/* Which vault is on screen? One wallet can own several, and each has its own keys. Pick one from the list, or give the
   Recovery Card and Sluice finds the vault it belongs to. The card is read on this device and nothing is sent. */
type Mine = { at: Address; n: number; okb: bigint; here: boolean; root: string };
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const okb = (v: bigint) => Number(formatEther(v)).toLocaleString('en', { maximumSignificantDigits: 3, maximumFractionDigits: 6 });

async function readMine(who: Address): Promise<Mine[]> {
  const all = await vaultsMadeBy(who);
  const rows = await Promise.all(all.map(async (at, i) => {
    const [hash, root, okb] = await Promise.all([
      pub.readContract({ address: at, abi: vaultAbi, functionName: 'mldsaPkHash' }) as Promise<string>,
      pub.readContract({ address: at, abi: vaultAbi, functionName: 'slhRootPk' }) as Promise<string>, balanceOf(ADDR.wokb as Address, at),
    ]);
    return { at, n: i + 1, okb, here: !!loadWarmBlob(hash), root: root.toLowerCase() };
  }));
  return rows.reverse();   // newest first
}

export function VaultPicker({ account, vault, setVault, connect, log, onAway }: {
  account: Address | null; vault: Address | null; setVault: (v: Address) => void; connect: () => void; log: LogFn;
  /** The card found its vault, but this browser has no everyday key for it. */
  onAway: (seed: string) => void;
}) {
  const [mine, setMine] = useState<Mine[] | null>(null), [note, setNote] = useState<{ bad?: boolean; text: string } | null>(null), [busy, setBusy] = useState(false);
  useEffect(() => {
    let on = true; setMine(null);
    if (account) readMine(account).then((m) => on && setMine(m), () => {});
    return () => { on = false; };
  }, [account, vault]);

  const [key, setKey] = useState<WalletKey | null>(null);   // does the connected wallet still use its old key?
  useEffect(() => {
    let on = true; setKey(null);
    if (account) readWalletKey(account).then((k) => on && setKey(k), () => {});
    return () => { on = false; };
  }, [account]);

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
      if (!at) return miss('No Sluice vault was made with that card. Choose another card.');
      const here = own?.here ?? !!loadWarmBlob(await pub.readContract({ address: at, abi: vaultAbi, functionName: 'mldsaPkHash' }) as string), name = own ? `Vault ${own.n}` : 'Your vault';
      setVault(at); log(`Your card belongs to vault ${at}.`); island.mined(`${name} is open`, undefined, short(at));
      if (all.length > 1) setNote({ bad: true, text: `${all.length} vaults use the public key of this card, and somebody else may have made the newer ones to trick you. This is the oldest, ${at}. Check that address before you add money.` });
      else if (here) setNote({ text: `That card belongs to ${own ? `vault ${own.n}` : 'vault'} ${short(at)}, and it is on screen now. Type its password to use it.` });
      if (!here) onAway(seed);
    } catch { miss('X Layer did not answer. Try again in a moment.'); } finally { setBusy(false); }
  }

  const now = mine?.find((v) => v.at.toLowerCase() === vault?.toLowerCase());
  return (
    <div className="vp">
      <div className="vp-row">
        {!account ? <p>Connect your wallet to see your vaults. <button type="button" onClick={connect}>Connect wallet</button></p>
          : mine && (mine.length > 1 || (mine.length === 1 && vault && !now))
            ? <label>Your vault<select value={now?.at ?? ''} onChange={(e) => { setNote(null); setVault(e.target.value as Address); }}>
                {!now && <option value="">{vault ? `${short(vault)}, made by another wallet` : 'Choose one'}</option>}
                {mine.map((v) => <option key={v.at} value={v.at}>Vault {v.n}: {short(v.at)}, {okb(v.okb)} OKB{v.here ? '' : ', key not in this browser'}</option>)}
              </select></label>
            : vault ? <p>Your vault <span className="mono">{short(vault)}</span>{now ? <>, {okb(now.okb)} OKB</> : mine && <>, made by another wallet</>}</p> : <p>{mine ? 'This wallet has no vault yet.' : 'Looking for your vaults.'}</p>}
        <label className="linkbtn cv-file vp-card">{busy ? 'Reading the card' : 'Open with my card'}
          <input className="vh" type="file" accept="application/json,.json" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) openWith(f); }} />
        </label>
      </div>
      {(key === 'on' || key === 'off') && <p className="vp-key">{key === 'off' ? 'Your wallet is quantum ready. Its old key is switched off.' : 'Your wallet still uses its old key. That key cannot open your savings here.'} <a href="#/proof">What is this?</a></p>}
      {mine && vault && !now && <p className="vp-note" role="status">Another wallet made this vault. Anyone with a copy of its Recovery Card can empty it, so add money only if you made that card yourself.</p>}
      {note && <p className={note.bad ? 'cv-error' : 'vp-note'} role={note.bad ? 'alert' : 'status'}>{note.text}</p>}
    </div>
  );
}
