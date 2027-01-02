import { useEffect, useRef, useState } from 'react';
import { type Address, formatEther, formatUnits, getAddress, isAddress, keccak256, parseEther, size } from 'viem';
import { ADDR, PQ_TTL, chainTime, pub, vaultAbi, KNOWN_TOKENS, explorerTx, rotateActionHash, sweepActionHash, withdrawHotActionHash, ZERO32 } from '../chain';
import { KeyMakerLost, keystore, saveWarmBlob } from '../keystore';
import { cardEnd, cardName } from '../cardName';
import { cardOf, seedIn, useCard } from './useCard';
import { signWarm, WrongKey, send, balanceOf, tokenMeta, GAS } from '../actions';
import type { StepId } from '../bounty';
import { sayErr, type ConsoleProps } from '../site';
import { PasswordField } from '../fx/PasswordField';
import { HoldConfirm } from '../fx/HoldConfirm';
import { LimitSlider } from '../fx/LimitSlider';
import { Stops, type Stop } from '../fx/Stops';
import { SealPlate } from '../fx/SealPlate';
import { island } from './tx';
import { amount, type Money } from './vaultMoney';
import { KeyAway, useWarm } from './useWarm';
import '../styles/console-defense.css';
import '../styles/console-session.css';
import '../styles/console-withdraw.css';

const ML_DSA_PK_BYTES = 1952;

/* Withdraw. Four things to do with a vault, each with one line that says what happens and which key it needs. One is open
   at a time. The Recovery Card is loaded once, and both things it can do then have it. */
export type Way = 'stop' | 'hot' | 'savings' | 'key';
const GUIDED: Partial<Record<StepId, Way>> = { stopped: 'stop', hotout: 'hot', coldout: 'savings' };
const Icon = ({ d }: { d: string }) => <svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>;

