import { useEffect, useRef, useState } from 'react';
import { type Address, formatEther, parseEther } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { KNOWN_TOKENS, ORDER_TTL, PRICE_ONE, chainTime, explorerAddr, explorerTx, pub, vaultAbi } from '../chain';
import { GAS, balanceOf, getSessionKey, leastOut, quote, readPool, send, signOrder, type Order } from '../actions';
import { ATTACKS, rob, type Attack, type Said } from '../attacks';
import { okb, useSession, type SessionInfo } from './session';
import { ARENA, BOUNTY, BOUNTY_SHOWN, ROUND_RESULT, decodeErr, go, prizeWorth, sayErr, vaultSaidNo, type ConsoleProps } from '../site';
import { AttackBoard } from '../fx/AttackBoard';
import { CardTease, RobberPack } from '../fx/RobberPack';
import { readRobber, rankOf, RANKS } from '../robber';
import { Heist } from './Heist';
import { seen } from '../count';
import { RoundClock, endsHere, useRound } from './RoundClock';
import { Plan } from './Plan';
import { Choice } from '../fx/Choice';
import { island } from './tx';

/* The arena: attack a vault with nothing but its bot key. With a public vault set, it needs no setup at all.
   The free attacks are in attacks.ts. They run the real contract on chain 196 and send nothing. */
const TOKEN = KNOWN_TOKENS[0].address;
const PUBLIC_TRADE = parseEther('0.0005');   // the public vault takes small trades, so more people get a turn

/* What the vault holds on each side, and whether a small round trip would pass the price range this key was signed for,
   by the vault's own two rules. */
type Live = { inRange: boolean; hot: bigint; cold: bigint };
function useLive(vault: Address | null, key: Address, beat: number): Live | null {
  const [live, setLive] = useState<Live | null>(null);
  useEffect(() => {
    let on = true;
    if (!vault) return;
    const read = async () => {
      if (document.hidden) return;
      try {
        const [[min, max], pool, hot, cold] = await Promise.all([pub.readContract({ address: vault, abi: vaultAbi, functionName: 'bandOf', args: [key, TOKEN] }), readPool(TOKEN),
          pub.readContract({ address: vault, abi: vaultAbi, functionName: 'hotAvailable' }), pub.readContract({ address: vault, abi: vaultAbi, functionName: 'coldBalance' })]);
        const got = quote(pool, 0, PUBLIC_TRADE);
        const back = quote({ ...pool, wokb: pool.wokb + PUBLIC_TRADE, token: pool.token - got }, 1, got);
        if (on) setLive({ hot, cold, inRange: got > 0n && PUBLIC_TRADE * PRICE_ONE <= got * max && back * PRICE_ONE >= got * min });
      } catch { /* keep the last good reading */ }
    };
    read();
    const h = setInterval(read, 20_000);
    return () => { on = false; clearInterval(h); };
  }, [vault, key, beat]);
  return live;
}

