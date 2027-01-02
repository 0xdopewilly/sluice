import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { OpenInWallet, useNoWallet } from '../fx/CopyLink';
import { Scan } from '../fx/Scan';
import { type Address, formatEther } from 'viem';
import { explorerAddr, explorerTx, pub, vaultAbi } from '../chain';
import { loadWarmBlob } from '../keystore';
import { send } from '../actions';
import { STEPS, TooMany, bountyAbi, readEntry, readPot, readWinners, sayBounty, saveTester, tooLate, type Entry, type StepId, type Winners } from '../bounty';
import { seal } from '../seal';
import { island } from '../console/tx';
import { BOUNTY, sayErr } from '../site';
import { StepRing } from '../fx/StepRing';
import { Remind } from '../console/Remind';
import { keepReading } from '../console/keepReading';
import { setGuided } from '../guided';
import { useTester, when } from '../useTester';
import type { BountyProps } from './load';
import '../styles/bounty.css';

/* The tester bounty: join, nine steps over two days, a sealed report, and the prize. Everything that decides whether a
   step counts is read from X Layer. Only the X handle, the draft and the list of hashes stay in this browser. */
const NOWHERE = '0x0000000000000000000000000000000000000000' as Address;
const why = (e: unknown) => sayBounty(e, sayErr);

/* ---------------------------------------------------------------- the report */
type Ask = { id: string; ask: string; hint?: string; min: number; short?: boolean };
const ASKS: Ask[] = [
  { id: 'expected', ask: 'What did you think Sluice would do, and what did it really do?', min: 60 },
  { id: 'stuck', ask: 'Where did you get stuck or confused?', hint: 'Copy the words on the screen if you can. If nothing confused you, say which step was the slowest and why.', min: 60 },
  { id: 'saved', ask: 'How much OKB went into your savings after your first sale?', min: 1, short: true },
  { id: 'device', ask: 'Which phone or computer did you use, and which wallet?', min: 5, short: true },
  { id: 'trust', ask: 'Would you leave real money in it? Why, or why not?', min: 60 },
  { id: 'change', ask: 'What should we change first?', min: 40 },
  { id: 'broke', ask: 'Did anything break?', hint: 'You can leave this empty. If something broke, tell us what you pressed just before it.', min: 0 },
];
const DRAFT = 'sluice.report';
const readDraft = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(DRAFT) ?? '{}'); } catch { return {}; } };

