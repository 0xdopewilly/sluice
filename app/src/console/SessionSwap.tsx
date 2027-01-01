import { useEffect, useMemo, useState } from 'react';
import { Scan } from '../fx/Scan';
import { type Address, formatEther, formatUnits, parseEther, isAddress, getAddress } from 'viem';
import { linkedCoin, pumpUrl, readCoin } from '../pump';
import { ADDR, chainTime, policyAbi, pub, vaultAbi, KNOWN_TOKENS, MAX_MARKETS, ORDER_TTL, PQ_TTL, explorerTx, explorerAddr, registerActionHash, type Grant } from '../chain';
import { roundTrip } from '../roundTrip';
import { signWarm, WrongKey, getSessionKey, signOrder, send, readPool, quote as quoteOf, leastOut, spotPrice, marketAround, canBand, tokenMeta, balanceOf, madeByAnother, GAS, type Order, type Pool } from '../actions';
import { sayErr, type ConsoleProps } from '../site';
import { NumberFlow } from '../ui';
import { LimitSlider } from '../fx/LimitSlider';
import { Choice } from '../fx/Choice';
import { SessionStatus, okb, useSession, useSessionsCovered } from './SessionStatus';
import { island, reasonOf } from './tx';
import { NoVault } from './NoVault';
import { Unlock } from './Unlock';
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
/* Every amount starts at the lowest that still works, so a first try cannot cost much. Larger is a choice. */
const LOW = { fund: '0.002', daily: '0.01', perTx: '0.01', trade: '0.001' }, LOW_BIG = { fund: '0.5', daily: '1', perTx: '1', trade: '0.5' };

/* Session and swap. The vault's own reading of the session on top, the two
   things you set up on the left, the trade on the right. */
/* The coins on the list, remembered for each vault, so leaving this screen does not lose them. */
const COINS = 'sluice.coins';
const allCoins = (): Record<string, Address[]> => { try { return JSON.parse(localStorage.getItem(COINS) || '{}'); } catch { return {}; } };
const coinsOf = (vault: Address | null): Address[] => {
  const had = vault && allCoins()[vault.toLowerCase()];
  return Array.isArray(had) && had.length && had.length <= MAX_MARKETS && had.every((t) => isAddress(t, { strict: false })) ? had.map((t) => getAddress(t)) : [KNOWN_TOKENS[0].address];
};

