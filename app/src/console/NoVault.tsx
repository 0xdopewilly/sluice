import { useState } from 'react';
import type { Address } from 'viem';
import { isOurVault } from '../actions';

/* The last way back to an old vault: by its address. */
export function NoVault({ setVault }: { setVault: (v: Address) => void }) {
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
      <details>
        <summary>Paste its address instead</summary>
        <div className="no-vault-at">
          <input aria-label="The address of your vault" placeholder="Vault address: 0x…" spellCheck={false} value={at} aria-invalid={!!bad} onChange={(e) => { setAt(e.target.value); setBad(''); }} onKeyDown={(e) => e.key === 'Enter' && open()} />
          <button onClick={open} disabled={busy || !at.trim()}>{busy ? 'Looking' : 'Open it'}</button>
        </div>
        {bad && <p className="cv-error" role="alert">{bad}</p>}
      </details>
    </div>
  );
}