export function Defense({ wallet, account, vault, warmUnlocked, setWarmUnlocked, log, toCreate, card: given, cardTaken, money, way, setWay, step, killed }: ConsoleProps & {
  toCreate: () => void; card: string; cardTaken: () => void; money: Money | null; way: Way | null; setWay: (w: Way | null) => void; /** The step the guide is on, while it is on. */ step?: StepId; killed: boolean;
}) {
  const [coldSeed, setColdSeed] = useState(''), [typed, setTyped] = useState('');
  // The person opened this vault with its card, in a browser that has no everyday key for it. Go straight to making one.
  const [fresh, setFresh] = useState(false), top = useRef<HTMLElement>(null);
  useEffect(() => { if (!given) return; setColdSeed(given); setFresh(true); setWay('key'); cardTaken(); }, [given]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!fresh) return;
    const t = setTimeout(() => top.current?.querySelector('[data-stop=key]')?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }), 450);   // after the screen has slid in
    return () => clearTimeout(t);
  }, [fresh]);
  const [take, setTake] = useState<string>(ADDR.wokb);   // what to sweep: WOKB, a known token, or 'other'
  const [other, setOther] = useState('');
  const [newPw, setNewPw] = useState('');
  const [outsideKey, setOutsideKey] = useState('');
  const [replaced, setReplaced] = useState('');
  const [busy, setBusy] = useState('');
  const [signing, setSigning] = useState(false);
  const [unwrap, setUnwrap] = useState(true);
  const [hotOkb, setHotOkb] = useState('');   // empty means all of it
  const [part, setPart] = useState(false);
  const [tripped, setTripped] = useState(false);   // the quantum canary of this vault
  const [swept, setSwept] = useState(false);
  const need = () => { island.failed(vault ? 'No wallet connected' : 'No vault yet', vault ? 'Connect a wallet to send this.' : 'Create a vault first.'); log(vault ? 'Connect a wallet first.' : 'Create a vault first.'); };
  const warm = useWarm({ vault, open: warmUnlocked, setOpen: setWarmUnlocked, log });

  useEffect(() => {
    let on = true; setTripped(false);
    if (vault) pub.readContract({ address: vault, abi: vaultAbi, functionName: 'canaryIntact' }).then((ok) => on && setTripped(!ok), () => {});
    return () => { on = false; };
  }, [vault]);

  // Each vault opens with one card only. Say which one, and refuse another before anybody waits for a signature.
  const root = useCard(vault), [badCard, setBadCard] = useState(''), [checking, setChecking] = useState(false);
  const missCard = (why: string) => { setBadCard(why); log(why); };
  async function takeCard(seed: string) {
    setBadCard(''); setChecking(true);
    try {
      // The vault's own answer is waited for. Without it nobody can tell a right card from a wrong one.
      const [{ slhRootPk }, needs] = await Promise.all([keystore.verifyCold(seed), vault ? cardOf(vault).catch(() => '') : null]);
      if (needs === '') return missCard('X Layer did not answer, so we could not check that card against your vault. Load it again in a moment.');
      if (needs && slhRootPk.toLowerCase() !== needs.toLowerCase()) return missCard(`That card is ${cardName(slhRootPk)}. This vault opens with ${cardName(needs)}, the file that ends in ${cardEnd(needs)}.`);
      setColdSeed(seed); setTyped(''); setSwept(false); log(`Recovery Card loaded: ${cardName(slhRootPk)}.`);
    } catch (e) { missCard(e instanceof KeyMakerLost ? e.message : 'That is not a complete Recovery Card.'); } finally { setChecking(false); }
  }
  function loadCardFile(file: File) {
    if (file.type.startsWith('image/')) return missCard('That is a picture, and it has no secret in it. Choose the card file, which ends in .json.');
    file.text().then((t) => { const seed = seedIn(t); if (seed) takeCard(seed); else missCard('That file is not a complete Recovery Card.'); }, () => missCard('That file could not be read.'));
  }

  async function kill() {
    if (!wallet || !vault) return need();
    if (!(await warm.unlock())) return;
    setBusy('kill'); island.signing('Signing with ML-DSA-65', 'Your everyday key signs the order to stop.');
    try {
      const until = await chainTime(PQ_TTL);
      const digest = await pub.readContract({ address: vault, abi: vaultAbi, functionName: 'pqDigest', args: [2, until, ZERO32] });
      const { pk, sig } = await signWarm(vault, digest);
      island.pending('Stopping the bot');
      const h = await send(wallet, vault, vaultAbi, 'mlDsaKillSwitch', [pk, sig, until], undefined, GAS.mlDsaKillSwitch);
      log('The bot is stopped. Every bot key is dead.', explorerTx(h)); island.mined('The bot is stopped', h);
    } catch (e: any) { if (e instanceof WrongKey) setWarmUnlocked(false); log('Kill failed: ' + sayErr(e)); island.failed('The bot was not stopped', sayErr(e)); } finally { setBusy(''); }
  }

  async function withdrawHot() {
    if (!wallet || !vault || !account) return need();
    if (!(await warm.unlock())) return;
    setBusy('withdrawHot'); island.signing('Signing with ML-DSA-65', 'Your everyday key signs the withdrawal.');
    try {
      let amount: bigint;
      if (hotOkb.trim()) amount = parseEther(hotOkb);
      else amount = await pub.readContract({ address: vault, abi: vaultAbi, functionName: 'hotAvailable' }) as bigint;
      if (amount === 0n) { log('The bot has no OKB to take back.'); island.failed('Nothing to take back', 'The bot has no OKB.'); setBusy(''); return; }
      const ah = withdrawHotActionHash(account, amount, unwrap), until = await chainTime(PQ_TTL);
      const digest = await pub.readContract({ address: vault, abi: vaultAbi, functionName: 'pqDigest', args: [5, until, ah] });
      const { pk, sig } = await signWarm(vault, digest);
      island.pending('Taking the money back');
      const h = await send(wallet, vault, vaultAbi, 'mlDsaWithdrawHot', [pk, sig, account, amount, unwrap, until], undefined, GAS.mlDsaWithdrawHot);
      log(`Took back ${formatEther(amount)} ${unwrap ? 'OKB' : 'WOKB'} from the bot. Your savings are untouched.`, explorerTx(h)); island.mined('The bot money is back with you', h); setPart(false); setHotOkb('');
    } catch (e: any) { if (e instanceof WrongKey) setWarmUnlocked(false); log('Withdrawal failed: ' + sayErr(e)); island.failed('Withdrawal failed', sayErr(e)); } finally { setBusy(''); }
  }

  async function sweep() {
    if (!wallet || !vault || !account) return need();
    const seed = coldSeed.trim().replace(/^0x/, ''); if (!seed) { island.failed('No card yet', 'Load your Recovery Card first.'); return log('Load your Recovery Card first.'); }
    const sweepToken = (take === 'other' ? (isAddress(other.trim(), { strict: false }) ? getAddress(other.trim()) : null) : take) as Address | null;
    if (!sweepToken) return island.failed('That is not a token address', 'Paste the address of the token the vault holds.');
    const native = sweepToken.toLowerCase() === ADDR.wokb.toLowerCase();
    setBusy('sweep'); setSwept(false);
    try {
      // The cold SLH-DSA key is the top-privilege recovery key: for WOKB it sweeps the vault's FULL balance
      // (sealed cold + any leftover hot), and it can take out any other token the vault still holds.
      const [amount, m] = await Promise.all([balanceOf(sweepToken, vault), native ? { symbol: 'WOKB', decimals: 18 } : tokenMeta(sweepToken)]);
      if (amount === 0n) { log(`The vault holds 0 ${m.symbol}. There is nothing to send.`); island.failed('Nothing to sweep', `The vault holds 0 ${m.symbol}.`); setBusy(''); return; }
      const asOkb = native && unwrap;
      const ah = sweepActionHash(account, sweepToken, amount, asOkb), until = await chainTime(PQ_TTL);
      const digest = await pub.readContract({ address: vault, abi: vaultAbi, functionName: 'pqDigest', args: [3, until, ah] });
      setSigning(true); island.signing('Signing with SLH-DSA', 'The cold key signs. This takes a few seconds.');
      const { sig, pk } = await keystore.signSLH(seed, digest);
      setSigning(false); island.pending(native ? 'Opening the savings' : `Taking out the ${m.symbol}`);
      const h = await send(wallet, vault, vaultAbi, 'coldSweep', [pk, sig, account, sweepToken, amount, asOkb, until], undefined, GAS.coldSweep);
      log(`Sent ${formatUnits(amount, m.decimals)} ${asOkb ? 'OKB' : m.symbol} from the vault to your wallet. Every bot key has ended.`, explorerTx(h)); island.mined(native ? 'The savings are with you' : `${m.symbol} swept`, h);
      setColdSeed(''); setSwept(true);
    } catch (e: any) { log('Sweep failed: ' + sayErr(e)); island.failed('Sweep failed', sayErr(e)); } finally { setBusy(''); setSigning(false); }
  }

  /* The cold key names a new warm key. Either this browser makes one, or it is a public key from any wallet or
     device that signs with ML-DSA-65. */
  async function replaceWarm() {
    if (!wallet || !vault) return need();
    const seed = coldSeed.trim().replace(/^0x/, ''); if (!seed) return island.failed('No card yet', 'Load your Recovery Card first.');
    const pasted = outsideKey.trim() as `0x${string}`;
    if (pasted && !(/^0x[0-9a-f]+$/i.test(pasted) && size(pasted) === ML_DSA_PK_BYTES)) return island.failed('That is not an ML-DSA-65 public key', 'It should start with 0x and be 1,952 bytes long.');
    if (!pasted && newPw.length < 8) return island.failed('No password yet', 'Pick a password of 8 characters or more for the new key.');
    setBusy('rotate'); setReplaced('');
    try {
      let hash: `0x${string}`;
      if (pasted) hash = keccak256(pasted);
      else {
        const made = await keystore.makeNewWarm(newPw);
        saveWarmBlob(made.mldsaPkHash, made.blob);   // saved before it is sent, so a closed tab cannot lose it
        hash = made.mldsaPkHash;
      }
      const until = await chainTime(PQ_TTL);
      const digest = await pub.readContract({ address: vault, abi: vaultAbi, functionName: 'pqDigest', args: [4, until, rotateActionHash(hash)] });
      setSigning(true); island.signing('Signing with SLH-DSA', 'The cold key signs. This takes a few seconds.');
      const { sig, pk } = await keystore.signSLH(seed, digest);
      setSigning(false); island.pending('Switching to the new key');
      const h = await send(wallet, vault, vaultAbi, 'rotateMlDsaKey', [pk, sig, hash, until], undefined, GAS.rotateMlDsaKey);
      if (pasted) { await keystore.lock(); setWarmUnlocked(false); } else { await keystore.useNewWarm(); setWarmUnlocked(true); }
      log('The new key works. The old one is dead, and so is every bot key it signed.', explorerTx(h)); island.mined('The new key works', h);
      setReplaced(pasted ? 'Done. The key you pasted now starts and stops the bot. This browser no longer can.' : 'Done. The new key is saved in this browser, and its new password opens it. Start the bot again when you want it.');
      setColdSeed(''); setNewPw(''); setOutsideKey('');
    } catch (e: any) { log('The key was not changed: ' + sayErr(e)); island.failed('The key was not changed', sayErr(e)); } finally { setBusy(''); setSigning(false); }
  }

  // Pasted or typed: the whole card, or the seed on it. It counts once it is complete. A paste gets its answer at once, and
  // somebody who types gets it when they leave the box.
  const byPaste = useRef(false), notAll = (text: string) => { if (text.trim() && !seedIn(text)) setBadCard('That is not a complete Recovery Card. Copy all of its text and paste it again.'); };
  function paste(text: string) {
    const seed = seedIn(text), whole = byPaste.current || text.trim().length > 98; byPaste.current = false; setTyped(text); setBadCard('');
    if (seed) takeCard(seed); else if (whole) notAll(text);
  }

  // The person who loads the card once has it for both things it can do.
  const card = (
    <div className={`df-card ${coldSeed ? 'is-in' : ''}`} data-guide={coldSeed ? undefined : 'card'}>
      {coldSeed
        ? <p role="status"><b>{root ? `${cardName(root)} is loaded.` : 'Your card is loaded.'}</b> It stays on this page only.</p>
        : <>
            <label className="linkbtn primary cv-file">{checking ? 'Checking the card' : 'Load my Recovery Card'}
              <input className="vh" type="file" accept="application/json,.json" disabled={checking} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) loadCardFile(f); }} />
            </label>
            <p>{root ? <>This vault opens with <b>{cardName(root)}</b>, the file that ends in <b className="mono">{cardEnd(root)}</b>. Or paste its text:</> : 'The file that ends in .json. Or paste its text:'}</p>
          </>}
      {!coldSeed && <input aria-label="The card's text, or its cold seed" placeholder="Paste the card here" type="password" autoComplete="off" spellCheck={false} disabled={checking} value={typed} onPaste={() => { byPaste.current = true; }} onChange={(e) => paste(e.target.value)} onBlur={() => notAll(typed)} />}
      {badCard && !coldSeed && <p className="cv-error" role="alert">{badCard}</p>}
      {coldSeed && !busy && <button type="button" className="df-forget" onClick={() => { setColdSeed(''); setFresh(false); log('The card was cleared from this page.'); }}>Take it off this page</button>}
    </div>
  );
  const okbBack = <label className="chk"><input type="checkbox" checked={unwrap} onChange={(e) => setUnwrap(e.target.checked)} /> Pay me in OKB, not WOKB</label>;
  const you = account ? `${account.slice(0, 6)}…${account.slice(-4)}` : '', free = money?.free ?? 0n, all = money ? money.free + money.cold : 0n, most = Math.max(0.002, Math.floor(Number(formatEther(free)) * 1000) / 1000);

  const list: Stop[] = [
    {
      id: 'stop', title: 'Stop the bot', note: 'Every bot key dies at once. Needs your password.', icon: <Icon d="M8 4h8l4 4v8l-4 4H8l-4-4V8zM9.5 9.5h5v5h-5z" />, side: killed ? 'Stopped' : undefined,
      body: killed
        ? <div className="df-do"><p role="status">This bot is stopped. Your money is still in the vault, and you can take it out below. To run a bot here again, make a new key with your Recovery Card.</p><button onClick={() => setWay('key')}>Make a new key</button></div>
        : <div className="df-do">
            <p>Use this when something is wrong. It cannot be undone with your password: to run a bot here again, you need your Recovery Card. If you only want a break, take back the bot's money instead.</p>
            {warm.away ? <KeyAway toKey={() => setWay('key')} /> : <div className="sw-go" data-guide="kill">{warm.field()}<HoldConfirm disabled={!warm.ready} onConfirm={kill} busy={busy === 'kill'} busyLabel="Stopping it">Hold to stop the bot</HoldConfirm></div>}
          </div>,
    },
    {
      id: 'hot', title: 'Take back the bot\'s money', note: 'It goes to your wallet, and the savings stay sealed. Needs your password.', icon: <Icon d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19.5h14" />, side: money ? <>{amount(free)} OKB</> : undefined,
      body: (
        <div className="df-do">
          {money?.coins.map((c) => <p key={c.at} role="status">The bot also holds {Number(formatUnits(c.held, c.decimals)).toLocaleString('en', { maximumSignificantDigits: 5 })} {c.symbol}. {killed ? 'A stopped bot cannot sell it, but Open my savings can take it out.' : 'Sell it on Trade first if you want it back as OKB.'}</p>)}
          {warm.away ? <KeyAway toKey={() => setWay('key')} /> : <>
            <div className="sw-go" data-guide="withdraw">
            {warm.field(() => { if (free > 0n && busy !== 'withdrawHot') withdrawHot(); })}
            {part && <LimitSlider label="Take back" value={hotOkb} onChange={setHotOkb} min={0.001} max={most} step={0.001} unit="OKB" />}
            <button className="primary" onClick={withdrawHot} disabled={!warm.ready || busy === 'withdrawHot' || (!!money && free === 0n)}>{busy === 'withdrawHot' ? 'Taking it back' : hotOkb ? `Take back ${hotOkb} OKB` : free > 0n ? `Take back all ${amount(free)} OKB` : 'Nothing to take back'}</button>
            </div>
            <div className="df-opts"><label className="chk"><input type="checkbox" checked={part} onChange={(e) => { setPart(e.target.checked); setHotOkb(e.target.checked ? '0.001' : ''); }} /> Only a part</label>{okbBack}</div>
          </>}
          {you && <p>It goes to {you}, the wallet you are connected with.</p>}
        </div>
      ),
    },
    {
      id: 'savings', title: 'Open my savings', note: 'Everything in the vault goes to your wallet. Needs your Recovery Card.', icon: <Icon d="M8 11V8a4 4 0 017.6-1.8M6 11h12v9H6zM12 14.5v2.5" />, side: money ? <>{amount(money.cold)} OKB</> : undefined,
      body: (
        <div className="df-do">
          {signing || swept
            ? <SealPlate phase={signing ? 'working' : 'sealed'} label={signing ? 'Signing with SLH-DSA in this browser. It takes a few seconds.' : 'Done. The card did its job.'} />
            : card}
          {coldSeed && <HoldConfirm guide={coldSeed || busy === 'sweep' ? 'sweep' : undefined} disabled={!vault} tone="live" onConfirm={sweep} busy={busy === 'sweep'} busyLabel={signing ? 'Signing' : 'Opening'}>{take === ADDR.wokb && all > 0n ? `Hold to take out ${amount(all)} OKB` : 'Hold to take it out'}</HoldConfirm>}
          {take === ADDR.wokb && money && free > 0n && <p>That is {amount(money.cold)} OKB of savings and {amount(free)} OKB of bot money. The bot stops too, and you can switch it on again later.</p>}
          {you && <p>It goes to {you}, the wallet you are connected with.</p>}
          <details className="sw-more"><summary>Take out something else</summary><div>
            <label className="df-take">What to take out
              <select value={take} onChange={(e) => { setTake(e.target.value); setSwept(false); }}>
                <option value={ADDR.wokb}>The savings</option>
                {KNOWN_TOKENS.map((t) => <option key={t.address} value={t.address}>{t.symbol}, left over from trading</option>)}
                <option value="other">Another coin</option>
              </select>
            </label>
            {take === 'other' && <label className="df-take">Address of the coin<input placeholder="0x…" spellCheck={false} value={other} onChange={(e) => setOther(e.target.value)} /></label>}
            {okbBack}
          </div></details>
        </div>
      ),
    },
    {
      id: 'key', title: 'Make a new key', note: 'For a lost password, a new computer, or a bot you stopped. Needs your Recovery Card.', icon: <Icon d="M8 8.5a3.5 3.5 0 100 7 3.5 3.5 0 000-7zM11.5 12H20M17 12v3M20 12v2" />,
      body: (
        <div className="df-do df-swap">
          {fresh && !replaced && <p className="df-done" role="status">Your card opened vault <span className="mono">{vault?.slice(0, 6)}…{vault?.slice(-4)}</span>. This browser has no key for it yet, so pick a password and hold the button. Then you can trade and withdraw from here.</p>}
          {replaced
            ? <p className="df-done" role="status">{replaced}</p>
            : <>
                <p>The old key stops working, and so does every bot it started. Your savings do not move. The card itself never changes, so if anyone else has a copy of it, they can still empty this vault.</p>
                {card}
                {!outsideKey && <PasswordField value={newPw} onChange={setNewPw} label="New password" placeholder="8 characters or more" autoComplete="new-password" />}
                <HoldConfirm disabled={!vault || !coldSeed || (!outsideKey && newPw.length < 8)} tone="live" onConfirm={replaceWarm} busy={busy === 'rotate'} busyLabel={signing ? 'Signing' : 'Switching'}>Hold to make the new key</HoldConfirm>
                <details className="sw-more"><summary>Hand over to a key you hold elsewhere</summary><div>
                  <label className="df-take">Its ML-DSA-65 public key<input placeholder="0x…" spellCheck={false} value={outsideKey} onChange={(e) => setOutsideKey(e.target.value)} /></label>
                </div></details>
              </>}
        </div>
      ),
    },
  ];

  return (
    <section className="df" ref={top}>
      <div className="scr-head">
        <h1>Withdraw</h1>
        <p>{vault ? 'Take your money out, or stop the bot. Pick one.' : 'This works on your own vault, and you do not have one yet.'}</p>
      </div>
      {tripped && <p className="cv-error" role="alert">The quantum canary has tripped, so everyday bot keys are frozen. Your password and your Recovery Card still work.</p>}
      {vault ? <Stops label="What do you want to do" list={list} open={(step && GUIDED[step]) ?? way} onOpen={(id) => setWay(id as Way | null)} />
        : <div className="df-do"><button className="primary" onClick={toCreate}>Create a vault</button></div>}
      <p className="df-also">Want to see somebody try to steal it first? <a href="#/rob">Go to the robbery</a>. Running your own bot? <a href="#/docs">Copy the code from the Docs</a>.</p>
    </section>
  );
}
