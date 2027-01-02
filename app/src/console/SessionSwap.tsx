import { useEffect, useMemo, useRef, useState } from 'react';
import { Scan } from '../fx/Scan';
import { type Address, formatEther, formatUnits, parseEther } from 'viem';
import { linkedCoin, pumpUrl, readCoin } from '../pump';
import { ADDR, chainTime, policyAbi, pub, vaultAbi, KNOWN_TOKENS, MAX_MARKETS, ORDER_TTL, PQ_TTL, explorerTx, explorerAddr, registerActionHash, type Grant } from '../chain';
import { roundTrip } from '../roundTrip';
import { signWarm, WrongKey, getSessionKey, signOrder, send, readPool, quote as quoteOf, leastOut, spotPrice, marketAround, canBand, tokenMeta, balanceOf, madeByAnother, justLanded, GAS, type Order, type Pool } from '../actions';
import { sayErr, type ConsoleProps } from '../site';
import type { StepId } from '../bounty';
import { LimitSlider } from '../fx/LimitSlider';
import { Choice } from '../fx/Choice';
import { Stops, type Stop } from '../fx/Stops';
import { okb, useSessionsCovered, type SessionInfo } from './session';
import { keepReading } from './keepReading';
import { amount, coinsOf, keepCoins, type Money } from './vaultMoney';
import { island, reasonOf } from './tx';
import { More } from './More';
import { KeyAway, useWarm } from './useWarm';
import '../styles/console-session.css';

const HOURS = [[1, '1 hour'], [24, '24 hours'], [168, '7 days']] as const;
const SLIPS = [[1, '1%'], [3, '3%'], [5, '5%'], [15, '15%']] as const;
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const THIN = parseEther('5');   // under this a pool is mostly empty: most new coins on X Layer are
/* WOKB for one whole token, in plain digits. */
const perToken = (price: bigint, decimals: number) => (Number(price) * 10 ** decimals / 1e42).toLocaleString('en', { maximumSignificantDigits: 3 });

type TokenInfo = { symbol: string; decimals: number; real?: string; pool: Pool };
type Band = { min: bigint; max: bigint };
type Hot = { free: bigint; cap: bigint; held: bigint };   // what the bot can use, the most the hot side keeps, and the coin it holds now
const wei = (s: string) => { try { return parseEther(s || '0'); } catch { return null; } };
/* The vault has no such function, so it is an older one. Any other failure is the network, and is asked again. */
const GONE = (e: unknown) => /returned no data|reverted/i.test(String((e as Error)?.message));
/* Every amount starts at the lowest that still works, so a first try cannot cost much. Larger is a choice. */
const LOW = { fund: '0.002', daily: '0.01', perTx: '0.01', trade: '0.001' }, LOW_BIG = { fund: '0.5', daily: '1', perTx: '1', trade: '0.5' };

/* Trade. Two stops on one line: start the bot, trade. One press starts it: the limits are signed, and the bot gets its OKB.
   Everything it may do is read out in a sentence before that press, and anybody who wants other limits opens them there. */
type StopId = 'start' | 'trade';

