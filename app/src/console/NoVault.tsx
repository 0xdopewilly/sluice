import { useState } from 'react';
import type { Address } from 'viem';
import { isOurVault } from '../actions';

/* What a screen says when it has no vault to work on: the way to a new one, and the way back to an old one. */
export function NoVault({ text, toCreate, setVault }: { text: string; toCreate: () => void; setVault: (v: Address) => void }) {
  const [at, setAt] = useState(''), [bad, setBad] = useState(''), [busy, setBusy] = useState(false);
  async function open() {
    const a = at.trim();
    if (!/^0x[0-9a-f]{40}$/i.test(a)) return setBad('That is not an address. It starts with 0x and has 42 characters.');
    setBusy(true); setBad('');
    try { if (await isOurVault(a as Address)) setVault(a as Address); else setBad('That address is not a Sluice vault.'); }
    catch { setBad('X Layer did not answer. Try again in a moment.'); } finally { setBusy(false); }
  }
  return (
    <div className="no-vault">
      <p>{text}</p>
      <button className="primary" onClick={toCreate}>Create a vault</button>
      <details>
        <summary>I already have one</summary>
        <p>Connect the wallet that made it and it opens by itself. You can also paste the vault's address.</p>
        <div className="no-vault-at">
          <input aria-label="The address of your vault" placeholder="Vault address: 0x…" spellCheck={false} value={at} aria-invalid={!!bad} onChange={(e) => { setAt(e.target.value); setBad(''); }} onKeyDown={(e) => e.key === 'Enter' && open()} />
          <button onClick={open} disabled={busy || !at.trim()}>{busy ? 'Looking' : 'Open it'}</button>
        </div>
        {bad && <p className="cv-error" role="alert">{bad}</p>}
      </details>
    </div>
  );
}
