import { useRef, useState } from 'react';
import { readBadge, readWalletKey, toWallet, type WalletKey } from '../walletKey';
import { go } from '../site';
import '../styles/wallet-check.css';

/* Paste any wallet and see if it still uses the old kind of key. Nothing is connected or signed. */
type Said = { of: string; is: WalletKey; badge: boolean | null } | { wrong: string };
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

export function WalletCheck() {
  const [text, setText] = useState(''), [said, setSaid] = useState<Said | null>(null), [busy, setBusy] = useState(false), turn = useRef(0);
  async function check() {
    const who = toWallet(text), mine = ++turn.current;
    if (!who) return setSaid({ wrong: 'That is not a wallet address. It starts with 0x or XKO.' });
    setBusy(true); setSaid(null);
    const answer: Said = await Promise.all([readWalletKey(who), readBadge(who)]).then(([is, badge]) => ({ of: who, is, badge }), () => ({ wrong: 'X Layer did not answer. Try again in a moment.' }));
    if (mine !== turn.current) return;   // the address was changed while we asked
    setSaid(answer); setBusy(false);
  }
  return (
    <form className="wc" onSubmit={(e) => { e.preventDefault(); check(); }}>
      <label htmlFor="wc-in">Wallet address</label>
      <div className="wc-row">
        <input id="wc-in" value={text} onChange={(e) => { setText(e.target.value); setSaid(null); setBusy(false); turn.current++; }} placeholder="0x… or XKO…" autoComplete="off" spellCheck={false} />
        <button className="primary" disabled={busy || !text.trim()}>{busy ? 'Asking X Layer' : 'Check it'}</button>
      </div>
      <div role="status" className="wc-said">
        {said && ('wrong' in said ? <p className="cv-error">{said.wrong}</p>
          : said.is === 'contract' ? <p>{short(said.of)} is a contract, not a wallet. Paste a wallet address.</p>
          : said.is === 'off' ? <div className="wc-card is-ready"><b>Quantum ready</b><p>{short(said.of)} has switched off its old key. X Layer no longer accepts that key for this wallet.</p>
              {said.badge !== null && <p>{said.badge ? 'It holds X Layer\'s Quantum Protection badge.' : 'It does not hold X Layer\'s Quantum Protection badge yet.'}</p>}
              <p>Next, give your trading bot its own key with limits, and keep the savings behind a post-quantum key.</p>
              <button type="button" onClick={() => go('/app')}>Make a vault</button></div>
          : <div className="wc-card"><b>Still on the old key</b>
              <p>If a quantum computer ever breaks that key, someone could empty {short(said.of)}. Savings in a Sluice vault stay shut, because a wallet's key cannot open them.</p>
              {said.badge && <p>It does hold X Layer's Quantum Protection badge, but the old key still works.</p>}
              <p>Upgrade only inside OKX Wallet itself. A website that asks for your recovery phrase is a scam.</p>
              <button type="button" onClick={() => go('/app')}>Make a vault</button></div>)}
      </div>
    </form>
  );
}
