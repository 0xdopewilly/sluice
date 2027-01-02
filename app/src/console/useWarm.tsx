import { useEffect, useState } from 'react';
import type { Address } from 'viem';
import { pub, vaultAbi } from '../chain';
import { KeyMakerLost, keystore, loadWarmBlob } from '../keystore';
import { keepReading } from './keepReading';
import { PasswordField } from '../fx/PasswordField';
import { island } from './tx';
import type { LogFn } from '../site';

/* The everyday key and its password. There is no button just to unlock: the password sits beside the thing it is for, and
   one press opens the key and does it. Once open, it stays open until the page closes or another vault comes on screen. */
export function useWarm({ vault, open, setOpen, log }: { vault: Address | null; open: boolean; setOpen: (b: boolean) => void; log: LogFn }) {
  const [pw, setPw] = useState(''), [bad, setBad] = useState(false), [away, setAway] = useState(false);
  // A vault made in another browser has its key there, and no password opens it here. Say so before anyone tries.
  useEffect(() => {
    setAway(false);
    if (vault && !open) return keepReading((at) => pub.readContract({ address: vault, abi: vaultAbi, functionName: 'mldsaPkHash', blockNumber: at }), (h) => setAway(!loadWarmBlob(h)), true);
  }, [vault, open]);
  /** True once the key is open. It says what is wrong by itself. */
  async function unlock(): Promise<boolean> {
    if (open) return true;
    if (!vault) { island.failed('No vault yet', 'Create a vault first.'); return false; }
    const hash = await pub.readContract({ address: vault, abi: vaultAbi, functionName: 'mldsaPkHash' }).catch(() => null);
    if (!hash) { island.failed('The vault could not be read', 'Try again in a moment.'); return false; }
    const blob = loadWarmBlob(hash);
    if (!blob) { island.failed('The key is not in this browser', 'Use the browser you made the vault in, or make a new key with your Recovery Card.'); log('The key of this vault is not in this browser.'); return false; }
    try {
      const got = await keystore.unlockWarm(blob, pw);
      if (got.mldsaPkHash.toLowerCase() !== hash.toLowerCase()) { await keystore.lock(); island.failed('Wrong key', 'The key in this browser belongs to a different vault.'); log('The key in this browser belongs to a different vault.'); return false; }
      setOpen(true); setBad(false); setPw(''); log('The key is open.'); return true;
    } catch (e) {
      if (e instanceof KeyMakerLost) { island.failed('The key did not open', e.message); log(e.message); return false; }   // the password may be right
      setBad(true); log('Wrong password.'); return false;
    }
  }
  const field = (onEnter?: () => void) => open ? null : (
    <div className="warm">
      <PasswordField value={pw} onChange={(v) => { setPw(v); setBad(false); }} label={vault ? `Password of vault ${vault.slice(0, 6)}…${vault.slice(-4)}` : 'Vault password'} placeholder="The one you chose for this vault" autoComplete="current-password" onEnter={onEnter} invalid={bad} />
      {bad && <p className="cv-error" role="alert">That password does not open this vault.</p>}
    </div>
  );
  return { unlock, field, away: away && !open, ready: open || pw.length > 0 };
}

/** Shown where the password would be, when this browser does not have the key. */
export function KeyAway({ toKey }: { toKey: () => void }) {
  return (
    <div className="warm" data-guide="unlock" data-away="">
      <p>The key of this vault is in the browser you made it in. Open Sluice there. If you cannot, your Recovery Card makes a new key for this browser.</p>
      <button type="button" onClick={toKey}>Use my Recovery Card</button>
    </div>
  );
}
