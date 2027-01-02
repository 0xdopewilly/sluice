import { useEffect, useRef, useState } from 'react';
import { type Address, parseEther, parseEventLogs, zeroAddress } from 'viem';
import QRCode from 'qrcode';
import { ADDR, pub, factoryAbi, explorerTx, explorerAddr } from '../chain';
import { keystore, saveWarmBlob } from '../keystore';
import { send, GAS } from '../actions';
import { cardFileOf, cardName } from '../cardName';
import { Choice } from '../fx/Choice';
import { LimitSlider } from '../fx/LimitSlider';
import { KeySteps, type KeyStep } from '../fx/KeySteps';
import { PasswordField } from '../fx/PasswordField';
import { RecoveryTicket } from '../fx/RecoveryTicket';
import { Model } from '../three/Model';
import { CardPicture } from './CardPicture';
import { More } from './More';
import { island, reasonOf } from './tx';
import { dropRef, readRef, type ConsoleProps } from '../site';
import '../styles/console-create.css';

/* Create a vault. Three steps, one open at a time, with the Recovery Card
   printing beside them. A step only opens once the one before it is done. */
export function CreateVault({ wallet, account, vault, setVault, log, setWarmUnlocked, connect, toTrade }: ConsoleProps & { toTrade: () => void }) {
  const [pw, setPw] = useState('');
  const [gen, setGen] = useState<{ mldsaPkHash: string; slhRootPk: string; coldSeedHex: string } | null>(null);
  const [qr, setQr] = useState('');
  const [verified, setVerified] = useState(false);
  const [hotCapOkb, setHotCapOkb] = useState('0.01');
  const [size, setSize] = useState<'small' | 'big'>('small');
  const [partner, setPartner] = useState(readRef);
  const [skimPct, setSkimPct] = useState('20');
  const [busy, setBusy] = useState(false);
  const [making, setMaking] = useState(false);
  const [created, setCreated] = useState(false);
  const [wrongCard, setWrongCard] = useState('');
  const [picked, setPicked] = useState<number | null>(null);
  const [asText, setAsText] = useState<'' | 'copied' | 'shown'>('');   // phones only: some wallet browsers cannot save a file

  async function generate() {
    if (pw.length < 8) return log('The password needs 8 characters or more.');
    setMaking(true);
    try {
      const g = await keystore.generateVault();
      const blob = await keystore.encryptWarm(pw);
      saveWarmBlob(g.mldsaPkHash, blob); setWarmUnlocked(false);   // these keys have no vault yet, and the last vault's key just closed
      setGen(g); setQr(await QRCode.toDataURL(JSON.stringify({ sluiceColdSeed: g.coldSeedHex, slhRootPk: g.slhRootPk })));
      log('Your keys are made. The everyday key (ML-DSA-65) is locked in this browser. The savings key (SLH-DSA) is on the card only.');
    } catch (e) { log('The keys were not made: ' + reasonOf(e)); island.failed('The keys were not made', reasonOf(e)); } finally { setMaking(false); }
  }

  // The gate: you must RE-UPLOAD the file that was saved. Parsing it + re-deriving the SLH key proves the
  // card is really saved to disk and is the right one, before the vault ever goes live.
  const miss = (why: string) => { setWrongCard(why); log(why); };
  function verifyReupload(file: File) {
    if (file.type.startsWith('image/')) return miss(`That is a picture, and it has no secret in it. Choose the file called ${cardFile}.`);
    file.text().then(verifyCard, () => miss('That file could not be read as a Recovery Card.'));
  }
  async function verifyCard(text: string) {
      try {
        const j = JSON.parse(text);
        const seed = String(j.sluiceColdSeed || '').trim().replace(/^0x/, '');
        if (!seed) return miss('That file has no cold seed in it. Choose the card that was just saved.');
        const { slhRootPk } = await keystore.verifyCold(seed);
        const ok = slhRootPk.toLowerCase() === gen!.slhRootPk.toLowerCase();
        setVerified(ok);
        if (ok) { setWrongCard(''); log('Recovery Card checked. Its SLH-DSA key opens this vault.'); }
        else miss(`That card is ${cardName(slhRootPk)}, and it belongs to another vault. Choose ${called}, the file ${cardFile}.`);
      } catch { miss('That could not be read as a Recovery Card.'); }
  }
  const copyCard = () => { navigator.clipboard?.writeText(cardJson).then(() => setAsText('copied'), () => setAsText('shown')) ?? setAsText('shown'); };

  async function create() {
    if (!wallet || !account) { island.failed('No wallet connected', 'Connect a wallet to deploy the vault.'); return log('Connect a wallet first.'); }
    if (!gen || !verified) return log('Choose your Recovery Card first.');
    setBusy(true);
    island.pending('Creating the vault');
    try {
      const hotCap = parseEther(hotCapOkb || '0');
      const skimBps = BigInt(Math.round(Number(skimPct) * 100));
      const hash = await send(wallet, ADDR.factory as Address, factoryAbi, 'createVault',
        [size === 'big' ? ADDR.bigPolicy : ADDR.policy, hotCap, skimBps, ADDR.mainnetCanary, gen.mldsaPkHash, gen.slhRootPk, partner ?? zeroAddress], undefined, GAS.createVault);
      log('Vault created', explorerTx(hash));
      island.mined('Vault created', hash);
      // The receipt names the new vault. A list from a node that is a block behind would name the one before it.
      const [made] = parseEventLogs({ abi: factoryAbi, eventName: 'VaultCreated', logs: (await pub.waitForTransactionReceipt({ hash })).logs });
      const v = made.args.vault as Address; setVault(v); setWarmUnlocked(true, v); log('Active vault is ' + v, explorerAddr(v));
      setGen({ ...gen, coldSeedHex: 'wiped' }); setQr(''); setCreated(true);
    } catch (e: any) { log('Create vault failed: ' + reasonOf(e)); island.failed('Vault not created', reasonOf(e)); } finally { setBusy(false); }
  }

  // All the steps fold up when the vault is live, so the way on comes into view by itself.
  const live = useRef<HTMLDivElement>(null);
  useEffect(() => { if (created) live.current?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }, [created]);

  const wiped = gen?.coldSeedHex === 'wiped';
  const cardFile = gen ? cardFileOf(gen.slhRootPk) : '', called = gen ? cardName(gen.slhRootPk) : '';
  const cardJson = gen && !wiped ? JSON.stringify({ card: called, sluiceColdSeed: gen.coldSeedHex, slhRootPk: gen.slhRootPk }) : '';
  const done = [!!gen, verified, created];
  const next = done.indexOf(false) === -1 ? done.length : done.indexOf(false);
  const open = picked !== null && picked <= next ? picked : next;
  const advance = () => setPicked(null);

  // A blob link, not a data: link. A browser keeps the address of each download in its history, and a data: address
  // would hold the cold seed itself.
  // It saves itself once, right after the keys are made. 'Save it again' is there for a browser that refused.
  const [cardUrl, setCardUrl] = useState(''), saved = useRef('');
  useEffect(() => {
    if (!cardJson) return;
    const url = URL.createObjectURL(new Blob([cardJson], { type: 'application/json' })); setCardUrl(url);
    if (saved.current !== cardFile) { saved.current = cardFile; Object.assign(document.createElement('a'), { href: url, download: cardFile }).click(); }
    return () => { setCardUrl(''); URL.revokeObjectURL(url); };
  }, [cardJson]);

  const steps: KeyStep[] = [
    {
      id: 'generate', title: 'Choose a password', tone: 'hot', glyph: 'key', done: done[0], busy: making,
      hint: 'You need it each time you start or stop a bot. Your Recovery Card then saves itself as a file, and only that card opens your savings.',
      content: gen
        ? <p className="cv-note">Both keys are made. The everyday one is ML-DSA-65, locked with your password. The one on the card is SLH-DSA.</p>
        : (
          <div className="cv-form" data-guide="password">
            <PasswordField value={pw} onChange={setPw} label="Vault password" placeholder="8 characters or more"
              autoComplete="new-password" onEnter={() => { if (pw.length >= 8 && !making) generate(); }} disabled={making} />
            <button className="primary" onClick={generate} disabled={making || pw.length < 8}>{making ? 'Making the keys' : 'Make my keys'}</button>
          </div>
        ),
    },
    {
      id: 'verify', title: 'Check your card', tone: 'cold', glyph: 'card', done: done[1], disabled: next < 1,
      hint: 'Your Recovery Card was just saved as a file. Pick that file here, so we both know you have it. Nobody can make you another one.',
      content: verified
        ? <p className="cv-note">{called} matches this vault.</p>
        : (
          <>
            <p className="cv-note cv-small">Your card is called <b>{called}</b>. Look in your Downloads folder for <strong className="mono">{cardFile}</strong></p>
            <div className="cv-actions cv-lit" data-guide="choose">
              <label className="linkbtn primary cv-file">Choose the card
                <input className="vh" type="file" accept="application/json,.json"
                  onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) { advance(); verifyReupload(f); } }} />
              </label>
              {cardUrl && <a className="linkbtn" download={cardFile} href={cardUrl}>Save it again</a>}
              {matchMedia('(pointer: coarse)').matches && (!asText
                ? <p className="cv-note cv-small">No file on this phone? Some wallet browsers cannot save one. <button type="button" className="linkbtn" onClick={copyCard}>Copy the card as text</button></p>
                : <div className="cv-text">
                    <p className="cv-note cv-small">{asText === 'copied' ? 'Copied. Save it now in a locked note or a password manager.' : 'Copy this and save it in a locked note or a password manager.'} Anyone who has this text can take your savings.</p>
                    {asText === 'shown' && <code>{cardJson}</code>}
                    <label>Now paste it back from where you saved it<input type="password" autoComplete="off" spellCheck={false} onChange={(e) => { const v = e.target.value.trim(); if (v.startsWith('{') && v.endsWith('}')) { advance(); verifyCard(v); } }} /></label>
                  </div>)}
            </div>
            {wrongCard && <p className="cv-error" role="alert">{wrongCard}</p>}
          </>
        ),
    },
    {
      id: 'deploy', title: 'Put it on X Layer', tone: 'live', glyph: 'deploy', done: done[2], disabled: next < 2, busy,
      content: (
        <>
          <p className="sw-may">Your bot may spend up to <b>{size === 'big' ? '200' : '2'} OKB a day</b> and hold up to <b>{hotCapOkb || '0'} OKB</b>. From each sale, <b>{skimPct || '0'}%</b> goes into your savings. This is fixed once the vault is made, and so is our fee of 0.25% of each sale.</p>
          <More label="Change these">
            <div className="cv-limits">
              <Choice label="How much the bot may ever spend in a day" value={size} onChange={(v) => { setSize(v); setHotCapOkb(v === 'big' ? '5' : '0.01'); }} options={[['small', 'Up to 2 OKB'], ['big', 'Up to 200 OKB']] as const} />
              <LimitSlider label="Most the bot may hold" value={hotCapOkb} onChange={setHotCapOkb} min={size === 'big' ? 5 : 0.01} max={size === 'big' ? 200 : 2} step={size === 'big' ? 5 : 0.01} unit="OKB" />
              <LimitSlider label="Saved from each sale" value={skimPct} onChange={setSkimPct} min={5} max={100} step={5} unit="%" />
            </div>
            <p>Anything above what the bot may hold moves into your savings by itself, and only your Recovery Card opens those.</p>
          </More>
          {partner && <p className="cv-note cv-ref">Brought by <a className="mono" href={explorerAddr(partner)} target="_blank" rel="noreferrer">{partner.slice(0, 6)}…{partner.slice(-4)}</a>. They get half of our fee, and you pay the same. They hold no key to your vault. <button type="button" onClick={() => { dropRef(); setPartner(null); }}>Take them off</button></p>}
          {!(Number(hotCapOkb) > 0) && <p className="cv-error" role="alert">The bot needs to hold more than zero. At zero, everything you add goes into the savings.</p>}
          {account || created
            ? <button className="primary" data-guide={created ? undefined : 'create'} onClick={create} disabled={busy || !verified || created || !(Number(hotCapOkb) > 0)}>{busy ? 'Creating the vault' : 'Create the vault'}</button>
            : <button className="primary" onClick={connect}>Connect wallet</button>}
        </>
      ),
    },
  ];

  return (
    <section className="cv">
      <div className="scr-head">
        <h1>Make a vault</h1>
        <p>{vault && !gen ? <>You have one already, on <button type="button" onClick={toTrade}>Trade</button>. This makes another, with its own password and card.</> : 'You choose a password, check your card and press Create.'}</p>
      </div>
      {created ? <div className="cv-have cv-live" ref={live} role="status"><p><b>Your vault is live.</b> One press starts its bot.</p><button type="button" className="primary" onClick={toTrade}>Next: start the bot</button></div>
        : !account && <div className="cv-have"><p><b>You need a wallet for the last step,</b> with about 0.005 OKB on X Layer. <span className="cv-phone">Open this site in the browser inside your wallet app before you start. </span>The keys stay in the browser that makes them.</p><button type="button" onClick={connect}>Connect wallet</button></div>}
      <div className="cv-grid">
        <KeySteps active={open} steps={steps} onSelect={setPicked} label={created ? 'Your vault is live' : undefined} />
        <div className="cv-made">
          {!created && <div className="cv-keys" aria-hidden="true">
            <div className={`cv-key ${gen ? 'is-made' : ''}`}><Model kind={{ bow: 'hex', can: [0, 1, 1, 0, 0] }} within=".cv-key" /><p><b>Everyday key</b>{gen ? 'Made. Your password opens it.' : 'Stays in this browser, behind your password.'}</p></div>
            <div className={`cv-key ${gen ? 'is-made' : ''}`}><Model kind={{ bow: 'plate', can: [0, 0, 1, 1, 1] }} within=".cv-key" /><p><b>Savings key</b>{gen ? 'Made. It is on your card.' : 'Goes on your card. The only one that opens the savings.'}</p></div>
          </div>}
          <RecoveryTicket className={`cv-ticket ${gen ? '' : 'is-waiting'}`} printed={!!gen} qr={wiped ? undefined : qr} rootPk={gen?.slhRootPk ?? ''} name={called}
            seed={!gen || wiped ? undefined : gen.coldSeedHex} verified={verified}>
            {created && <CardPicture />}
            {created && <p className="cv-note">Vault created. The cold seed is gone from this browser and lives only on your card.</p>}
          </RecoveryTicket>
        </div>
      </div>
    </section>
  );
}
