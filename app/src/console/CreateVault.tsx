import { useEffect, useRef, useState } from 'react';
import { type Address, parseEther, parseEventLogs, zeroAddress } from 'viem';
import QRCode from 'qrcode';
import { ADDR, pub, factoryAbi, explorerTx, explorerAddr } from '../chain';
import { keystore, saveWarmBlob } from '../keystore';
import { send, GAS } from '../actions';
import { Choice } from '../fx/Choice';
import { LimitSlider } from '../fx/LimitSlider';
import { KeySteps, type KeyStep } from '../fx/KeySteps';
import { PasswordField } from '../fx/PasswordField';
import { RecoveryTicket } from '../fx/RecoveryTicket';
import { CardPicture } from './CardPicture';
import { island, reasonOf } from './tx';
import { dropRef, readRef, type ConsoleProps } from '../site';
import '../styles/console-create.css';

/* Create a vault. Four steps, one open at a time, with the Recovery Card
   printing beside them. A step only opens once the one before it is done. */
export function CreateVault({ wallet, account, vault, setVault, log, setWarmUnlocked, connect, toTrade }: ConsoleProps & { toTrade: () => void }) {
  const [pw, setPw] = useState('');
  const [gen, setGen] = useState<{ mldsaPkHash: string; slhRootPk: string; coldSeedHex: string } | null>(null);
  const [qr, setQr] = useState('');
  const [downloaded, setDownloaded] = useState(false);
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
      log('Warm ML-DSA seed made and encrypted in this browser. The cold SLH-DSA seed is on the card only.');
    } catch (e) { log('Key generation failed: ' + reasonOf(e)); } finally { setMaking(false); }
  }

  // The gate: you must RE-UPLOAD the file you downloaded. Parsing it + re-deriving the SLH key proves the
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
        if (!seed) return miss('That file has no cold seed in it. Choose the card you downloaded.');
        const { slhRootPk } = await keystore.verifyCold(seed);
        const ok = slhRootPk.toLowerCase() === gen!.slhRootPk.toLowerCase();
        setVerified(ok);
        if (ok) { setWrongCard(''); log('Recovery Card verified. It derives the same SLH-DSA key as this vault.'); }
        else miss('That card belongs to a different vault. Choose the one you just saved.');
      } catch { miss('That could not be read as a Recovery Card.'); }
  }
  const copyCard = () => { navigator.clipboard?.writeText(cardJson).then(() => setAsText('copied'), () => setAsText('shown')) ?? setAsText('shown'); };

  async function create() {
    if (!wallet || !account) { island.failed('No wallet connected', 'Connect a wallet to deploy the vault.'); return log('Connect a wallet first.'); }
    if (!gen || !verified) return log('Download the Recovery Card and give it back first.');
    setBusy(true);
    island.pending('Creating the vault', 'Confirm it in your wallet. Then it goes to chain 196.');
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
    } catch (e: any) { log('Create vault failed: ' + e.message); island.failed('Vault not created', reasonOf(e)); } finally { setBusy(false); }
  }

  // All four steps fold up when the vault is live, so the way on comes into view by itself.
  const live = useRef<HTMLDivElement>(null);
  useEffect(() => { if (created) live.current?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }, [created]);

  const wiped = gen?.coldSeedHex === 'wiped';
  const cardFile = `sluice-card-${gen?.slhRootPk.slice(2, 10)}.json`;
  const cardJson = gen && !wiped ? JSON.stringify({ sluiceColdSeed: gen.coldSeedHex, slhRootPk: gen.slhRootPk }) : '';
  const done = [!!gen, downloaded, verified, created];
  const next = done.indexOf(false) === -1 ? done.length : done.indexOf(false);
  const open = picked !== null && picked <= next ? picked : next;
  const advance = () => setPicked(null);

  // A blob link, not a data: link. A browser keeps the address of each download in its history, and a data: address
  // would hold the cold seed itself.
  const [cardUrl, setCardUrl] = useState('');
  useEffect(() => {
    if (!cardJson) return;
    const url = URL.createObjectURL(new Blob([cardJson], { type: 'application/json' })); setCardUrl(url);
    return () => { setCardUrl(''); URL.revokeObjectURL(url); };
  }, [cardJson]);

  const download = cardUrl && (
    <a className={`linkbtn ${downloaded ? '' : 'primary'}`} download={cardFile}
       href={cardUrl}
       onClick={() => { setDownloaded(true); advance(); }}>{downloaded ? 'Download it again' : 'Download the card'}</a>
  );

  const steps: KeyStep[] = [
    {
      id: 'generate', title: 'Generate keys', tone: 'hot', glyph: 'key', done: done[0], busy: making,
      hint: 'This browser makes two keys for your vault. The everyday key stays here, locked with your password. It sets the bot\'s limits and it can stop the bot. The savings key goes on a card you download, and only that card opens your savings. Both are post-quantum: ML-DSA-65 and SLH-DSA.',
      content: gen
        ? <p className="cv-note">Both keys are made. The everyday one is locked with your password.</p>
        : (
          <div className="cv-form" data-guide="password">
            <PasswordField value={pw} onChange={setPw} label="Vault password" placeholder="8 characters or more"
              autoComplete="new-password" onEnter={() => { if (pw.length >= 8 && !making) generate(); }} disabled={making} />
            <button className="primary" onClick={generate} disabled={making || pw.length < 8}>{making ? 'Making the keys' : 'Generate keys'}</button>
          </div>
        ),
    },
    {
      id: 'download', title: 'Download the card', tone: 'warm', glyph: 'card', done: done[1], disabled: next < 1,
      hint: 'Save the Recovery Card and keep it offline. It is the only thing that opens your savings, so there is no way back without it.',
      content: (
        <>
          <div className="cv-actions cv-lit" data-guide={downloaded ? undefined : 'download'}>{download}<CardPicture className="linkbtn" /></div>
          <p className="cv-note cv-small">The 3D picture is for keeping or posting. It has no secret in it, so it cannot open your savings. Only the downloaded card can.</p>
        </>
      ),
    },
    {
      id: 'verify', title: 'Prove you saved it', tone: 'cold', glyph: 'verify', done: done[2], disabled: next < 2,
      hint: 'Press the button and choose the file you just downloaded. Sluice checks that it really opens this vault. The file stays on your device.',
      content: verified
        ? <p className="cv-note">The card matches this vault.</p>
        : (
          <>
            <p className="cv-note cv-small">Look in your Downloads folder for <strong className="mono">{cardFile}</strong></p>
            <div className="cv-actions cv-lit" data-guide="choose">
              <label className="linkbtn primary cv-file">Choose the card you saved
                <input className="vh" type="file" accept="application/json,.json"
                  onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) { advance(); verifyReupload(f); } }} />
              </label>
              <CardPicture className="linkbtn" />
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
      id: 'deploy', title: 'Deploy', tone: 'live', glyph: 'deploy', done: done[3], disabled: next < 3, busy,
      hint: 'The vault goes live on X Layer mainnet, chain 196, with these limits from the first trade.',
      content: (
        <>
          <div className="cv-limits">
            <Choice label="How much the bot may ever spend in a day" value={size} onChange={(v) => { setSize(v); setHotCapOkb(v === 'big' ? '5' : '0.01'); }} options={[['small', 'Up to 2 OKB'], ['big', 'Up to 200 OKB']] as const} />
            <LimitSlider label="Most kept hot" value={hotCapOkb} onChange={setHotCapOkb} min={size === 'big' ? 5 : 0.01} max={size === 'big' ? 200 : 2} step={size === 'big' ? 5 : 0.01} unit="OKB" />
            <LimitSlider label="Skimmed to cold" value={skimPct} onChange={setSkimPct} min={5} max={100} step={5} unit="%" />
          </div>
          {partner && <p className="cv-note cv-ref">Brought by <a className="mono" href={explorerAddr(partner)} target="_blank" rel="noreferrer">{partner.slice(0, 6)}…{partner.slice(-4)}</a>. They get half of our fee, and you pay the same. They hold no key to your vault. <button type="button" onClick={() => { dropRef(); setPartner(null); }}>Take them off</button></p>}
          <p className="cv-note cv-small">Anything above "most kept hot" moves into your savings by itself, and only your Recovery Card opens those. It starts at the lowest, which is right for a first try.</p>
          {!(Number(hotCapOkb) > 0) && <p className="cv-error" role="alert">"Most kept hot" needs an amount above zero. At zero, everything you add goes into the savings.</p>}
          <p className="cv-note cv-fixed">These three choices are fixed once the vault is made. So is our fee: 0.25% of each sale.</p>
          <button className="primary" data-guide={created ? undefined : 'create'} onClick={create} disabled={busy || !verified || created || !(Number(hotCapOkb) > 0)}>{busy ? 'Creating the vault' : 'Create the vault'}</button>
        </>
      ),
    },
  ];

  return (
    <section className="cv">
      <div className="cv-head">
        <h2>Create a vault</h2>
        <p>Two keys, one card, four steps. The card opens your savings, so you prove you saved it before anything goes live. At the last step you choose the size: up to 2 OKB of trading a day, or up to 200.</p>
      </div>
      {created ? <div className="cv-have cv-live" ref={live} role="status"><p><b>Your vault is live.</b> Next, switch its bot on and give it a little OKB. 0.002 OKB is enough for a first trade.</p><button type="button" className="primary" onClick={toTrade}>Next: switch the bot on</button></div>
        : !account && <div className="cv-have"><p><b>You need a wallet for the last step,</b> with about 0.005 OKB on X Layer. On a phone, open this site in the browser inside your wallet app before you start. The keys stay in the browser that makes them.</p><button type="button" onClick={connect}>Connect wallet</button></div>}
      {vault && !gen && <div className="cv-have"><p>You already have a vault, <span className="mono">{vault.slice(0, 6)}…{vault.slice(-4)}</span>. To use it, go to Trade. This page makes another one, with its own password and card.</p><button type="button" className="primary" onClick={toTrade}>Go to Trade</button></div>}
      <div className="cv-grid">
        <KeySteps active={open} steps={steps} onSelect={setPicked} label={created ? 'Vault live' : 'Sealing the chamber'} />
        <RecoveryTicket className={`cv-ticket ${gen ? '' : 'is-waiting'}`} printed={!!gen} qr={wiped ? undefined : qr} rootPk={gen?.slhRootPk ?? ''}
          seed={!gen || wiped ? undefined : gen.coldSeedHex} verified={verified}>
          {created && <CardPicture />}
          {created && <p className="cv-note">Vault created. The cold seed is gone from this browser and lives only on your card.</p>}
        </RecoveryTicket>
      </div>
    </section>
  );
}
