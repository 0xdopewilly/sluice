import { useEffect, useState } from 'react';
import type { Address } from 'viem';
import { pub, vaultAbi } from '../chain';
import { keystore, loadWarmBlob } from '../keystore';
import { PasswordField } from '../fx/PasswordField';
import { island } from './tx';
import type { LogFn } from '../site';

/* Opens the warm key with the vault password. Trade and Defend both need it, so both show it where it is needed. */
export function Unlock({ vault, log, setWarmUnlocked, guide }: { vault: Address | null; log: LogFn; setWarmUnlocked: (b: boolean) => void; guide?: string }) {
  const [pw, setPw] = useState(''), [bad, setBad] = useState(false), [away, setAway] = useState(false);
  // A vault made in another browser has its key there, and no password opens it here. Say so before anyone tries.
  useEffect(() => {
    let on = true; setAway(false);
    if (vault) pub.readContract({ address: vault, abi: vaultAbi, functionName: 'mldsaPkHash' }).then((h) => on && setAway(!loadWarmBlob(h)), () => {});
    return () => { on = false; };
  }, [vault]);
  async function unlock() {
    if (!vault) { island.failed('No vault yet', 'Create a vault first.'); return log('Create a vault first.'); }
    const hash = await pub.readContract({ address: vault, abi: vaultAbi, functionName: 'mldsaPkHash' }).catch(() => null);
    if (!hash) return island.failed('The vault could not be read', 'Try again in a moment.');
    const blob = loadWarmBlob(hash);
    if (!blob) { island.failed('No warm key here', 'Use the browser you made the vault in, or go to Defend and make a new key with your Recovery Card.'); return log('No warm key in this browser.'); }
    try {
      const got = await keystore.unlockWarm(blob, pw);
      if (got.mldsaPkHash.toLowerCase() !== hash.toLowerCase()) { await keystore.lock(); island.failed('Wrong warm key', 'The key in this browser belongs to a different vault.'); return log('The warm key in this browser belongs to a different vault.'); }
      setWarmUnlocked(true); setBad(false); setPw(''); log('Warm key unlocked.');
    } catch { setBad(true); log('Wrong password.'); }
  }
  if (away) return (
    <div className="sw-unlock" data-guide={guide} data-away="">
      <p>The warm key of this vault is not in this browser. Open Sluice in the browser you made the vault in. Or press Open with my card above, and your card makes a new key for this browser.</p>
    </div>
  );
  return (
    <div className="sw-unlock" data-guide={guide}>
      <PasswordField value={pw} onChange={(v) => { setPw(v); setBad(false); }} label={vault ? `Password of vault ${vault.slice(0, 6)}…${vault.slice(-4)}` : 'Vault password'} placeholder="Unlocks the warm key" autoComplete="current-password" onEnter={unlock} invalid={bad} />
      {bad && <p className="cv-error" role="alert">That password does not open this warm key.</p>}
      <button onClick={unlock} disabled={!vault || !pw}>Unlock the warm key</button>
    </div>
  );
}