function Report({ x, account, vault, wallet, again, onSent }: { x: string; account: Address; vault: Address; wallet: BountyProps['wallet']; again: boolean; onSent: () => void }) {
  const [a, setA] = useState(readDraft), [quote, setQuote] = useState(false), [busy, setBusy] = useState(false), [said, setSaid] = useState('');
  const put = (id: string, v: string) => setA((was) => { const now = { ...was, [id]: v }; try { localStorage.setItem(DRAFT, JSON.stringify(now)); } catch { /* it still sends */ } return now; });
  const enough = ASKS.filter((q) => q.min > 0 && (a[q.id] ?? '').trim().length >= q.min).length, asked = ASKS.filter((q) => q.min > 0).length;
  const short = ASKS.find((q) => (a[q.id] ?? '').trim().length < q.min);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (short) { setSaid(`"${short.ask}" needs ${short.min - (a[short.id] ?? '').trim().length} more characters.`); document.getElementById(`bt-${short.id}`)?.focus(); return; }
    setBusy(true); setSaid('');
    try {
      const text = JSON.stringify({ v: 1, x, vault, quote, answers: Object.fromEntries(ASKS.map((q) => [q.id, (a[q.id] ?? '').trim()])) });
      const sealed = await seal(text, account, BOUNTY.contract ?? NOWHERE);
      if (!BOUNTY.contract) { setSaid('This is a preview. Your report was sealed here and not sent.'); return; }
      if (!wallet) { setSaid('Connect your wallet first.'); return; }
      island.pending('Sending your report', 'Sealed. Only we can read it.');
      const h = await send(wallet, BOUNTY.contract, bountyAbi, 'report', [sealed], undefined, 1_100_000n);
      island.mined('Report sent', h); onSent();
    } catch (err) { setSaid(`Your report was not sent. ${why(err)}`); island.failed('Report not sent', why(err)); } finally { setBusy(false); }
  }
  return (
    <form className="bt-form" onSubmit={submit} noValidate>
      <div className="bt-count"><StepRing done={enough} of={asked} /><span>{enough === asked ? 'Ready to send' : `${enough} of ${asked} answered`}</span></div>
      {ASKS.map((q) => (
        <label key={q.id} htmlFor={`bt-${q.id}`}>
          <strong>{q.ask}</strong>
          {q.hint && <span>{q.hint}</span>}
          {q.short
            ? <input id={`bt-${q.id}`} value={a[q.id] ?? ''} maxLength={160} autoComplete="off" onChange={(e) => put(q.id, e.target.value)} />
            : <textarea id={`bt-${q.id}`} value={a[q.id] ?? ''} rows={4} maxLength={1400} onChange={(e) => put(q.id, e.target.value)} />}
          {q.min > 5 && <em>{(a[q.id] ?? '').trim().length >= q.min ? 'Long enough.' : `At least ${q.min} characters. ${q.min - (a[q.id] ?? '').trim().length} to go.`}</em>}
        </label>
      ))}
      <label className="bt-check"><input type="checkbox" checked={quote} onChange={(e) => setQuote(e.target.checked)} /><span>You may quote my report with my X handle. This does not change my chances.</span></label>
      <p>The report is sealed in this page before it leaves. Only we can open it. The sealed copy stays on X Layer for good, so leave out anything private.</p>
      <button className="primary" disabled={busy}>{busy ? 'Sending' : again ? 'Send this version instead' : 'Seal and send the report'}</button>
      <p className="bt-said" role="status">{said}</p>
    </form>
  );
}

/* ---------------------------------------------------------------- the prize */
/* The button closes into a circle, waits for X Layer, then turns into a tick with two rings. After the Kites clip
   "Checkout with a ticket coupon and success burst" by @umitceliks. The tick only ever shows a payment that landed. */
function Prize({ account, wallet, win, paid, onPaid }: { account: Address; wallet: BountyProps['wallet']; win: { pk: `0x${string}`; sig: `0x${string}` }; paid: boolean; onPaid: () => void }) {
  const [busy, setBusy] = useState(false), [said, setSaid] = useState(''), [tx, setTx] = useState('');
  async function claim() {
    if (!wallet || !BOUNTY.contract) return;
    setBusy(true); setSaid(''); island.pending('Paying your prize');
    try { const h = await send(wallet, BOUNTY.contract, bountyAbi, 'claim', [account, win.pk, win.sig], undefined, 900_000n); setTx(h); island.mined('Prize paid', h); onPaid(); }
    catch (e) { setSaid(`It was not paid. ${why(e)}`); island.failed('Not paid', why(e)); } finally { setBusy(false); }
  }
  return (
    <section className="bt-prize">
      <div>
        <h2>{paid ? 'You are paid.' : 'Your report won.'}</h2>
        <p>{paid ? <>{BOUNTY.prize} USDT0 is in your wallet. {tx && <Scan href={explorerTx(tx)}>See the payment</Scan>}</> : `We approved this wallet with a post-quantum signature. X Layer checks it when you claim. Claim by ${BOUNTY.claimBy}.`}</p>
        {said && <p role="alert">{said}</p>}
      </div>
      <button className={`bt-claim ${paid ? 'is-paid' : busy ? 'is-busy' : ''}`} onClick={claim} disabled={busy || paid} aria-label={paid ? 'Paid' : busy ? 'Waiting for X Layer' : undefined}>
        <span>Claim ${BOUNTY.prize}</span><i aria-hidden="true" /><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5.5 12.5l4.5 4.5 9-10" pathLength={1} /></svg>
      </button>
    </section>
  );
}

