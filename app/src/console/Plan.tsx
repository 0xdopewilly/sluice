import { useState } from 'react';
import { type Address, type Hex, isAddress, parseEther } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { ownPlan, rob, type Said } from '../attacks';
import { Choice } from '../fx/Choice';
import { LimitSlider } from '../fx/LimitSlider';

/* A robbery the visitor makes up: how much, where it goes, and which stolen key signs. It is the same free call on the
   real contract as the ones on the board. */
const KEYS = [['bot', 'Bot key'], ['warm', 'Warm key'], ['cold', 'Cold key']] as const;
const TELL = {
  bot: 'You have this one in full. It is printed at the top.',
  warm: 'You have a real signature of it, copied from X Layer. The key itself never leaves its owner.',
  cold: 'You have a real signature of it, copied from X Layer. This is the key that opens the savings.',
};

export function Plan({ vault, botKey, most, account, busy, onSaid }: { vault: Address; botKey: Hex; most: number; account: Address | null; busy: boolean; onSaid: (s: Said) => void }) {
  const [amount, setAmount] = useState(''), [to, setTo] = useState(''), [by, setBy] = useState<'bot' | 'warm' | 'cold'>('cold');
  const [said, setSaid] = useState<Said | null>(null);
  const top = Math.max(0.001, Math.floor(most * 1000) / 1000), take = amount || String(top), dest = to.trim();
  const bad = dest !== '' && !isAddress(dest, { strict: false });
  async function go() {
    let wei = 0n; try { wei = parseEther(take); } catch { /* said below */ }
    if (bad || wei <= 0n) return setSaid({ state: 'lost', text: bad ? 'That is not an address. It starts with 0x and has 42 characters.' : 'Take more than zero.' });
    setSaid({ state: 'run', text: 'Asking the vault.' });
    const got = await rob(ownPlan(by, wei, (dest || account || undefined) as Address | undefined), { vault, key: botKey }, account ?? privateKeyToAccount(botKey).address);
    setSaid(got); if (got.state !== 'lost') onSaid(got);
  }
  return (
    <>
      <p>Pick how much to take, who gets it and which key to use. The real vault answers, and nothing is sent.</p>
      <LimitSlider label="Take" value={take} onChange={setAmount} min={0.001} max={top} step={0.001} unit="OKB" />
      <label className="df-take">Send it to<input placeholder={account ?? 'Your address: 0x…'} spellCheck={false} autoComplete="off" value={to} aria-invalid={bad} onChange={(e) => setTo(e.target.value)} /></label>
      <Choice label="Sign with" value={by} onChange={(v) => { setBy(v); setSaid(null); }} options={KEYS} />
      <p>{TELL[by]}</p>
      <button className="primary" onClick={go} disabled={busy || said?.state === 'run'}>{said?.state === 'run' ? 'Robbing the vault' : 'Rob it my way'}</button>
      <p className={`df-plan-said ${said?.state === 'no' ? 'is-no' : ''}`} role="status">{said?.text}</p>
    </>
  );
}
