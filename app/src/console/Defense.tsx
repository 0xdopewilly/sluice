import { useEffect, useRef, useState } from 'react';
import { type Address, formatEther, formatUnits, getAddress, isAddress, keccak256, parseEther, size } from 'viem';
import { ADDR, PQ_TTL, chainTime, pub, vaultAbi, canaryAbi, KNOWN_TOKENS, explorerTx, rotateActionHash, sweepActionHash, withdrawHotActionHash, ZERO32 } from '../chain';
import { keystore, saveWarmBlob } from '../keystore';
import { signWarm, WrongKey, send, balanceOf, tokenMeta, GAS } from '../actions';
import { go, sayErr, type ConsoleProps } from '../site';
import { PasswordField } from '../fx/PasswordField';
import { Freeze } from './Freeze';
import { HoldConfirm } from '../fx/HoldConfirm';
import { LimitSlider } from '../fx/LimitSlider';
import { CodeBlock } from '../pages/Docs';
import { BOT_SAMPLE } from './botSample';
import { SealPlate } from '../fx/SealPlate';
import { island } from './tx';
import { NoVault } from './NoVault';
import { Unlock } from './Unlock';
import '../styles/console-defense.css';

const ML_DSA_PK_BYTES = 1952;

/* The canary's last reading for each vault, so coming back to this screen does not start from nothing. */
const lastCanary = new Map<Address | null, boolean>();

/* Defense. The emergency tools, each opened by its own key, then the arena,
   where you attack a vault with its session key. */