export function SessionSwap({ wallet, account, vault, setVault, warmUnlocked, setWarmUnlocked, log, toCreate }: ConsoleProps & { toCreate: () => void }) {
  const session = useMemo(() => getSessionKey(), []);
  const [fundOkb, setFundOkb] = useState(LOW.fund);
  const [dailyOkb, setDailyOkb] = useState(LOW.daily);
  const [perTxOkb, setPerTxOkb] = useState(LOW.perTx);
  const [costs, setCosts] = useState<Record<string, number>>({});   // what buying and selling a coin once costs, in percent
  const [tokens, setTokens] = useState<Address[]>(() => coinsOf(vault));   // what the next session may trade
  const [token, setToken] = useState<Address>(() => coinsOf(vault).at(-1)!);
  useEffect(() => { if (vault) localStorage.setItem(COINS, JSON.stringify({ ...allCoins(), [vault.toLowerCase()]: tokens })); }, [vault, tokens]);
  const [offered] = useState(linkedCoin);   // the link that opened this page can suggest a coin
  const [paste, setPaste] = useState(offered ? pumpUrl(offered) : '');
  const [badToken, setBadToken] = useState('');
  const [bandPct, setBandPct] = useState('10');   // 5 is so tight that a small coin often leaves it before you can sell
  const [hours, setHours] = useState<number>(1);
  const [hot, setHot] = useState<Hot | null>(null);
  const [slip, setSlip] = useState<number>(3);
  const [meta, setMeta] = useState<Record<string, TokenInfo>>({});
  const [band, setBand] = useState<Band | 'old' | null>(null);   // what the vault holds for this key and token
  const [tradeOkb, setTradeOkb] = useState(LOW.trade);
  const [quote, setQuote] = useState<string>('');
  const [cold, setCold] = useState<string>('');
  const [busy, setBusy] = useState('');
  const [beat, setBeat] = useState(0);
  const info = useSession(vault, session.address, beat);
  // A vault of another wallet can be a trap: whoever kept its card can empty it. Ask before any money goes in.
  const [foreign, setForeign] = useState(false), [mineAnyway, setMineAnyway] = useState(false);
  useEffect(() => {
    let on = true; setForeign(false); setMineAnyway(false);
    if (account && vault) madeByAnother(account, vault).then((x) => on && setForeign(x), () => {});
    return () => { on = false; };
  }, [account, vault]);
  // The vault's own session policy says how big it may trade. Vaults made before the evening of Jan 1 2027 (UTC) also prepay a Fusebox fee through it.
  const [policy, setPolicy] = useState<{ at: Address; most: bigint }>({ at: ADDR.policy, most: parseEther('2') });
  useEffect(() => {
    if (!vault) return;
    let on = true;
    pub.readContract({ address: vault, abi: vaultAbi, functionName: 'fusePolicy' })
      .then(async (at) => { const most = await pub.readContract({ address: at, abi: policyAbi, functionName: 'maxDailyCap' }); if (!on) return;
        setPolicy({ at, most });
        if (most > parseEther('2')) { setDailyOkb(LOW_BIG.daily); setPerTxOkb(LOW_BIG.perTx); setFundOkb(LOW_BIG.fund); setTradeOkb(LOW_BIG.trade); }
      })
      .catch(() => { /* an older vault: the vault still refuses anything over its limit */ });
    return () => { on = false; };
  }, [vault]);
  const big = policy.most > parseEther('2');
  const covered = useSessionsCovered(policy.at, beat);
  const need = () => { island.failed(vault ? 'No wallet connected' : 'No vault yet', vault ? 'Connect a wallet to send this.' : 'Create a vault first.'); log(vault ? 'Connect a wallet first.' : 'Create a vault first.'); };

  useEffect(() => { refreshCold(); }, [vault]);
  useEffect(() => { setQuote(''); }, [token]);   // a quote belongs to one coin
  useEffect(() => {
    let on = true;
    if (!vault) { setHot(null); return; }
    Promise.all([
      pub.readContract({ address: vault, abi: vaultAbi, functionName: 'hotAvailable' }) as Promise<bigint>,
      pub.readContract({ address: vault, abi: vaultAbi, functionName: 'hotCap' }) as Promise<bigint>,
      balanceOf(token, vault),
    ]).then(([free, cap, held]) => on && setHot({ free, cap, held }), () => {});
    return () => { on = false; };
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
  // A small coin can leave its price range in minutes, so a running session keeps an eye on it.
  const running = info?.state === 'live';
  useEffect(() => {
    if (!running) return;
    const h = setInterval(() => { if (!document.hidden) readToken(token).catch(() => {}); }, 20_000);
    return () => clearInterval(h);
  }, [running, token]);
  useEffect(() => {
    let on = true; setBand(null);
    if (vault) pub.readContract({ address: vault, abi: vaultAbi, functionName: 'bandOf', args: [session.address, token] })
      .then(([min, max]) => on && setBand({ min, max }), (e) => on && /returned no data|reverted/i.test(String(e?.message)) && setBand('old'));
    return () => { on = false; };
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
  async function refreshCold() {
    if (!vault) return;
    const c = await pub.readContract({ address: vault, abi: vaultAbi, functionName: 'coldBalance' }) as bigint;
    setCold(formatEther(c));
  }
  async function doQuote() {
    try {
      const t = await readToken(token), out = quoteOf(t.pool, 0, parseEther(tradeOkb || '0'));
      const say = (v: bigint) => Number(formatUnits(v, t.decimals)).toLocaleString('en', { maximumSignificantDigits: 6 });
      setQuote(t.pool.exists ? `${say(out)} ${t.symbol}, and never less than ${say(leastOut(out, slip))}. The pool holds ${Number(formatEther(t.pool.wokb)).toFixed(3)} WOKB.` : 'This token has no WOKB pool.');
    }
    catch { setQuote('The quote could not be read. Check the token and the amount.'); }
  }
  async function fund() {
    if (!wallet || !vault) return need();
    const other = mineAnyway || !account ? false : foreign || await madeByAnother(account, vault).catch(() => null);
    if (other === null) return island.failed('X Layer did not answer', 'We could not check who made this vault, so nothing was sent. Try again in a moment.');
    if (other) { setForeign(true); return island.failed('Another wallet made this vault', 'If you made its card yourself, tick the box above the button.'); }
    setBusy('fund'); island.pending('Funding the hot side', `${fundOkb} OKB into the vault`);
    try { const h = await send(wallet, vault, vaultAbi, 'depositHotNative', [], parseEther(fundOkb || '0')); log(`Hot side funded with ${fundOkb} OKB`, explorerTx(h)); island.mined('Hot side funded', h); setBeat((b) => b + 1); refreshCold(); }
    catch (e: any) { log('Funding failed: ' + e.message); island.failed('Funding failed', reasonOf(e)); } finally { setBusy(''); }
  }
  async function register() {
    if (!wallet || !vault) return need();
    if (!warmUnlocked) return log('Unlock the warm key first.');
    if (band === 'old') return island.failed('This vault is from an older version', 'Create a new vault to run a session. The Defend screen still opens this one.');
    setBusy('register'); island.signing('Signing with ML-DSA-65', 'The warm key signs the session limits.');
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
      island.pending('Registering the session');
      const h = await send(wallet, vault, vaultAbi, 'registerSession', [pk, sig, grant, until], undefined, GAS.registerSession(markets.length));
      log('Session registered. ML-DSA-65 verified on chain, limits checked by the session policy.', explorerTx(h)); island.mined('Session registered', h); setBeat((b) => b + 1);
    } catch (e: any) { if (e instanceof WrongKey) setWarmUnlocked(false); log('Registering failed: ' + sayErr(e)); island.failed('Session not registered', sayErr(e)); } finally { setBusy(''); }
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
      log(side === 0 ? 'Bought. The session key signed the order.' : 'Sold. The skim is in the cold chamber.', explorerTx(h)); island.mined(side === 0 ? 'Bought' : 'Sold and skimmed', h); setBeat((b) => b + 1);
      refreshCold();
    } catch (e: any) { log(`${side === 0 ? 'Buy' : 'Sell'} failed: ` + sayErr(e)); island.failed(side === 0 ? 'Buy failed' : 'Sell failed', sayErr(e)); } finally { setBusy(''); }
  }

  // The same two rules the vault applies to a buy, read out before you press it.
  const size = wei(tradeOkb), adding = wei(fundOkb), dailyWei = wei(dailyOkb), perTxWei = wei(perTxOkb);
  const live = info?.state === 'live' ? info : null;
  const dec = meta[token]?.decimals ?? 18;
  const checks = live && size !== null ? [
    { ok: size <= live.perTx, yes: `Inside the ${okb(live.perTx)} OKB limit per trade`, no: `Over the ${okb(live.perTx)} OKB limit per trade` },
    ...(hot ? [{ ok: size <= hot.free, yes: `The hot side holds ${okb(hot.free)} OKB`, no: `The hot side holds only ${okb(hot.free)} OKB. ${hot.held > 0n ? 'Sell first' : 'Fund it first'}` }] : []),
    { ok: size <= live.daily - live.spent, yes: `Fits in the ${okb(live.daily - live.spent)} OKB left today`, no: `Only ${okb(live.daily > live.spent ? live.daily - live.spent : 0n)} OKB is left today` },
    ...(band && band !== 'old' ? [band.max === 0n
      ? { ok: false, yes: '', no: 'This session was not signed for this token' }
      : { ok: true, yes: `Sells at ${perToken(band.min, dec)} WOKB or more, buys at ${perToken(band.max, dec)} or less`, no: '' }] : []),
  ] : [];
  const nameOf = (t: Address) => meta[t]?.symbol ?? KNOWN_TOKENS.find((k) => k.address === t)?.symbol ?? short(t);
  const priced = tokens.every((t) => meta[t]?.pool.exists);
  const range = (t: TokenInfo) => { const m = marketAround(token, spotPrice(t.pool), Math.min(99, Number(bandPct) || 0)); return `${t.symbol} is at ${perToken(spotPrice(t.pool), t.decimals)} WOKB. The key can sell it at ${perToken(m.minPrice, t.decimals)} or more and buy it at ${perToken(m.maxPrice, t.decimals)} or less.`; };
  const bandOk = Number(bandPct) > 0 && Number(bandPct) < 100;
  // Has the coin left the range that was signed? Then the vault refuses the trade, and only a new range helps.
  const spot = meta[token]?.pool.exists ? spotPrice(meta[token].pool) : null;
  const moved = !!live && !!band && band !== 'old' && band.max > 0n && spot !== null && ((hot?.held ?? 0n) > 0n ? spot * 996n < band.min * 1000n : spot * 1004n > band.max * 1000n);
  const limitsOk = bandOk && !!dailyWei && !!perTxWei && perTxWei <= dailyWei && dailyWei <= policy.most;
  const overflow = hot && adding ? hot.free + adding - hot.cap : 0n;   // what would go straight into the savings
  // What the guide lights next (see Coach). Nothing here changes what a button does.
  const setup = !live || moved, holding = (hot?.held ?? 0n) > 0n, canBuy = !!live && checks.every((c) => c.ok);

  return (
    <section className="sw" data-state={info?.state} data-moved={moved || undefined}>
      <div className="cv-head">
        <h2>Run a session</h2>
        <p>Give a bot a key that can trade inside your limits and nothing else. {vault
          ? <>Working on vault <Scan mono href={explorerAddr(vault)}>{vault.slice(0, 8)}…{vault.slice(-6)}</Scan>.</>
          : ''}</p>
      </div>
      {!vault && <NoVault text="This screen runs a vault, and you do not have one yet. You can still look around and get a live quote." toCreate={toCreate} setVault={setVault} />}

      <SessionStatus info={info} vault={vault} />

      <div className="sw-grid">
        <div className="sw-set">
          <h3><i className="sw-n">1</i> Set the limits</h3>
          <p>The session key <span className="mono">{session.address.slice(0, 8)}…{session.address.slice(-6)}</span> holds no OKB. These limits are enforced by the vault.</p>
          <div className="sw-list">
            <span>Tokens this key may trade</span>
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
            {tokens.filter((t) => costs[t] >= 2).map((t) => <p key={t} className="sw-note" role="status">{nameOf(t)} takes a tax. Buying it and selling it again costs about {costs[t].toFixed(1)}% right now.</p>)}
            {tokens.filter((t) => meta[t]?.pool.exists && meta[t].pool.wokb < THIN).map((t) => <p key={t} className="cv-error sw-thin" role="alert">The {nameOf(t)} pool holds only {Number(formatEther(meta[t].pool.wokb)).toFixed(3)} WOKB. Even a small buy there moves the price a lot, and you may not get your OKB back.</p>)}
          </div>
          <div className="sw-limits" data-guide={setup && warmUnlocked ? 'limits' : undefined}>
          <LimitSlider label="Most per day" value={dailyOkb} onChange={setDailyOkb} min={big ? 1 : 0.01} max={big ? 200 : 2} step={big ? 1 : 0.01} unit="OKB" />
          <LimitSlider label="Most per trade" value={perTxOkb} onChange={setPerTxOkb} min={big ? 1 : 0.01} max={big ? 200 : 2} step={big ? 1 : 0.01} unit="OKB" />
          <LimitSlider label="Price may move" value={bandPct} onChange={setBandPct} min={5} max={95} step={5} unit="%" />
          {bandOk ? tokens.map((t) => <p key={t} className="sw-range">{meta[t]?.pool.exists ? range(meta[t]) : `Reading the price of ${nameOf(t)}.`}</p>) : <p className="cv-error" role="alert">Set a price range between 1 and 99 percent.</p>}
          <Choice label="The session ends after" value={hours} onChange={setHours} options={HOURS} />
          </div>
          {moved && <p className="cv-error" role="alert">The price of {nameOf(token)} left the range you signed, so the vault refuses this trade. Register the session again to sign a new range.</p>}
          {band === 'old' && <p className="sw-note" role="status">This vault is from an older version. It cannot start new sessions, but the Defend screen still opens it.</p>}
          {(!dailyWei || !perTxWei) && <p className="cv-error" role="alert">Both limits need an amount above zero.</p>}
          {Number(perTxOkb) > Number(dailyOkb) && <p className="cv-error" role="alert">The limit per trade cannot be more than the limit per day.</p>}
          {Number(dailyOkb) > Number(formatEther(policy.most)) && <p className="cv-error" role="alert">This vault was made for {formatEther(policy.most)} OKB a day at most.</p>}
          {covered === 0 && <p className="sw-note" role="status">New sessions are paused. The prepaid Fusebox fee has run out, so registering would fail until it is topped up.</p>}
          {warmUnlocked
            ? <button className="primary" data-guide={busy === 'register' || (setup && limitsOk && priced) ? 'register' : undefined} onClick={register} disabled={busy === 'register' || !limitsOk || !priced}>{busy === 'register' ? 'Registering' : 'Register the session'}</button>
            : <Unlock vault={vault} log={log} setWarmUnlocked={setWarmUnlocked} guide={vault && setup ? 'unlock' : undefined} />}
          <h3><i className="sw-n">2</i> Fund the hot side</h3>
          <LimitSlider label="Add" value={fundOkb} onChange={setFundOkb} min={big ? 0.5 : 0.001} max={big ? 20 : 0.2} step={big ? 0.5 : 0.001} unit="OKB" />
          {hot && overflow > 0n && <p className="cv-error" role="alert">This vault keeps {okb(hot.cap)} OKB hot at most. {okb(overflow)} OKB of this would go straight into your savings, and only your Recovery Card opens them.</p>}
          {foreign && <div className="sw-foreign">
            <p role="alert">Another wallet made this vault. Anyone with a copy of its Recovery Card can empty it, even after you change the password.</p>
            <label className="chk"><input type="checkbox" checked={mineAnyway} onChange={(e) => setMineAnyway(e.target.checked)} /> I made this Recovery Card myself. Nobody sent it to me.</label>
          </div>}
          <button data-guide={vault && !holding ? 'fund' : undefined} onClick={fund} disabled={!vault || !adding || busy === 'fund' || (foreign && !mineAnyway)}>{busy === 'fund' ? 'Funding' : 'Fund the hot side'}</button>
        </div>

        <div className="sw-trade">
          <h3><i className="sw-n">3</i> Trade</h3>
          <div className="sw-token">
            <label>Token<select value={token} onChange={(e) => { setToken(e.target.value as Address); }}>
              {tokens.map((t) => <option key={t} value={t}>{nameOf(t)}</option>)}
            </select></label>
            <p className="sw-at">Contract <Scan mono href={explorerAddr(token)}>{short(token)}</Scan> <a className="sw-pump" href={pumpUrl(token)} target="_blank" rel="noreferrer">See it on Pump.fun</a></p>
            {meta[token]?.real && <p className="sw-at">Its real name on X Layer is {meta[token].real}. {meta[token].symbol} is what that means in English.</p>}
          </div>
          <LimitSlider label="Trade size" value={tradeOkb} onChange={(v) => { setTradeOkb(v); setQuote(''); }} min={big ? 0.5 : 0.001} max={big ? 20 : 0.2} step={big ? 0.5 : 0.001} unit="OKB" />
          <Choice label="Refuse the trade if it returns less than the quote by" value={slip} onChange={(v) => { setSlip(v); setQuote(''); }} options={SLIPS} />
          {checks.length > 0 && (
            <ul className="sw-checks">{checks.map((c, i) => <li key={i} className={c.ok ? 'ok' : 'no'}>{c.ok ? c.yes : c.no}</li>)}</ul>
          )}
          <div className="sw-quote"><button onClick={doQuote}>Get a quote</button><span aria-live="polite">{quote || 'Reads the live pool. Costs nothing.'}</span></div>
          <div className="sw-sides">
            <button className="primary" data-guide={busy === 'buy' || (canBuy && !holding) ? 'buy' : undefined} onClick={() => swap(0, BigInt(Date.now()))} disabled={!vault || !size || busy === 'buy' || (!!live && !canBuy)}>{busy === 'buy' ? 'Buying' : 'Buy'}</button>
            <button data-guide={busy === 'sell' || (live && holding) ? 'sell' : undefined} onClick={() => swap(1, BigInt(Date.now()) + 1n)} disabled={!vault || busy === 'sell'}>{busy === 'sell' ? 'Selling' : 'Sell all and skim'}</button>
          </div>
          <div className="sw-cold"><span>Sealed in the cold chamber</span><strong>{cold ? <NumberFlow value={Number(cold).toFixed(5)} /> : 'No reading yet'}{cold && <em>WOKB</em>}</strong></div>
        </div>
      </div>
    </section>
  );
}