/* The public key's standing right now, in one line. `open` is false when a trade with it would be refused. */
function standing(info: SessionInfo | null, live: Live | null): { open: boolean; text: string } {
  if (!info) return { open: true, text: 'Reading the vault.' };
  if (info.state !== 'live') return { open: false, text: info.state === 'killed' ? 'This vault is stopped right now. The free tries still show what it refuses.' : 'This key has run out, so the vault refuses it. The free tries still run.' };
  const left = info.daily > info.spent ? info.daily - info.spent : 0n;
  const ends = new Date(info.expiry * 1000).toLocaleString('en', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC' });
  if (left < PUBLIC_TRADE) return { open: false, text: `Today's ${okb(info.daily)} OKB is used up. It fills again at midnight UTC. The free tries still run.` };
  if (live && live.hot < PUBLIC_TRADE) return { open: false, text: 'The bot has no money left to trade with right now. The savings are untouched, and the free tries still run.' };
  if (live && !live.inRange) return { open: false, text: 'The price has left the range this key was signed for, so the vault refuses its trades. That limit is working. The free tries still run.' };
  return { open: true, text: `This key works until ${ends} UTC. It can still spend ${okb(left)} of ${okb(info.daily)} OKB today.` };
}

const NO_BOT = 'You do not need a bot. You press Buy and Sell yourself with about 50 cents of OKB on X Layer, and you take back what is left.';

/* A step's number. It turns into a tick once the step is done, drawn like the Kites clip "Onboarding checklist
   that completes step by step" by @dev_ya. */
const Turn = ({ n, done }: { n: number; done: boolean }) => (
  <i className={`df-turn ${done ? 'is-done' : ''}`}>{done ? <svg viewBox="0 0 24 24" role="img" aria-label="Done"><path d="M6 12.5l4 4 8-9" pathLength={1} /></svg> : n}</i>
);

export function Arena({ wallet, account, vault: own, log, connect, toCreate }: Pick<ConsoleProps, 'wallet' | 'account' | 'vault' | 'log' | 'connect'> & { toCreate: () => void }) {
  const [where, setWhere] = useState<'public' | 'own'>(ARENA ? 'public' : 'own');
  const [verdict, setVerdict] = useState<{ kind: string; text: string } | null>(null);
  const [busy, setBusy] = useState(''), [onChain, setOnChain] = useState(false);   // was the last try a real transaction?
  const [did, setDid] = useState({ free: false, real: false });
  const open = where === 'public' ? ARENA : null;
  const vault = open ? open.vault : own;
  const key = open ? open.key : getSessionKey().pk;
  const address = privateKeyToAccount(key).address;
  const [beat, setBeat] = useState(0);
  const info = useSession(open ? open.vault : null, address, beat);
  const live = useLive(open ? open.vault : null, address, beat);
  const now = open ? standing(info, live) : null;
  const list = ATTACKS.filter((a) => open || !a.past);   // the others replay what the public vault once signed
  const [said, setSaid] = useState<Record<string, Said>>({});
  // What this visitor did to the public vault. It earns them a card.
  const [me, setMe] = useState(readRobber), rank = rankOf(me);
  const locks = useRef(me.locks);
  useEffect(() => { for (let n = locks.current + 1; n <= me.locks; n++) seen(`/rob/lock-${n}`); locks.current = me.locks; }, [me.locks]);
  useEffect(() => { if (did.free && open) seen('/rob/attacked'); }, [did.free]);
  // The savings wait behind three locks. A visitor in a hurry can walk past them.
  const [skip, setSkip] = useState(() => me.locks > 2 || !!me.tx || me.did.length > 0), inside = !open || skip || me.locks > 2;
  const count = (id: string) => pub.getBlockNumber().catch(() => null).then((n) => setMe((r) => ({ ...r, tries: r.tries + 1, did: id === 'plan' || r.did.includes(id) ? r.did : [...r.did, id], plan: r.plan || id === 'plan', block: n ? String(n) : r.block })));
  const show = (id: string, block: ScrollLogicalPosition) => setTimeout(() => document.getElementById(id)?.scrollIntoView({ block, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }), 60);
  const toCard = () => show('card', innerWidth > 900 ? 'center' : 'start'), toMoney = () => { setSkip(true); show('money', 'start'); };
  const forReal = (tx?: string, refused = 0) => { if (open && tx) setMe((r) => ({ ...r, tx, tries: r.tries + refused })); };
  const bounty = BOUNTY_SHOWN && Date.now() < BOUNTY.lastSale;

  const noVault = () => setVerdict({ kind: 'pending', text: 'Create a vault first. Then you can rob it here.' });
  const noWallet = () => { island.failed('No wallet connected', 'Connect a wallet to send this. The free tries do not need one.'); log('Connect a wallet first.'); };
  const order = async (o: Pick<Order, 'side' | 'token' | 'amountIn'>, amountOutMin = 0n): Promise<Order> =>
    ({ ...o, amountOutMin, orderNonce: BigInt(Date.now()), deadline: await chainTime(ORDER_TTL) });

  async function one(a: Attack): Promise<Said> {
    setSaid((s) => ({ ...s, [a.id]: { state: 'run', text: '' } }));
    const got = await rob(a, { vault: vault!, key }, account ?? address);
    setSaid((s) => ({ ...s, [a.id]: got }));
    if (got.state === 'no') { setDid((d) => ({ ...d, free: true })); if (open) count(a.id); }
    return got;
  }
  async function attempt(a: Attack) {
    if (!vault) return noVault();
    setBusy(a.id); setOnChain(false); setVerdict({ kind: 'pending', text: 'Running it against the live contract.' });
    const got = await one(a);
    setVerdict({ kind: got.state === 'no' ? 'blocked' : 'pending', text: got.text }); setBusy('');
  }
  async function attemptAll() {
    if (!vault) return noVault();
    setBusy('all'); setOnChain(false); setSaid({}); setVerdict({ kind: 'pending', text: 'Running all of them against the live contract.' });
    // They leave one after the other, so X Layer is not asked everything at once.
    const got = await Promise.all(list.map(async (a, i) => { await new Promise((r) => setTimeout(r, i * 170)); return one(a); }));
    const no = got.filter((g) => g.state === 'no').length, through = got.filter((g) => g.state === 'through').length;
    const cold = await pub.readContract({ address: vault, abi: vaultAbi, functionName: 'coldBalance' }).catch(() => null);
    setVerdict(through ? { kind: 'pending', text: 'The vault let one through. That should never happen, so look into it.' }
      : no === list.length ? { kind: 'blocked', text: `${no} tries, ${no} refusals.${cold === null ? '' : ` The savings still hold ${okb(cold)} OKB.`}` }
      : { kind: 'pending', text: `${no} of ${list.length} refused. X Layer did not answer the others, so press those again.` });
    setBusy('');
  }

  async function raidLive() {
    if (!vault) return noVault();
    if (!wallet) return noWallet();
    setBusy('raid'); setOnChain(true); setVerdict({ kind: 'pending', text: 'Look at your wallet. The raid is meant to be refused.' }); island.pending('Raiding the vault', 'Sent for real. It should be refused.');
    try {
      const o = await order({ side: 0, token: TOKEN, amountIn: parseEther('1000') });
      await send(wallet, vault, vaultAbi, 'executeSession', [o, await signOrder(vault, o, key)], undefined, GAS.raid, true);
      log('The raid went through. That should never happen.'); island.failed('The raid went through', 'That should never happen.');
      setVerdict({ kind: 'pending', text: 'The raid went through. That should never happen, so look into it.' });
    } catch (e: any) {
      const no = vaultSaidNo(e), why = sayErr(e);
      log(no ? `Raid refused on chain: ${why}` : `The raid was not sent: ${why}`);
      if (no) { setDid((d) => ({ ...d, real: true })); forReal(e?.txHash, 1); island.blocked('Raid refused', why); } else island.failed('The raid was not sent', why);
      setVerdict(no ? { kind: 'blocked', text: `Refused on chain with ${decodeErr(e)}. The cold chamber did not move.` } : { kind: 'pending', text: `The raid was not sent. ${why}` });
    } finally { setBusy(''); }
  }

  async function tradeInside() {
    if (!vault) return noVault();
    if (!wallet) return noWallet();
    setBusy('cap'); setOnChain(true); setVerdict({ kind: 'pending', text: 'Look at your wallet. First the buy, then the sale.' }); island.pending('Trading inside the limits', 'One buy, then one sell.');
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
      setDid((d) => ({ ...d, real: true })); forReal(h);
      log('Round trip inside the limits. The skim is in the cold chamber.', explorerTx(h)); island.mined('Allowed and skimmed', h);
    } catch (e: any) { setVerdict({ kind: 'pending', text: `The trade did not go through. ${sayErr(e)}` }); log('Trade failed: ' + sayErr(e)); island.failed('Trade failed', sayErr(e)); }
    finally { setBusy(''); setBeat((b) => b + 1); }
  }

  // The answer shows next to the button that asked for it.
  const says = <p className={`df-verdict ${verdict?.kind ?? ''}`} aria-live="polite">{verdict?.text ?? 'What the vault says will show up here.'}</p>;

  const tryAll = <><button className="primary" onClick={attemptAll} disabled={!!busy}>{busy === 'all' ? 'Robbing the vault' : `Try all ${list.length} ways to rob it`}</button><p>Or press them one at a time.</p></>;
  const prize = live ? okb(live.cold) : '…', round = useRound().on, worth = prizeWorth(live ? Number(formatEther(live.cold)) : 0), gone = !!live && live.cold < parseEther('0.01'), held = !!live && !gone;
  const robbed = gone && (round || !!ROUND_RESULT);   // it left before the end, so this is no moment to sell anybody a vault

  const reward = bounty && !own ? ` The ${BOUNTY.winners} most useful test reports get $${BOUNTY.prize} each.` : '';
  const ways = <div>
    {!own && <button className="primary" onClick={() => { seen('/rob/make-own'); toCreate(); }}>Make my own vault</button>}
    {bounty && <button onClick={() => go('/bounty')}>Test Sluice for ${BOUNTY.prize}</button>}
    {!own && <button onClick={() => go('/guide')}>Show me how</button>}
  </div>;

  return (
    <div className="df-arena" id="arena">
      <div>
        <h3>{!open ? 'Rob your own vault' : held ? 'There is real money in here' : 'This is a real vault on X Layer'}</h3>
        {open && <p className="df-prize"><b>{prize} <small>OKB</small></b><span>{!live ? 'Reading the savings from X Layer.' : gone ? 'The money is out of this vault now.' : `${round && worth ? `Worth about ${worth}. ` : ''}Get it out and you keep it.`}</span></p>}
        {open && <RoundClock />}
        {open && <button type="button" className="df-tolocks" onClick={() => document.querySelector('.hs')?.scrollIntoView({ block: 'start', behavior: 'smooth' })}>Go to the locks</button>}
        <p>{open
          ? <>This is the private key of its trading bot. We printed it on purpose. <a href={explorerAddr(open.vault)} target="_blank" rel="noreferrer">See the vault on X Layer</a>.</>
          : 'Pretend this session key leaked. It is the one this browser made for your vault. It holds no OKB, and nothing it signs can reach the cold chamber.'}</p>
        <p className="df-key mono">{open ? open.key : address}</p>
        {now && <p className="df-now" role="status">{now.text}</p>}
        {ARENA && own && <Choice label="Which vault to rob" value={where} onChange={(v) => { setWhere(v); setVerdict(null); setSaid({}); }} options={[['public', 'The public one'], ['own', 'Your own']] as const} />}
      </div>
      {open ? <section className="df-turnbox">
        <h4>How to win</h4>
        <ol className="df-how"><li><b>Open the three locks.</b> It is free and you need no wallet. They can be opened, and they earn you a card. They do not open the money.</li><li><b>Then break the real vault.</b> There is no secret combination and no hidden clue. The ten ways on this page are what a thief would try first, and so far the vault has refused them all. To win, find a real hole in <a href="https://github.com/0xdopewilly/sluice/tree/main/contracts/src/sluice" target="_blank" rel="noreferrer">the contract</a>. Sending it takes a wallet with a few cents of OKB.</li><li><b>Keep it.</b> The contract pays you on the spot. No forms and no questions. {gone ? 'The money is out right now.' : 'The first one out takes the money.'} Then post it on X and tag <a href="https://x.com/sentinel_dapper" target="_blank" rel="noreferrer">@sentinel_dapper</a>, so everyone knows who did it.</li></ol>
        <p>{round ? gone ? 'The savings are not in the vault any more. X Layer shows where they went.' : `You have until ${endsHere()} on your clock. If nobody gets it out, we take the money back with the cold key.` : ROUND_RESULT ? <>The first round is over. For 24 hours real OKB was in here with the key printed above. It started at $25, we raised it to $50, and nobody got it out. Then we took it back with the cold key. <a href={explorerTx(ROUND_RESULT.tx)} target="_blank" rel="noreferrer">See it on X Layer</a>.{held && ' There is a little OKB in here again, so you can still try.'}</> : !live ? 'The 24 hours are over. This page is asking X Layer what is left inside.' : worth === '$50' ? 'The 24 hours are over, and the savings are still in there. The vault held. We take the money back with the cold key now.' : gone ? 'The 24 hours are over. X Layer shows where the money went. You can still open the locks and earn a card.' : 'The 24 hours are over, and we may take the money back with the cold key at any time. Whatever is still in there is yours if you get it out.'}</p>
        {rank >= 0 ? <button onClick={toCard}>{me.opened ? 'See your card' : 'You earned a card. Open it'}</button> : <CardTease name={me.name} />}
      </section> : <section className="df-turnbox"><h4><Turn n={1} done={did.free} /> Try it for free</h4><p>No wallet needed, and nothing is sent. The real contract answers each one.</p>{tryAll}</section>}
      {open && <Heist vault={open.vault} botKey={open.key} info={info} from={account ?? address} me={me} setMe={setMe} inside={inside} prize={prize} onSkip={toMoney} toMoney={toMoney} onOpen={() => setDid((d) => ({ ...d, free: true }))} />}
      {open && <RobberPack me={me} setMe={setMe} held={held} onMake={own || robbed ? undefined : () => { seen('/rob/make-own'); toCreate(); }} />}
      {open && inside && <div className="df-money" id="money">
        <div><h3>The money</h3><p>{gone ? 'The money is out now, but the vault still answers. Use whatever you like.' : `${held ? `${prize} OKB, still in there. ` : ''}Use whatever you like. If the vault ever says yes, the savings are yours.`}</p></div>
        <section className="df-turnbox">{tryAll}</section>
      </div>}
      {inside && <AttackBoard list={list} said={said} busy={!!busy} onTry={attempt} />}
      {inside && !onChain && says}
      {(did.free || did.real) && !robbed && (!own || bounty) && <div className="df-next">
        {own ? <p>You just attacked a vault. Now help us test one.</p>
          : <div className="df-pitch"><h4>Now make your own</h4><p>You had this bot's key{held ? ', and its savings stayed where they were' : ''}. {NO_BOT}{reward}</p></div>}
        {ways}
      </div>}
      {open && inside && <section className="df-turnbox df-plan">
        <h4><Turn n={1} done={me.plan} /> Plan your own robbery</h4>
        <Plan vault={open.vault} botKey={open.key} most={live ? Number(formatEther(live.cold)) : 0.01} account={account} busy={!!busy} onSaid={(s) => { if (s.state === 'no') { setDid((d) => ({ ...d, free: true })); count('plan'); } }} />
      </section>}
      {inside && <section className="df-turnbox df-real">
        <h4><Turn n={2} done={did.real} /> Now for real</h4>
        <p>{wallet
          ? `Each costs less than a cent in gas. The raid is meant to fail, so your wallet may warn you. The trade asks you to confirm twice, and it spends the vault's money${open ? ', not yours. Part of the sale goes into the savings, so every trade makes the prize bigger' : ''}.`
          : 'Connect a wallet with a few cents of OKB on X Layer. You pay the gas and nothing else.'}</p>
        <div className="df-moves">
          {!wallet && <button className="primary df-connect" onClick={connect}>Connect a wallet</button>}
          <button onClick={raidLive} disabled={!wallet || !!busy}>{busy === 'raid' ? 'Raiding' : 'Raid it on chain'}</button>
          <button onClick={tradeInside} disabled={!wallet || !!busy || now?.open === false}>{busy === 'cap' ? 'Trading' : 'Trade inside the limits'}</button>
        </div>
      </section>}
      {onChain && says}
      {open && inside && !robbed && (!own || bounty) && <div className="df-next df-end"><p>{own ? 'That was the last way in. Now help us test your own vault.' : `That was the last way in. ${NO_BOT}${reward}`}</p>{ways}</div>}
      {open && me.opened && did.real && rank === 3 && <p className="df-up" role="status">Your rank is {RANKS[3].name}. <button className="linkbtn" onClick={toCard}>See your card</button></p>}
    </div>
  );
}