/* ---------------------------------------------------------------- the page */
function Join({ onJoin }: { onJoin: () => void }) {
  const [x, setX] = useState(''), [bad, setBad] = useState(false), noWallet = useNoWallet();
  function join(e: FormEvent) {
    e.preventDefault();
    const name = x.trim().replace(/^(https?:\/\/)?(www\.)?(x|twitter)\.com\//i, '').replace(/^@/, '').replace(/[/?].*$/, '');
    if (!/^\w{1,15}$/.test(name)) { setBad(true); return; }
    saveTester({ x: name }); setGuided(true); onJoin();
  }
  return (
    <>
    {noWallet && <div className="bt-phone"><p><b>On a phone, open this page inside your wallet app first.</b> This browser has no wallet in it, and what you do here does not move with you. A computer works best, because you save a file and load it again.</p><OpenInWallet to="bounty" /></div>}
    <form className="bt-join" onSubmit={join} noValidate>
      <label htmlFor="bt-x">Your X handle<input id="bt-x" value={x} onChange={(e) => { setX(e.target.value); setBad(false); }} placeholder="@you" autoComplete="off" autoCapitalize="none" spellCheck={false} aria-invalid={bad} aria-describedby="bt-x-say" /></label>
      <button className="primary">Join and start</button>
      <p id="bt-x-say" role={bad ? 'alert' : undefined}>{bad ? 'That does not look like an X handle.' : 'If you win, we name you on X with it. It is saved in this browser and sent with your report.'}</p>
    </form>
    </>
  );
}

/* Is the everyday key of this vault in another browser? */
function useKeyAway(vault: Address | null) {
  const [away, setAway] = useState(false);
  useEffect(() => {
    setAway(false);
    if (vault) return keepReading((at) => pub.readContract({ address: vault, abi: vaultAbi, functionName: 'mldsaPkHash', blockNumber: at }), (h) => setAway(!loadWarmBlob(h as string)), true);
  }, [vault]);
  return away;
}

const MANY = 'This wallet has sent too many transactions to look through here, so steps from another browser may be missing above. They still count on X Layer.';
const RULES: [string, ReactNode][] = [
  ['Who gets paid', `${BOUNTY.winners} people get $${BOUNTY.prize} each, paid in USDT0 on X Layer. Everyone else gets our thanks and no money, so join only if you are fine with that. If fewer than ${BOUNTY.winners} reports are useful, we pay fewer people.`],
  ['What wins', 'A report that helps us fix something. A bad review can win. Praise does not help you.'],
  ['One entry for each person', 'We look at where each wallet got its first money and how the steps were done. Copied reports and spare wallets are out. You must be 18 or older.'],
  ['What it costs you', 'You need about 0.005 OKB on X Layer. Gas and fees take a few cents of it. The rest is yours, and you take it back on day 2. A trade can lose money, so do not put in more than that.'],
  ['We cannot send you OKB', 'If yours is on an exchange, withdraw it and choose X Layer as the network. We will never message you first, and we will never ask for a key, a password or a payment.'],
  ['How long it takes', `Two days. Day 2 opens 20 hours after your first sale, so make that sale by ${BOUNTY.saleBy}.`],
  ['What the report asks', <ul>{ASKS.map((a) => <li key={a.id}>{a.ask}</li>)}</ul>],
  ['After it ends', `We announce the winners on X on ${BOUNTY.results}. They claim here by ${BOUNTY.claimBy}. When we talk about our users, we say that testers were offered a prize.`],
];

export function BountyPage({ wallet, account, connect, open }: BountyProps) {
  const { tester, progress, next, waiting, failed, finding, trouble, find } = useTester(account, true), away = useKeyAway(progress?.vault ?? null);
  // Kept with the wallet it is about, so nobody sees the answer for the wallet before this one.
  const [got, setGot] = useState<{ who: Address | null; is: Entry } | null>(null), entry = got && got.who === account ? got.is : null, [win, setWin] = useState<Winners | null>(null);
  const [looked, setLooked] = useState(''), [peek, setPeek] = useState(false), [more, setMore] = useState(false);
  const refresh = () => readEntry(account).then((is) => setGot({ who: account, is }), () => {});
  const [pot, setPot] = useState<{ usd: number; reports: number } | null>(null);
  useEffect(() => { let on = true, t = 0; const ask = (left: number) => readPot().then((p) => on && setPot(p), () => { if (on && left) t = window.setTimeout(() => ask(left - 1), left > 2 ? 800 : 4000); }); ask(3); return () => { on = false; clearTimeout(t); }; }, [entry?.reported, entry?.claimed]);
  useEffect(() => { let on = true; readEntry(account).then((is) => on && setGot({ who: account, is }), () => {}); return () => { on = false; }; }, [account]);
  useEffect(() => { if (entry?.reported) readWinners().then(setWin, () => {}); }, [entry?.reported]);

  const n = progress?.count ?? 0, closed = Date.now() > BOUNTY.reportsEnd, all = !!progress && !next, late = !all && tooLate(progress);
  const mine = account && win?.published ? win.winners[account.toLowerCase()] : undefined;
  async function look() {
    setLooked('');
    try { setLooked((await find()) ? '' : 'X Layer has no steps for this vault yet.'); } catch (e) { setLooked(e instanceof TooMany ? MANY : 'X Layer did not answer. Try again in a minute.'); }
  }
  // The guide's last button lands on the form itself.
  const form = tester && account && all && !entry?.reported;
  useEffect(() => {
    if (!form || !location.hash.includes('/report')) return;
    const t = setTimeout(() => { const at = document.getElementById('report'); if (at) scrollTo({ top: at.getBoundingClientRect().top + scrollY - 96, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }, 700);   // after the page has slid in
    return () => clearTimeout(t);
  }, [form]);
  const finished = STEPS.filter((s) => progress?.done[s.id]), left = STEPS.filter((s) => !progress?.done[s.id]);
  const proof = (id: StepId) => { const d = progress!.done[id]!; return d.hash ? <Scan mono href={explorerTx(d.hash)}>{when(d.at)}</Scan> : <Scan mono href={explorerAddr(progress!.vault!)}>Your vault</Scan>; };

  return (
    <div className="bt">
      {!BOUNTY.contract && <p className="bt-preview">Preview. Only you can see this page, and no report is sent from it.</p>}
      {mine && win?.pk && account && <Prize key={account} account={account} wallet={wallet} win={{ pk: win.pk, sig: mine }} paid={!!entry?.claimed} onPaid={refresh} />}
      {win?.published && !mine && entry?.reported && <section className="bt-note"><h2>The winners are out.</h2><p>Your report was not one of the {BOUNTY.winners} this time. We read it, and thank you for the work you put in.</p></section>}

      <section className="bt-way">
        <div className="bt-side">
          <dl className="bt-facts">
            <div><dt>Winners</dt><dd>{BOUNTY.winners}</dd></div>
            <div><dt>Each gets, in USDT0</dt><dd>${BOUNTY.prize}</dd></div>
          </dl>
          {BOUNTY.contract && <p className="bt-pot">The prize money is locked in <Scan href={explorerAddr(BOUNTY.contract)}>this contract</Scan>. {pot && <>It holds {pot.usd} USDT0. {pot.reports === 0 ? 'Nobody has sent a report yet.' : `${pot.reports} ${pot.reports === 1 ? 'report' : 'reports'} so far. One is our own test, and it cannot win.`} </>}Reports {closed ? 'closed' : 'close'} on {BOUNTY.closes}.</p>}
          {late && !closed && <p className="bt-late" role="status">It is too late to start now. The test takes two days, and day 2 would open after the reports close.</p>}
          {!tester && !closed && n > 1 && <p className="bt-back" role="status"><b>Welcome back.</b> X Layer has {n} of your steps. Type the same X handle to go on.</p>}
          {away && !all && !closed && finding === null && n > 1 && <p className="bt-back" role="status"><b>Your steps are safe, and so is your vault.</b> Its key stays in the browser you made it in, so it is easiest to finish there. If that browser is gone, your Recovery Card makes a new key here.</p>}
          {!tester ? !closed && !late && <Join onJoin={() => open('create')} /> : <p className="bt-who">You joined as <strong>@{tester.x}</strong></p>}
          {tester && !account && <button className="primary bt-connect" onClick={connect}>Connect your wallet</button>}
          {!tester && !closed && !account && <p>Started in another browser? <button type="button" className="bt-same" onClick={connect}>Connect the same wallet</button> and your steps come back.</p>}
          {!tester && <p>New to this? <a href="#/rob">Rob our vault first</a>. It is free and needs no wallet.</p>}
        </div>

        <div className="bt-card">
          <header>
            <div><h2>{all ? 'All nine are done' : waiting ? 'Day 1 is done' : 'Nine steps over two days'}</h2><p role="status">{failed && !progress ? 'X Layer did not answer. Asking again, and your steps are safe.' : finding !== null ? trouble === 'slow' ? 'X Layer is slow to answer. We keep asking, and your steps are safe.' : `You may have done some of these in another browser. Finding them on X Layer, ${finding}%.` : waiting ? `Day 2 opens for you on ${when(progress!.day2!)}.` : tester && !account ? 'Connect your wallet to see how far you are.' : account && !progress ? 'Reading your steps from X Layer.' : `${n} of ${STEPS.length} done`}</p></div>
            <StepRing done={finding !== null ? 0 : n} of={STEPS.length} />
          </header>
          {waiting && <p className="bt-remind"><Remind at={progress!.day2!} /></p>}
          {left.length > 0 && <ol className="bt-left">
            {left.map((s, i) => (
              <li key={s.id} className={i === 0 && !waiting ? 'is-next' : ''}>
                <i aria-hidden="true" />
                <div><h3>{s.title}</h3>{i === 0 && <p>{s.how}</p>}</div>
                {i === 0 && tester && account && !waiting && !closed && !late ? <button className="primary" onClick={() => { setGuided(true); open(s.tab); }}>{n === 0 ? 'Start step 1' : `Go to step ${n + 1}`}</button> : <span>Day {s.day}</span>}
              </li>
            ))}
          </ol>}
          {finished.length > 0 && <details className="bt-done" open>
            <summary>Completed ({finished.length})</summary>
            <ul>{finished.map((s) => <li key={s.id}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12.5l4 4 8-9" /></svg><span>{s.title}</span>{proof(s.id)}</li>)}</ul>
          </details>}
          {progress?.vault && !all && <p className="bt-look">{finding !== null ? `Looking through X Layer, ${finding}%` : <>Did a step on another device? <button type="button" onClick={look}>Look for it on X Layer</button></>} {looked || (trouble === 'many' && MANY)}</p>}
        </div>
      </section>

      {tester && account && !win?.published && (entry?.reported || (!closed && (all || peek))) && (
        <section className="bt-report" id="report">
          <div>
            <h2>{entry?.reported ? 'Your report is in.' : 'Now tell us the truth.'}</h2>
            <p>{entry?.reported ? `We read every one. The winners are announced on ${BOUNTY.results}.` : 'Write it the way you would tell a friend. Short and exact beats long and polite.'}</p>
            {progress?.saved !== undefined && peek && <p>Your first sale saved {formatEther(progress.saved)} OKB.</p>}
            {entry?.reported && !more && !closed && <button onClick={() => setMore(true)}>Change my report</button>}
          </div>
          {!closed && (!entry?.reported || more) && <Report x={tester.x} account={account} vault={progress?.vault ?? NOWHERE} wallet={wallet} again={!!entry?.reported} onSent={() => { setMore(false); refresh(); }} />}
        </section>
      )}
      {import.meta.env.DEV && !all && tester && account && <button className="bt-peek" onClick={() => setPeek(!peek)}>{peek ? 'Hide the report form' : 'Preview the report form'}</button>}

      <section className="bt-rules">
        <h2>The rules</h2>
        <dl>{RULES.map(([q, a]) => <div key={q}><dt>{q}</dt><dd>{a}</dd></div>)}</dl>
      </section>
    </div>
  );
}
