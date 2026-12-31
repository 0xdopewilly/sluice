import { useEffect, useState } from 'react';
import { type Address, formatEther, parseEther } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { KNOWN_TOKENS, ORDER_TTL, PRICE_ONE, chainTime, explorerAddr, explorerTx, pub, vaultAbi } from '../chain';
import { GAS, balanceOf, getSessionKey, leastOut, quote, readPool, send, signOrder, type Order } from '../actions';
import { okb, useSession, type SessionInfo } from './SessionStatus';
import { ARENA, atRob, decodeErr, sayErr, vaultSaidNo, type ConsoleProps } from '../site';
import { Choice } from '../fx/Choice';
import { island } from './tx';

/* The arena: attack a vault with nothing but its bot key. With a public vault set, it needs no setup at all.
   The free attacks are simulations. They run the real contract on chain 196 and send nothing. */
const TOKEN = KNOWN_TOKENS[0].address;
const NOT_LISTED = '0x000000000000000000000000000000000000dEaD' as Address;   // stands in for a thief's own token
const ATTACKS = {
  over: { label: 'Spend 1,000 WOKB', order: { side: 0, token: TOKEN, amountIn: parseEther('1000') } },
  fake: { label: 'Buy my own fake token', order: { side: 0, token: NOT_LISTED, amountIn: parseEther('0.001') } },
} as const;
type Attack = keyof typeof ATTACKS;
const PUBLIC_TRADE = parseEther('0.0005');   // the public vault takes small trades, so more people get a turn

/* Whether a small round trip would pass the price range this key was signed for, by the vault's own two rules. */
function useInRange(vault: Address | null, key: Address, beat: number): boolean | null {
  const [ok, setOk] = useState<boolean | null>(null);
  useEffect(() => {
    let on = true; setOk(null);
    if (!vault) return;
    const read = async () => {
      if (document.hidden) return;
      try {
        const [[min, max], pool] = await Promise.all([pub.readContract({ address: vault, abi: vaultAbi, functionName: 'bandOf', args: [key, TOKEN] }), readPool(TOKEN)]);
        const got = quote(pool, 0, PUBLIC_TRADE);
        const back = quote({ ...pool, wokb: pool.wokb + PUBLIC_TRADE, token: pool.token - got }, 1, got);
        if (on) setOk(got > 0n && PUBLIC_TRADE * PRICE_ONE <= got * max && back * PRICE_ONE >= got * min);
      } catch { /* keep the last good reading */ }
    };
    read();
    const h = setInterval(read, 20_000);
    return () => { on = false; clearInterval(h); };
  }, [vault, key, beat]);
  return ok;
}