export function SessionSwap({ wallet, account, connect, vault, warmUnlocked, setWarmUnlocked, log, toCreate, toKey, info, money, step }: ConsoleProps & {
  toCreate: () => void; /** Where the Recovery Card makes a new everyday key. */ toKey: () => void;
  info: SessionInfo | null; money: Money | null; /** The step the guide is on, while it is on. */ step?: StepId;
}) {
  const session = useMemo(() => getSessionKey(), []);
  const [fundOkb, setFundOkb] = useState(LOW.fund);
  const [dailyOkb, setDailyOkb] = useState(LOW.daily);
  const [perTxOkb, setPerTxOkb] = useState(LOW.perTx);
  const [costs, setCosts] = useState<Record<string, number>>({});   // what buying and selling a coin once costs, in percent
  const [tokens, setTokens] = useState<Address[]>(() => coinsOf(vault));   // what the next session may trade
  const [token, setToken] = useState<Address>(() => coinsOf(vault).at(-1)!);
  useEffect(() => { if (vault) keepCoins(vault, tokens); }, [vault, tokens]);
  const [offered] = useState(linkedCoin);   // the link that opened this page can suggest a coin
  const [paste, setPaste] = useState(offered ? pumpUrl(offered) : '');
  const [badToken, setBadToken] = useState('');
  const [bandPct, setBandPct] = useState('10');   // 5 is so tight that a small coin often leaves it before you can sell
  const [hours, setHours] = useState<number>(24);
  const [hot, setHot] = useState<Hot | null>(null);
  const [slip, setSlip] = useState<number>(3);
  const [meta, setMeta] = useState<Record<string, TokenInfo>>({});
  const [band, setBand] = useState<Band | 'old' | null>(null);   // what the vault holds for this key and token
  const [tradeOkb, setTradeOkb] = useState(LOW.trade);
  const [busy, setBusy] = useState('');
  const [beat, setBeat] = useState(0);
  // Between a confirmed transaction and the next reading, the page still shows the old amounts. No button pays in that gap.
  // The amounts are read here and the bot's state one level up, so both have to be new.
  const [oldHot, setOldHot] = useState(false), [oldInfo, setOldInfo] = useState<SessionInfo | null | 'none'>('none'), shown = useRef(info);
  useEffect(() => { shown.current = info; }, [info]);
  const stale = oldHot || info === oldInfo;
  const [did, setDid] = useState<StepId | null>(null);   // the guide's step that was just paid for
  const landed = () => { setOldHot(true); setOldInfo(shown.current); setBeat((b) => b + 1); };
  const [picked, setPicked] = useState<StopId | null | 'none'>(null);   // a stop the person opened for themselves
  // A vault of another wallet can be a trap: whoever kept its card can empty it. Ask before any money goes in.
  const [foreign, setForeign] = useState<boolean | null>(null), [mineAnyway, setMineAnyway] = useState(false);   // null: X Layer has not said yet
  useEffect(() => {
    setForeign(null); setMineAnyway(false);
    if (account && vault) return keepReading((at) => madeByAnother(account, vault, at), setForeign, true);
  }, [account, vault]);
  const trusted = foreign === false || mineAnyway;
  // The vault's own session policy says how big it may trade. Vaults made before the evening of Jan 1 2027 (UTC) also prepay a Fusebox fee through it.
  const [policy, setPolicy] = useState<{ at: Address; most: bigint }>({ at: ADDR.policy, most: parseEther('2') });
  useEffect(() => {
    if (!vault) return;
    return keepReading(async (block) => {
      try {
        const at = await pub.readContract({ address: vault, abi: vaultAbi, functionName: 'fusePolicy', blockNumber: block });
        return { at, most: await pub.readContract({ address: at, abi: policyAbi, functionName: 'maxDailyCap', blockNumber: block }) };
      } catch (e) { if (GONE(e)) return null; throw e; }   // an older vault: the vault still refuses anything over its limit
    }, (p) => {
      if (!p) return;
      setPolicy(p);
      if (p.most > parseEther('2')) { setDailyOkb(LOW_BIG.daily); setPerTxOkb(LOW_BIG.perTx); setFundOkb(LOW_BIG.fund); setTradeOkb(LOW_BIG.trade); }
    }, true);
  }, [vault]);
  const big = policy.most > parseEther('2');
  const covered = useSessionsCovered(policy.at, beat);
  const need = () => { island.failed(vault ? 'No wallet connected' : 'No vault yet', vault ? 'Connect a wallet to send this.' : 'Create a vault first.'); log(vault ? 'Connect a wallet first.' : 'Create a vault first.'); };

  useEffect(() => {
    if (!vault) { setHot(null); return; }
    return keepReading((at) => Promise.all([
      pub.readContract({ address: vault, abi: vaultAbi, functionName: 'hotAvailable', blockNumber: at }) as Promise<bigint>,
      pub.readContract({ address: vault, abi: vaultAbi, functionName: 'hotCap', blockNumber: at }) as Promise<bigint>,
      balanceOf(token, vault, at),
    ]), ([free, cap, held]) => { setHot({ free, cap, held }); setOldHot(false); });
  }, [vault, token, beat]);
  async function readToken(t: Address): Promise<TokenInfo> {
    const [m, pool] = await Promise.all([tokenMeta(t), readPool(t)]);
    const known = KNOWN_TOKENS.find((k) => k.address === t);
    const it = { ...m, symbol: known?.symbol ?? m.symbol, pool };
    setMeta((all) => ({ ...all, [t]: it }));
    return it;
  }
  // The first price, tried again until it arrives. Nothing can be signed before it is on screen.
  useEffect(() => {
    let t = 0, on = true;
    const read = () => { Promise.all(tokens.map(readToken)).catch(() => { if (on) t = window.setTimeout(read, 3000); }); };
    read();
    return () => { on = false; clearTimeout(t); };
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  // A small coin can leave its price range in minutes, so a running bot keeps an eye on it. The amounts on screen follow.
  const running = info?.state === 'live';
  useEffect(() => {
    if (!running) return;
    const h = setInterval(() => { if (!document.hidden) readToken(token).catch(() => {}); }, 20_000);
    return () => clearInterval(h);
  }, [running, token]);
  useEffect(() => {
    setBand(null);
    if (vault) return keepReading<Band | 'old'>((at) => pub.readContract({ address: vault, abi: vaultAbi, functionName: 'bandOf', args: [session.address, token], blockNumber: at })
      .then(([min, max]) => ({ min, max }), (e) => { if (GONE(e)) return 'old'; throw e; }), setBand, true);
  }, [vault, token, beat]);
  async function addToken() {
    const got = readCoin(paste);
    if (typeof got === 'string') return setBadToken(got);
    const t = got.coin;
    if (tokens.includes(t)) return setBadToken('That token is already on the list.');
    if (tokens.length >= MAX_MARKETS) return setBadToken(`A session can hold ${MAX_MARKETS} tokens at most.`);
    try {
      const { pool } = await readToken(t);
      if (!pool.exists) return setBadToken('That coin has no WOKB pool on the exchange our vaults use, so it cannot be traded here.');
      if (!canBand(marketAround(t, spotPrice(pool), 95))) return setBadToken('The vault cannot hold a safe price range for that token.');
      const cost = await roundTrip(t);   // buys and sells it twice in a simulation, now and at a worse moment
      if (cost === 'stuck') return setBadToken('A vault could buy this coin and then not be able to sell it. The coin trades its own tax in the middle of every sale, and the pool refuses. Pick another coin.');
      if (cost === 'sometimes') return setBadToken('A vault can sell this coin at some moments and not at others. The coin saves up its own tax and trades it in the middle of a sale, and then the pool refuses. Pick another coin.');
      setCosts((all) => ({ ...all, [t]: cost }));
      setTokens([...tokens, t]); setToken(t); setPaste(''); setBadToken('');
    } catch { setBadToken('That token could not be read. Try again.'); }
  }
  async function fund() {
    if (!wallet || !vault) return need();
    if (!trusted && foreign === null) return island.failed('X Layer did not answer', 'We could not check who made this vault, so nothing was sent. Try again in a moment.');
    if (!trusted) return island.failed('Another wallet made this vault', 'If you made its card yourself, tick the box above the button.');
    setBusy('fund'); island.pending('Giving the bot OKB', `${fundOkb} OKB into the vault`);
    try { const h = await send(wallet, vault, vaultAbi, 'depositHotNative', [], parseEther(fundOkb || '0')); log(`The bot got ${fundOkb} OKB`, explorerTx(h)); island.mined('The bot has its OKB', h); setDid('funded'); landed(); setPicked(null); }
    catch (e: any) { log('Funding failed: ' + reasonOf(e)); island.failed('Funding failed', reasonOf(e)); } finally { setBusy(''); }
  }
  async function register(): Promise<boolean> {
    if (!wallet || !vault) { need(); return false; }
    if (band === 'old') { island.failed('This vault is from an older version', 'Create a new vault to run a bot. Withdraw still opens this one.'); return false; }
    setBusy('register'); island.signing('Signing with ML-DSA-65', 'Your everyday key signs the limits.');
    try {
      // Read every price again right before signing, so the range is set around the price as it is now.
      const markets = await Promise.all(tokens.map(async (t) => {
        const { pool, symbol } = await readToken(t);
        if (!pool.exists) throw new Error(`${symbol} has no WOKB pool any more. Take it off the list.`);
        const m = marketAround(t, spotPrice(pool), Number(bandPct));
        if (!canBand(m)) throw new Error(`${symbol} has a price the vault cannot hold a safe range for. Take it off the list.`);
        return m;
      }));
      const now = await chainTime();
      // Ten minutes under the 7-day limit, so a slow confirmation cannot push it over.
      const grant: Grant = { sessionKey: session.address, dailyCap: parseEther(dailyOkb), perTxCap: parseEther(perTxOkb), expiry: now + BigInt(hours * 3600 - (hours === 168 ? 600 : 0)), markets };
      const until = now + BigInt(PQ_TTL);
      const digest = await pub.readContract({ address: vault, abi: vaultAbi, functionName: 'pqDigest', args: [1, until, registerActionHash(grant)] });
      const { pk, sig } = await signWarm(vault, digest);
      island.pending('Switching the bot on');
      const h = await send(wallet, vault, vaultAbi, 'registerSession', [pk, sig, grant, until], undefined, GAS.registerSession(markets.length));
      log('The bot is on. X Layer checked your ML-DSA-65 signature and the limits.', explorerTx(h)); island.mined('The bot is on', h); landed(); setPicked(null); return true;
    } catch (e: any) { if (e instanceof WrongKey) setWarmUnlocked(false); log('The bot is not on: ' + sayErr(e)); island.failed('The bot is not on', sayErr(e)); return false; } finally { setBusy(''); }
  }
  async function swap(side: 0 | 1, nonce: bigint) {
    if (!wallet || !vault) return need();
    setBusy(side === 0 ? 'buy' : 'sell'); island.pending(side === 0 ? 'Buying' : 'Selling');
    try {
      const [amountIn, t, deadline] = await Promise.all([side === 0 ? parseEther(tradeOkb || '0') : balanceOf(token, vault), readToken(token), chainTime(ORDER_TTL)]);
      if (amountIn === 0n) throw new Error(side === 0 ? 'Set a trade size first.' : `The vault holds no ${t.symbol}.`);
      if (!t.pool.exists) throw new Error('That token has no WOKB pool.');
      const order: Order = { side, token, amountIn, amountOutMin: leastOut(quoteOf(t.pool, side, amountIn), slip), orderNonce: nonce, deadline };
      const sig = await signOrder(vault, order);
      const h = await send(wallet, vault, vaultAbi, 'executeSession', [order, sig]);
      log(side === 0 ? 'Bought. The bot key signed the order.' : 'Sold. A part went into your savings.', explorerTx(h)); island.mined(side === 0 ? 'Bought' : 'Sold, and a part is saved', h); if (step === (side === 0 ? 'bought' : 'sold')) setDid(step); landed();
    } catch (e: any) { log(`${side === 0 ? 'Buy' : 'Sell'} failed: ` + sayErr(e)); island.failed(side === 0 ? 'Buy failed' : 'Sell failed', sayErr(e)); } finally { setBusy(''); }
  }

  // The same two rules the vault applies to a buy, read out before you press it.
  const size = wei(tradeOkb), adding = wei(fundOkb), dailyWei = wei(dailyOkb), perTxWei = wei(perTxOkb);
  const live = info?.state === 'live' ? info : null;
  const dec = meta[token]?.decimals ?? 18;
  const checks = live && size !== null ? [
    { ok: size <= live.perTx, yes: `Inside the ${okb(live.perTx)} OKB limit per trade`, no: `Over the ${okb(live.perTx)} OKB limit per trade` },
    ...(hot ? [{ ok: size <= hot.free, yes: `The bot has ${okb(hot.free)} OKB`, no: `The bot has only ${okb(hot.free)} OKB. ${hot.held > 0n ? 'Sell first' : 'Give it more first'}` }] : []),
    { ok: size <= live.daily - live.spent, yes: `Fits in the ${okb(live.daily - live.spent)} OKB left today`, no: `Only ${okb(live.daily > live.spent ? live.daily - live.spent : 0n)} OKB is left today` },
    ...(band && band !== 'old' ? [band.max === 0n
      ? { ok: false, yes: '', no: 'The bot is not allowed to trade this coin. Change its limits to add it' }
      : { ok: true, yes: `Sells at ${perToken(band.min, dec)} WOKB or more, buys at ${perToken(band.max, dec)} or less`, no: '' }] : []),
  ] : [];
  const nameOf = (t: Address) => meta[t]?.symbol ?? KNOWN_TOKENS.find((k) => k.address === t)?.symbol ?? short(t);
  const priced = tokens.every((t) => meta[t]?.pool.exists);
  const range = (t: TokenInfo) => { const m = marketAround(token, spotPrice(t.pool), Math.min(99, Number(bandPct) || 0)); return `${t.symbol} is at ${perToken(spotPrice(t.pool), t.decimals)} WOKB. The bot can sell it at ${perToken(m.minPrice, t.decimals)} or more and buy it at ${perToken(m.maxPrice, t.decimals)} or less.`; };
  const bandOk = Number(bandPct) > 0 && Number(bandPct) < 100;
  // Has the coin left the range that was signed? Then the vault refuses the trade, and only a new range helps.
  const spot = meta[token]?.pool.exists ? spotPrice(meta[token].pool) : null;
  const moved = !!live && !!band && band !== 'old' && band.max > 0n && spot !== null && ((hot?.held ?? 0n) > 0n ? spot * 996n < band.min * 1000n : spot * 1004n > band.max * 1000n);
  const limitsOk = bandOk && !!dailyWei && !!perTxWei && perTxWei <= dailyWei && dailyWei <= policy.most;
  const overflow = hot && adding ? hot.free + adding - hot.cap : 0n;   // what would go straight into the savings
  // What the guide lights next (see Coach). Nothing here changes what a button does.
  const setup = !live || moved, holding = (hot?.held ?? 0n) > 0n, canBuy = !!live && checks.every((c) => c.ok);

  // Which stop is next? The guide decides while it is on. Otherwise the person may open either of them.
  const least = parseEther(big ? LOW_BIG.trade : LOW.trade), low = !!vault && !!hot && !holding && hot.free < (step && size ? size : least);
  const asked = step === 'funded' && did !== 'funded', paid = !!step && did === step;
  const want: StopId | null = !vault ? 'start' : !info || !hot ? null : setup || low || asked ? 'start' : 'trade';
  useEffect(() => { setPicked(null); }, [want]);
  const open = step || picked === null ? want : picked === 'none' ? null : picked;

  // One press: open the everyday key, sign the limits, give the bot its OKB. Whatever is already done is left out.
  const warm = useWarm({ vault, open: warmUnlocked, setOpen: setWarmUnlocked, log }), [starting, setStarting] = useState(false);
  const asks = low || asked, gated = asks && !trusted;
  /* A page that was reloaded while a payment was on its way still shows the amount from before it. Look once more before paying again. */
  async function paidAlready(): Promise<boolean> {
    if (!vault || !hot) return false;
    const free = await (pub.readContract({ address: vault, abi: vaultAbi, functionName: 'hotAvailable', blockNumber: justLanded() }) as Promise<bigint>).catch(() => null);
    if (free === null || free <= hot.free) return false;
    log('The bot has its OKB already, so nothing more was sent.'); island.mined('The bot has its OKB already'); landed(); return true;
  }
  async function start(sign: boolean, give: boolean, more = false) {
    if (!wallet || !vault) return need();
    setStarting(true);
    try { if (sign && !((await warm.unlock()) && (await register()))) return; if (give && (more || !(await paidAlready()))) await fund(); } finally { setStarting(false); }
  }
  const canSign = warm.ready && limitsOk && priced && covered !== 0;
  const canStart = !(starting || busy === 'register' || busy === 'fund') && !stale && !gated && (!setup || canSign) && (!asks || !!adding);   // the button and the Enter key obey the same rule

  const warnings = (list: Address[]) => <>
    {list.filter((t) => costs[t] >= 2).map((t) => <p key={`c${t}`} className="sw-note" role="status">{nameOf(t)} takes a tax. Buying it and selling it again costs about {costs[t].toFixed(1)}% right now.</p>)}
    {list.filter((t) => meta[t]?.pool.exists && meta[t].pool.wokb < THIN).map((t) => <p key={`t${t}`} className="cv-error sw-thin" role="alert">The {nameOf(t)} pool holds only {Number(formatEther(meta[t].pool.wokb)).toFixed(3)} WOKB. Even a small buy there moves the price a lot, and you may not get your OKB back.</p>)}
  </>;

  const hoursOf = HOURS.find(([h]) => h === hours)![1], names = tokens.map(nameOf).join(', ');
  const may = <p className="sw-may">It may spend up to <b>{dailyOkb || '0'} OKB a day</b>{perTxOkb !== dailyOkb && <>, {perTxOkb || '0'} a trade,</>} on <b>{names}</b>, while the price stays within {bandPct || '0'}% of now. After <b>{hoursOf}</b> it stops by itself.</p>;
  const limits = (
    <div className="sw-setup">
      <div className="sw-limits">
        <LimitSlider label="Most per day" value={dailyOkb} onChange={setDailyOkb} min={big ? 1 : 0.01} max={big ? 200 : 2} step={big ? 1 : 0.01} unit="OKB" />
        <LimitSlider label="Most per trade" value={perTxOkb} onChange={setPerTxOkb} min={big ? 1 : 0.01} max={big ? 200 : 2} step={big ? 1 : 0.01} unit="OKB" />
        <LimitSlider label="Price may move" value={bandPct} onChange={setBandPct} min={5} max={95} step={5} unit="%" />
        <Choice label="It stops by itself after" value={hours} onChange={setHours} options={HOURS} />
      </div>
      <div className="sw-list">
        <h3>Coins it may trade</h3>
        <ul>{tokens.map((t) => (
          <li key={t}>{nameOf(t)}
            {tokens.length > 1 && <button aria-label={`Take ${nameOf(t)} off the list`} onClick={() => { setTokens(tokens.filter((x) => x !== t)); if (token === t) setToken(tokens.find((x) => x !== t)!); }}>×</button>}
          </li>
        ))}</ul>
        <div className="sw-add">
          <input aria-label="Add a coin by its Pump.fun link or its address" placeholder="Paste a Pump.fun link or 0x…" spellCheck={false} value={paste} aria-invalid={!!badToken}
            onChange={(e) => { setPaste(e.target.value); setBadToken(''); }} onKeyDown={(e) => e.key === 'Enter' && addToken()} />
          <button onClick={addToken} disabled={!paste.trim()}>Add</button>
        </div>
        {offered && !tokens.includes(offered) && paste && <p className="sw-at" role="status">The link you opened suggests this coin. <a href={pumpUrl(offered)} target="_blank" rel="noreferrer">Look at it on Pump.fun</a> before you add it. Anyone can make a link like that.</p>}
        {badToken && <p className="cv-error" role="alert">{badToken}</p>}
        {bandOk && tokens.map((t) => <p key={t} className="sw-range">{meta[t]?.pool.exists ? range(meta[t]) : `Reading the price of ${nameOf(t)}.`}</p>)}
      </div>
    </div>
  );
  const wrong = <>
    {warnings(tokens)}
    {!bandOk && <p className="cv-error" role="alert">Set a price range between 1 and 99 percent.</p>}
    {(!dailyWei || !perTxWei) && <p className="cv-error" role="alert">Both limits need an amount above zero.</p>}
    {Number(perTxOkb) > Number(dailyOkb) && <p className="cv-error" role="alert">The limit per trade cannot be more than the limit per day.</p>}
    {Number(dailyOkb) > Number(formatEther(policy.most)) && <p className="cv-error" role="alert">This vault was made for {formatEther(policy.most)} OKB a day at most.</p>}
    {covered === 0 && <p className="sw-note" role="status">New sessions are paused. The prepaid Fusebox fee has run out, so this would fail until it is topped up.</p>}
  </>;
  const purse = <>
    <LimitSlider label="Give it" value={fundOkb} onChange={setFundOkb} min={big ? 0.5 : 0.001} max={big ? 20 : 0.2} step={big ? 0.5 : 0.001} unit="OKB" />
    {hot && overflow > 0n && <p className="cv-error" role="alert">The bot can hold {okb(hot.cap)} OKB at most. {okb(overflow)} OKB of this would go straight into your savings, and only your Recovery Card opens them.</p>}
    {foreign && <div className="sw-foreign">
      <p role="alert">Another wallet made this vault. Anyone with a copy of its Recovery Card can empty it, even after you change the password.</p>
      <label className="chk"><input type="checkbox" checked={mineAnyway} onChange={(e) => setMineAnyway(e.target.checked)} /> I made this Recovery Card myself. Nobody sent it to me.</label>
    </div>}
  </>;
  const doing = starting || busy === 'register' || busy === 'fund', word = busy === 'fund' ? 'Giving it OKB' : 'Starting it';
  const begin = (
    <div className="sw-start">
      {setup && may}
      {setup && <More label="Change the limits or the coin" open={!!offered}>{limits}</More>}
      {setup && wrong}
      {!vault ? <button className="primary" onClick={toCreate}>Create a vault first</button>
        : !account ? <button className="primary" onClick={connect}>Connect wallet</button>
        : setup && warm.away ? <KeyAway toKey={toKey} />
        : <div className="sw-go" data-guide={setup ? (priced ? 'register' : undefined) : paid ? undefined : 'fund'}>
            {asks && purse}
            {setup && warm.field(() => { if (canStart) start(true, asks); })}
            <button className="primary" onClick={() => start(setup, asks)} disabled={!canStart}>{doing ? word : setup ? (priced ? 'Start the bot' : 'Reading the price') : `Give the bot ${fundOkb || '0'} OKB`}</button>
            {asks && <p>{setup ? 'Your wallet asks twice: once for the limits, once for the OKB.' : 'It comes from your wallet.'} You can take the OKB back at any time.</p>}
          </div>}
    </div>
  );
  // It runs already: more OKB, or other limits. Each has its own button, because each is its own transaction.
  const change = (
    <div className="sw-start">
      <div className="sw-go">{purse}<button onClick={() => start(false, true, true)} disabled={!account || doing || stale || !trusted || !adding}>{busy === 'fund' ? word : `Give the bot ${fundOkb || '0'} OKB more`}</button></div>
      <More label="Change the limits or the coin" open={!!offered}>{limits}{may}{wrong}
        {warm.away ? <KeyAway toKey={toKey} /> : <div className="sw-go">{warm.field()}<button onClick={() => start(true, false)} disabled={!account || doing || stale || !canSign}>{busy === 'register' ? 'Signing them' : 'Save the new limits'}</button></div>}
      </More>
    </div>
  );

  // What a trade would give at the last price on screen. The order itself reads the pool again just before it is signed.
  const t = meta[token], coins = (v: bigint) => Number(formatUnits(v, dec)).toLocaleString('en', { maximumSignificantDigits: 5 });
  const buys = t?.pool.exists && size ? quoteOf(t.pool, 0, size) : null, sells = t?.pool.exists && holding ? quoteOf(t.pool, 1, hot!.held) * 9_975n / 10_000n : null;   // our fee is 0.25% of a sale
  const saved = sells !== null && money ? sells * BigInt(money.skim) / 10_000n : null, fails = checks.filter((c) => !c.ok);
  const off = !!vault && !!info && !live;

  const list: Stop[] = [
    {
      id: 'start', title: 'Start the bot', done: !!live && !moved && !low,
      note: moved ? 'The price left the range you signed' : live && low ? 'It is on, and it needs a little OKB' : live ? `It is on. Up to ${okb(live.daily)} OKB a day` : 'One press, and it can trade inside your limits',
      side: want === 'trade' ? 'Change' : undefined,
      body: info?.state === 'killed'
        ? <div className="sw-stopped"><p>You stopped this bot, so every key it had is dead. Your Recovery Card makes a new one, and then you can start a bot again.</p><button className="primary" onClick={toKey}>Make a new key</button></div>
        : band === 'old'
          ? <div className="sw-stopped"><p role="status">This vault is from an older version. It cannot start a new bot, but Withdraw still opens it.</p><button onClick={toCreate}>Create a new vault</button></div>
          : <>
              {moved && <p className="cv-error" role="alert">The price of {nameOf(token)} left the range you signed, so the vault refuses this trade. Start the bot again to sign a new range.</p>}
              {want === 'trade' ? change : begin}
            </>,
    },
    {
      id: 'trade', title: 'Trade', note: 'Buy a coin, sell it, and a part is saved',
      body: (
        <div className="sw-trade">
          <div className="sw-coin">
            {tokens.length > 1 && <Choice label="Coin" value={token} onChange={setToken} options={tokens.map((x) => [x, nameOf(x)] as const)} />}
            <p className="sw-at">{tokens.length === 1 && <b>{nameOf(token)}</b>} <Scan mono href={explorerAddr(token)}>{short(token)}</Scan> <a className="sw-pump" href={pumpUrl(token)} target="_blank" rel="noreferrer">See it on Pump.fun</a></p>
            {t?.real && <p className="sw-at">Its real name on X Layer is {t.real}. {t.symbol} is what that means in English.</p>}
          </div>
          {off && <p className="sw-note" role="status">The bot is off, so it cannot trade yet. Start it above.</p>}
          {warnings([token])}
          <div className="sw-sides">
            <div className="sw-side">
              <h3>Buy</h3>
              <LimitSlider label="Spend" value={tradeOkb} onChange={setTradeOkb} min={big ? 0.5 : 0.001} max={big ? 20 : 0.2} step={big ? 0.5 : 0.001} unit="OKB" />
              <dl>
                <div><dt>The bot gets about</dt><dd>{buys !== null ? <>{coins(buys)} <em>{nameOf(token)}</em></> : t ? 'Nothing' : 'Reading'}</dd></div>
                <div><dt>And never less than</dt><dd>{buys !== null ? coins(leastOut(buys, slip)) : '0'}</dd></div>
              </dl>
              {fails.length > 0 && <ul className="sw-checks">{fails.map((c, i) => <li key={i} className="no">{c.no}</li>)}</ul>}
              <button className={holding ? '' : 'primary'} data-guide={busy === 'buy' || (canBuy && !holding && !stale && !paid) ? 'buy' : undefined} onClick={() => swap(0, BigInt(Date.now()))} disabled={!vault || !size || busy === 'buy' || stale || off || (!!live && !canBuy)}>{busy === 'buy' ? 'Buying' : 'Buy'}</button>
            </div>
            <div className="sw-side">
              <h3>Sell</h3>
              <p className="sw-held"><span>The bot holds</span><strong>{hot ? coins(hot.held) : 'Reading'} <em>{nameOf(token)}</em></strong></p>
              <dl>
                <div><dt>Back to the bot, about</dt><dd>{sells !== null && saved !== null ? amount(sells - saved) : '0'} <em>OKB</em></dd></div>
                <div className="is-saved"><dt>Into your savings, about</dt><dd>{saved !== null ? amount(saved) : '0'} <em>OKB</em></dd></div>
              </dl>
              <button className={holding ? 'primary' : ''} data-guide={busy === 'sell' || (live && holding && !stale && !paid) ? 'sell' : undefined} onClick={() => swap(1, BigInt(Date.now()) + 1n)} disabled={!vault || busy === 'sell' || stale || off || (!!hot && !holding)}>{busy === 'sell' ? 'Selling' : 'Sell all'}</button>
            </div>
          </div>
          <More label="Price safety and what the vault checks">
            <Choice label="Refuse the trade if it returns less than the price on screen by" value={slip} onChange={setSlip} options={SLIPS} />
            {checks.length > 0 ? <ul className="sw-checks">{checks.map((c, i) => <li key={i} className={c.ok ? 'ok' : 'no'}>{c.ok ? c.yes : c.no}</li>)}</ul> : <p>When the bot is on, every limit it must stay inside is listed here.</p>}
            <p>The bot key of this tab is <span className="mono">{session.address.slice(0, 8)}…{session.address.slice(-6)}</span>. It holds no OKB, and it is gone once you close the tab.</p>
          </More>
        </div>
      ),
    },
  ];

  return (
    <section className="sw" data-state={info?.state} data-moved={moved || undefined}>
      <div className="scr-head">
        <h1>Trade</h1>
        <p>{want === null ? 'Reading your vault from X Layer.' : 'Every button here sends a real transaction on X Layer.'}</p>
      </div>
      <Stops rail label="Two steps to a trade" list={list} open={open} onOpen={(id) => setPicked((id as StopId | null) ?? 'none')} />
    </section>
  );
}