export function Defense({ wallet, account, vault, setVault, warmUnlocked, setWarmUnlocked, log, toCreate, card: given, cardTaken }: ConsoleProps & { toCreate: () => void; card: string; cardTaken: () => void }) {
  const [coldSeed, setColdSeed] = useState('');
  // The person opened this vault with its card, in a browser that has no everyday key for it. Go straight to making one.
  const [fresh, setFresh] = useState(false), renew = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!given) return; setColdSeed(given); setFresh(true); cardTaken(); }, [given]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!fresh) return;
    const t = setTimeout(() => renew.current?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }), 450);   // after the screen has slid in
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
  const [canaryOk, setCanaryOk] = useState<boolean | null>(() => lastCanary.get(vault) ?? null);
  const [swept, setSwept] = useState(false);
  const need = () => { island.failed(vault ? 'No wallet connected' : 'No vault yet', vault ? 'Connect a wallet to send this.' : 'Create a vault first.'); log(vault ? 'Connect a wallet first.' : 'Create a vault first.'); };
  const locked = () => { island.failed('The warm key is locked', 'Type your vault password above the button.'); log('Unlock the warm key with your vault password first.'); };

  useEffect(() => {
    let on = true; setCanaryOk(lastCanary.get(vault) ?? null);
    // Each vault names its own canary, so ask the vault. With no vault yet, read the one new vaults get.
    (vault ? pub.readContract({ address: vault, abi: vaultAbi, functionName: 'canaryIntact' })
      : pub.readContract({ address: ADDR.mainnetCanary as Address, abi: canaryAbi, functionName: 'tripped' }).then((t) => !t))
      .then((ok) => { lastCanary.set(vault, ok); if (on) setCanaryOk(ok); }, () => {});
    return () => { on = false; };
  }, [vault]);

  function loadCardFile(file: File) {
    if (file.type.startsWith('image/')) return log('That is a picture, and it has no secret in it. Choose the card file, which ends in .json.');
    const r = new FileReader();
    r.onload = () => {
      try { const j = JSON.parse(String(r.result)); const s = j.sluiceColdSeed || j.coldSeed;
        if (!s) return log('That file has no cold seed in it.'); setColdSeed(String(s)); setSwept(false); log('Recovery Card loaded.'); }
      catch { log('That file could not be read as a Recovery Card.'); }
    };
    r.readAsText(file);
  }

  async function kill() {
    if (!wallet || !vault) return need();
    if (!warmUnlocked) return locked();
    setBusy('kill'); island.signing('Signing with ML-DSA-65', 'The warm key signs the kill order.');
    try {
      const until = await chainTime(PQ_TTL);
      const digest = await pub.readContract({ address: vault, abi: vaultAbi, functionName: 'pqDigest', args: [2, until, ZERO32] });
      const { pk, sig } = await signWarm(vault, digest);
      island.pending('Killing every session');
      const h = await send(wallet, vault, vaultAbi, 'mlDsaKillSwitch', [pk, sig, until], undefined, GAS.mlDsaKillSwitch);
      log('Kill switch thrown. Every session key is dead.', explorerTx(h)); island.mined('Every session is dead', h);
    } catch (e: any) { if (e instanceof WrongKey) setWarmUnlocked(false); log('Kill failed: ' + sayErr(e)); island.failed('Kill switch failed', sayErr(e)); } finally { setBusy(''); }
  }

  async function withdrawHot() {
    if (!wallet || !vault || !account) return need();
    if (!warmUnlocked) return locked();
    setBusy('withdrawHot'); island.signing('Signing with ML-DSA-65', 'The warm key signs the withdrawal.');
    try {
      let amount: bigint;
      if (hotOkb.trim()) amount = parseEther(hotOkb);
      else amount = await pub.readContract({ address: vault, abi: vaultAbi, functionName: 'hotAvailable' }) as bigint;
      if (amount === 0n) { log('There is no hot balance to withdraw.'); island.failed('Nothing to withdraw', 'The hot side is empty.'); setBusy(''); return; }
      const ah = withdrawHotActionHash(account, amount, unwrap), until = await chainTime(PQ_TTL);
      const digest = await pub.readContract({ address: vault, abi: vaultAbi, functionName: 'pqDigest', args: [5, until, ah] });
      const { pk, sig } = await signWarm(vault, digest);
      island.pending('Withdrawing the hot side');
      const h = await send(wallet, vault, vaultAbi, 'mlDsaWithdrawHot', [pk, sig, account, amount, unwrap, until], undefined, GAS.mlDsaWithdrawHot);
      log(`Withdrew ${formatEther(amount)} ${unwrap ? 'OKB' : 'WOKB'} from the hot side. Cold is untouched.`, explorerTx(h)); island.mined('Hot side withdrawn', h);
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
      if (amount === 0n) { log(`The vault holds 0 ${m.symbol}. There is nothing to sweep.`); island.failed('Nothing to sweep', `The vault holds 0 ${m.symbol}.`); setBusy(''); return; }
      const asOkb = native && unwrap;
      const ah = sweepActionHash(account, sweepToken, amount, asOkb), until = await chainTime(PQ_TTL);
      const digest = await pub.readContract({ address: vault, abi: vaultAbi, functionName: 'pqDigest', args: [3, until, ah] });
      setSigning(true); island.signing('Signing with SLH-DSA', 'The cold key signs. This takes a few seconds.');
      const { sig, pk } = await keystore.signSLH(seed, digest);
      setSigning(false); island.pending(native ? 'Opening the cold chamber' : `Taking out the ${m.symbol}`);
      const h = await send(wallet, vault, vaultAbi, 'coldSweep', [pk, sig, account, sweepToken, amount, asOkb, until], undefined, GAS.coldSweep);
      log(`Swept ${formatUnits(amount, m.decimals)} ${asOkb ? 'OKB' : m.symbol} to your wallet. Every session has ended.`, explorerTx(h)); island.mined(native ? 'Cold chamber swept' : `${m.symbol} swept`, h);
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
    if (!pasted && newPw.length < 8) return island.failed('No password yet', 'Pick a password of 8 characters or more for the new warm key.');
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
      setSigning(false); island.pending('Replacing the warm key');
      const h = await send(wallet, vault, vaultAbi, 'rotateMlDsaKey', [pk, sig, hash, until], undefined, GAS.rotateMlDsaKey);
      if (pasted) { await keystore.lock(); setWarmUnlocked(false); } else { await keystore.useNewWarm(); setWarmUnlocked(true); }
      log('Warm key replaced. The old one is dead, and so is every session it started.', explorerTx(h)); island.mined('Warm key replaced', h);
      setReplaced(pasted ? 'Done. The key you pasted now starts and stops sessions. This browser no longer can.' : 'Done. The new key is saved in this browser under its new password. Register your sessions again.');
      setColdSeed(''); setNewPw(''); setOutsideKey('');
    } catch (e: any) { log('Replacing the warm key failed: ' + sayErr(e)); island.failed('Warm key not replaced', sayErr(e)); } finally { setBusy(''); setSigning(false); }
  }

  const card = (
    <div className="df-card" data-guide={coldSeed ? undefined : 'card'}>
      <label className="filebtn cv-file">{coldSeed ? 'Card loaded. Choose another' : 'Load your card file'}
        <input className="vh" type="file" accept="application/json,.json" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) loadCardFile(f); }} />
      </label>
      <label>Or paste the card's text, or its cold seed<input type="password" autoComplete="off" spellCheck={false} value={coldSeed} onChange={(e) => { const v = e.target.value.trim(); let seed = ''; try { seed = String(JSON.parse(v).sluiceColdSeed ?? ''); } catch { /* it is the seed itself */ } setColdSeed(seed || e.target.value); }} /></label>
      {coldSeed && !busy && <button type="button" className="df-forget" onClick={() => { setColdSeed(''); setFresh(false); log('The card was cleared from this page.'); }}>Clear the card from this page</button>}
    </div>
  );

  return (
    <section className="df">
      <div className="cv-head">
        <h2>Defend the vault</h2>
        <p>{canaryOk === null ? 'Reading the quantum canary on chain 196.'
          : canaryOk ? 'The quantum canary is intact, so everyday keys still work.'
          : 'The quantum canary has tripped. Everyday keys are frozen. The post-quantum keys below still work.'}</p>
      </div>
      {!vault && <NoVault text="The three tools here run your own vault, and you do not have one yet. On the Rob page you can attack ours for free, with no wallet." toCreate={toCreate} setVault={setVault} />}

      <div className="df-grid">
        <div className="df-tool">
          <h3>Stop everything</h3>
          <p>The warm key kills every session at once. It can also pull back the hot side. It can never touch the cold chamber.</p>
          {vault && !warmUnlocked && <Unlock vault={vault} log={log} setWarmUnlocked={setWarmUnlocked} guide="unlock" />}
          <HoldConfirm guide={warmUnlocked ? 'kill' : undefined} disabled={!vault || !warmUnlocked} onConfirm={kill} busy={busy === 'kill'} busyLabel="Killing">Hold to kill</HoldConfirm>
          {part && <LimitSlider label="Take back" value={hotOkb || '0.01'} onChange={setHotOkb} min={0.01} max={2} step={0.01} unit="OKB" />}
          <button data-guide={warmUnlocked ? 'withdraw' : undefined} onClick={withdrawHot} disabled={!vault || !warmUnlocked || busy === 'withdrawHot'}>{busy === 'withdrawHot' ? 'Withdrawing' : hotOkb ? `Withdraw ${hotOkb} OKB` : 'Withdraw all of the hot side'}</button>
          <label className="chk"><input type="checkbox" checked={part} onChange={(e) => { setPart(e.target.checked); setHotOkb(e.target.checked ? '0.01' : ''); }} /> Only part of it</label>
        </div>

        <div className="df-tool">
          <h3>Open the cold chamber</h3>
          <p>Only your Recovery Card can do this. It sweeps the whole balance to your wallet, even after a kill, and it ends every session.</p>
          {signing || swept
            ? <SealPlate phase={signing ? 'working' : 'sealed'} label={signing ? 'Signing with SLH-DSA in this browser. It takes a few seconds.' : 'Swept. The card did its job.'} />
            : card}
          <label className="df-take">What to take out
            <select value={take} onChange={(e) => { setTake(e.target.value); setSwept(false); }}>
              <option value={ADDR.wokb}>WOKB, the savings</option>
              {KNOWN_TOKENS.map((t) => <option key={t.address} value={t.address}>{t.symbol}, left over from trading</option>)}
              <option value="other">Another token</option>
            </select>
          </label>
          {take === 'other' && <label className="df-take">Token address<input placeholder="0x…" spellCheck={false} value={other} onChange={(e) => setOther(e.target.value)} /></label>}
          <HoldConfirm guide={coldSeed || busy === 'sweep' ? 'sweep' : undefined} disabled={!vault} tone="live" onConfirm={sweep} busy={busy === 'sweep'} busyLabel={signing ? 'Signing' : 'Sweeping'}>Hold to sweep</HoldConfirm>
        </div>
        <div className="df-tool df-wide df-renew" ref={renew}>
          <div>
            <h3>Replace the warm key</h3>
            <p>Use this if the warm key was stolen, or if you forgot its password. Your Recovery Card names a new one. The old key and every session it started stop at once, and a killed vault opens again. The savings do not move.</p>
            {fresh && !replaced && <p className="df-done" role="status">Your card opened vault <span className="mono">{vault?.slice(0, 6)}…{vault?.slice(-4)}</span>. This browser has no everyday key for it, so pick a password and hold the button. Then you can trade from here. The old key stops, and so does every session it started. The card itself never changes, so if anyone else has a copy of it, they can still empty this vault.</p>}
            {replaced && <p className="df-done" role="status">{replaced}</p>}
          </div>
          <div className="df-swap">
            {!coldSeed && card}
            {!outsideKey && <PasswordField value={newPw} onChange={setNewPw} label="Password for the new key" placeholder="8 characters or more" autoComplete="new-password" />}
            <label className="df-take">Or hand over to a key you hold elsewhere
              <input placeholder="An ML-DSA-65 public key: 0x…" spellCheck={false} value={outsideKey} onChange={(e) => setOutsideKey(e.target.value)} />
            </label>
            <HoldConfirm disabled={!vault} tone="live" onConfirm={replaceWarm} busy={busy === 'rotate'} busyLabel={signing ? 'Signing' : 'Replacing'}>Hold to replace</HoldConfirm>
          </div>
        </div>
      </div>
      <label className="chk df-unwrap"><input type="checkbox" checked={unwrap} onChange={(e) => setUnwrap(e.target.checked)} /> Pay WOKB out as OKB</label>

      <div className="df-robit">
        <div><h3>See it under attack</h3><p>Ten ways to steal the savings, with only the bot key. Try them on our vault{vault ? ' or on yours' : ''}. It is free.</p></div>
        <button type="button" onClick={() => go('/rob')}>Go to the robbery</button>
      </div>

      <Freeze />

      <h3>Put it in a bot</h3>
      <CodeBlock code={BOT_SAMPLE} what="the bot sample" />
    </section>
  );
}