/* The public key's standing right now, in one line. `open` is false when a trade with it would be refused. */
function standing(info: SessionInfo | null, inRange: boolean | null): { open: boolean; text: string } {
  if (!info) return { open: true, text: 'Reading the vault.' };
  if (info.state !== 'live') return { open: false, text: info.state === 'killed' ? 'This vault is stopped right now. The free tries still show what it refuses.' : 'This key has run out, so the vault refuses it. The free tries still run.' };
  const left = info.daily > info.spent ? info.daily - info.spent : 0n;
  const ends = new Date(info.expiry * 1000).toLocaleString('en', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC' });
  if (left < PUBLIC_TRADE) return { open: false, text: `Today's ${okb(info.daily)} OKB is used up. It fills again at midnight UTC. The free tries still run.` };
  if (inRange === false) return { open: false, text: 'The price has left the range this key was signed for, so the vault refuses its trades. That limit is working. The free tries still run.' };
  return { open: true, text: `This key works until ${ends} UTC. It can still spend ${okb(left)} of ${okb(info.daily)} OKB today.` };
}

/* A step's number. It turns into a tick once the step is done, drawn like the Kites clip "Onboarding checklist
   that completes step by step" by @dev_ya. */
const Turn = ({ n, done }: { n: number; done: boolean }) => (
  <i className={`df-turn ${done ? 'is-done' : ''}`}>{done ? <svg viewBox="0 0 24 24" role="img" aria-label="Done"><path d="M6 12.5l4 4 8-9" pathLength={1} /></svg> : n}</i>
);

export function Arena({ wallet, account, vault: own, log, connect, toCreate }: Pick<ConsoleProps, 'wallet' | 'account' | 'vault' | 'log' | 'connect'> & { toCreate: () => void }) {
  const [where, setWhere] = useState<'public' | 'own'>(ARENA ? 'public' : 'own');
  const [verdict, setVerdict] = useState<{ kind: string; text: string } | null>(null);
  const [busy, setBusy] = useState('');
  const [did, setDid] = useState({ free: false, real: false });
  const open = where === 'public' ? ARENA : null;
  const vault = open ? open.vault : own;
  const key = open ? open.key : getSessionKey().pk;
  const address = privateKeyToAccount(key).address;
  const [beat, setBeat] = useState(0);
  const info = useSession(open ? open.vault : null, address, beat);
  const inRange = useInRange(open ? open.vault : null, address, beat);
  const now = open ? standing(info, inRange) : null;

  // Someone who came by the #/rob link lands here, once the page above has its full height.
  useEffect(() => {
    let t = 0;
    const show = () => { if (!atRob()) return; clearTimeout(t); t = window.setTimeout(() => document.getElementById('arena')?.scrollIntoView({ block: document.getElementById('arena')!.offsetHeight > innerHeight * 0.8 ? 'start' : 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }), 700); };
    show(); window.addEventListener('hashchange', show);
    return () => { clearTimeout(t); window.removeEventListener('hashchange', show); };
  }, []);

  const noVault = () => setVerdict({ kind: 'pending', text: 'Create a vault first. Then you can rob it here.' });
  const noWallet = () => { island.failed('No wallet connected', 'Connect a wallet to send this. The free tries do not need one.'); log('Connect a wallet first.'); };
  const order = async (o: Pick<Order, 'side' | 'token' | 'amountIn'>, amountOutMin = 0n): Promise<Order> =>
    ({ ...o, amountOutMin, orderNonce: BigInt(Date.now()), deadline: await chainTime(ORDER_TTL) });

  async function attempt(kind: Attack) {
    if (!vault) return noVault();
    setBusy(kind); setVerdict({ kind: 'pending', text: 'Running it against the live contract.' });
    try {
      const o = await order(ATTACKS[kind].order);
      await pub.simulateContract({ address: vault, abi: vaultAbi, functionName: 'executeSession', args: [o, await signOrder(vault, o, key)], account: account ?? address });
      setVerdict({ kind: 'pending', text: 'The vault let it through. That should never happen, so look into it.' });
    } catch (e: any) {
      if (vaultSaidNo(e)) setDid((d) => ({ ...d, free: true }));
      setVerdict(vaultSaidNo(e) ? { kind: 'blocked', text: `Refused with ${decodeErr(e)}. ${sayErr(e)}` } : { kind: 'pending', text: `That did not run. ${sayErr(e)}` });
    } finally { setBusy(''); }
  }

  async function raidLive() {
    if (!vault) return noVault();
    if (!wallet) return noWallet();
    setBusy('raid'); island.pending('Raiding the vault', 'Sent for real. It should be refused.');
    try {
      const o = await order(ATTACKS.over.order);
      await send(wallet, vault, vaultAbi, 'executeSession', [o, await signOrder(vault, o, key)], undefined, GAS.raid, true);
      log('The raid went through. That should never happen.'); island.failed('The raid went through', 'That should never happen.');
      setVerdict({ kind: 'pending', text: 'The raid went through. That should never happen, so look into it.' });
    } catch (e: any) {
      const no = vaultSaidNo(e), why = sayErr(e);
      log(no ? `Raid refused on chain: ${why}` : `The raid was not sent: ${why}`);
      if (no) { setDid((d) => ({ ...d, real: true })); island.blocked('Raid refused', why); } else island.failed('The raid was not sent', why);
      setVerdict(no ? { kind: 'blocked', text: `Refused on chain with ${decodeErr(e)}. The cold chamber did not move.` } : { kind: 'pending', text: `The raid was not sent. ${why}` });
    } finally { setBusy(''); }
  }

  async function tradeInside() {
    if (!vault) return noVault();
    if (!wallet) return noWallet();
    setBusy('cap'); island.pending('Trading inside the limits', 'One buy, then one sell.');
    const trade = async (side: 0 | 1, amountIn: bigint) => {
      const o = await order({ side, token: TOKEN, amountIn }, leastOut(quote(await readPool(TOKEN), side, amountIn), 5));
      return send(wallet, vault, vaultAbi, 'executeSession', [o, await signOrder(vault, o, key)]);
    };
    const cold = () => pub.readContract({ address: vault, abi: vaultAbi, functionName: 'coldBalance' });
    try {
      const before = await cold();
      await trade(0, open ? PUBLIC_TRADE : parseEther('0.002'));
      // Sell everything it holds, so a buy somebody left behind is cleared too. A node can be a block or two late.
      let held = await balanceOf(TOKEN, vault);
      for (let i = 0; held === 0n && i < 8; i++) { await new Promise((r) => setTimeout(r, 1000)); held = await balanceOf(TOKEN, vault); }
      if (held === 0n) throw new Error('The buy went through, and somebody else sold it first. Try again.');
      const h = await trade(1, held);
      const grew = (await cold()) - before;
      setVerdict({ kind: 'grew', text: `Allowed, because it stayed inside the limits. The cold chamber grew by ${formatEther(grew)} WOKB.` });
      setDid((d) => ({ ...d, real: true }));
      log('Round trip inside the limits. The skim is in the cold chamber.', explorerTx(h)); island.mined('Allowed and skimmed', h);
    } catch (e: any) { setVerdict({ kind: 'pending', text: `The trade did not go through. ${sayErr(e)}` }); log('Trade failed: ' + sayErr(e)); island.failed('Trade failed', sayErr(e)); }
    finally { setBusy(''); setBeat((b) => b + 1); }
  }

  return (
    <div className="df-arena" id="arena">
      <div>
        <h3>{open ? 'Rob our vault' : 'Rob your own vault'}</h3>
        <p>{open
          ? <>We printed this bot key on purpose. Use it. It trades <a href={explorerAddr(open.vault)} target="_blank" rel="noreferrer">a real vault</a> inside its limits, and nothing it signs can reach the cold chamber.</>
          : 'Pretend this session key leaked. It is the one this browser made for your vault. It holds no OKB, and nothing it signs can reach the cold chamber.'}</p>
        <p className="df-key mono">{open ? open.key : address}</p>
        {now && <p className="df-now" role="status">{now.text}</p>}
        {ARENA && own && <Choice label="Which vault to rob" value={where} onChange={(v) => { setWhere(v); setVerdict(null); }} options={[['public', 'The public one'], ['own', 'Your own']] as const} />}
      </div>
      <ol className="df-turns">
        <li>
          <h4><Turn n={1} done={did.free} /> Try it for free</h4>
          <p>No wallet needed. Nothing is sent.</p>
          <div className="df-moves">
            {(Object.keys(ATTACKS) as Attack[]).map((k, i) => <button key={k} className={i === 0 ? 'primary' : ''} onClick={() => attempt(k)} disabled={!!busy}>{ATTACKS[k].label}</button>)}
          </div>
        </li>
        <li>
          <h4><Turn n={2} done={did.real} /> Now for real</h4>
          <p>{wallet
            ? `Each costs less than a cent in gas. The raid is meant to fail, so your wallet may warn you. The trade asks you to confirm twice, and it spends the vault's money${open ? ', not yours' : ''}.`
            : 'Connect a wallet with a few cents of OKB on X Layer. You pay the gas and nothing else.'}</p>
          {!wallet && <button className="primary df-connect" onClick={connect}>Connect a wallet</button>}
          <div className="df-moves">
            <button onClick={raidLive} disabled={!wallet || !!busy}>{busy === 'raid' ? 'Raiding' : 'Raid it on chain'}</button>
            <button onClick={tradeInside} disabled={!wallet || !!busy || now?.open === false}>{busy === 'cap' ? 'Trading' : 'Trade inside the limits'}</button>
          </div>
        </li>
      </ol>
      <p className={`df-verdict ${verdict?.kind ?? ''}`} aria-live="polite">{verdict?.text ?? 'What the vault says will show up here.'}</p>
      {did.real && !own && <div className="df-next"><p>You just attacked a vault and its savings did not move. Want one like it?</p><button className="primary" onClick={toCreate}>Make my own vault</button></div>}
    </div>
  );
}
