import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { type Address, type Hex, formatEther, parseEther } from 'viem';
import { ADDR } from '../chain';
import { guardTry, rob } from '../attacks';
import { clock, type Robber } from '../robber';
import type { Slip } from '../pqProof';
import type { SessionInfo } from './SessionStatus';
import { SafeDial } from '../fx/SafeDial';
import { clunk, flip, nope, pass, quiet, setQuiet, tick } from '../fx/sound';
import '../styles/heist.css';

/* The robbery as a game. Three locks that open for people who work them out, and then the savings, which nobody has
   opened. Every answer comes from X Layer: the first lock asks the vault about a trade, the second shows the vault's
   real signed orders, and the third asks the chain's own SLH-DSA check about a real signature. */
const NAMES = ['The guard', 'The paper trail', 'The signature', 'The money'];
const STEPS = 50n, TOP = 88;   // the limit sits on step 50 of 88, whatever the limit is
const MIXED = [3, 6, 1, 4, 0, 7, 2, 5];
const proof = () => import('../pqProof');
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`, lost = 'X Layer did not answer. Try that again.';
type Say = { kind: '' | 'yes' | 'no' | 'run'; text: string };

export function Heist({ vault, botKey, info, from, me, setMe, inside, onSkip, onOpen, toMoney, prize }: {
  vault: Address; botKey: Hex; info: SessionInfo | null; from: Address; me: Robber; setMe: (f: (r: Robber) => Robber) => void;
  inside: boolean; onSkip: () => void; onOpen: () => void; toMoney: () => void; prize: string;
}) {
  const still = useReducedMotion() ?? false;
  const [at, setAt] = useState(me.locks), [gate, setGate] = useState(0), [mute, setMute] = useState(quiet), [now, setNow] = useState(Date.now());
  const head = useRef<HTMLHeadingElement>(null);
  const running = me.start > 0 && !me.took;
  useEffect(() => { if (!running) return; setNow(Date.now()); const h = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(h); }, [running]);
  const turn = () => setMe((r) => ({ ...r, tries: r.tries + 1, start: r.start || Date.now() }));
  function open(n: number) {
    setMe((r) => ({ ...r, locks: Math.max(r.locks, n), took: n === 3 && !r.took ? Date.now() - (r.start || Date.now()) : r.took }));
    clunk(); setGate(n); onOpen();
    setTimeout(() => setAt(n), still ? 0 : 620); setTimeout(() => { setGate(0); head.current?.focus({ preventScroll: true }); }, still ? 1200 : 1750);
  }
  const time = me.took || (me.start ? now - me.start : 0);
  return (
    <section className="hs" aria-label="Rob it in four steps">
      <header className="hs-head">
        <ol>{NAMES.map((n, i) => <li key={n} className={i < me.locks ? 'is-open' : i === at ? 'is-now' : ''} aria-current={i === at ? 'step' : undefined}><i aria-hidden="true"><b /></i><span>{n}</span>{i < me.locks && <em className="vh">Open</em>}</li>)}</ol>
        <p><span><b>{me.tries}</b> {me.tries === 1 ? 'try' : 'tries'}</span><span><b>{clock(time)}</b></span><button type="button" className="hs-mute" onClick={() => { setQuiet(!mute); setMute(!mute); }}>{mute ? 'Sound is off' : 'Sound is on'}</button></p>
      </header>
      <div className="hs-body">
        <h4 ref={head} tabIndex={-1}>{['Get past the guard', 'Follow the paper trail', 'Make the signature work', 'You are standing in front of the money'][at]}</h4>
        {at === 0 && <Guard vault={vault} botKey={botKey} info={info} from={from} turn={turn} open={() => open(1)} />}
        {at === 1 && <Trail turn={turn} open={() => open(2)} />}
        {at === 2 && <Forge vault={vault} turn={turn} open={() => open(3)} />}
        {at === 3 && <div className="hs-end">
          <b>{prize} <small>OKB</small></b>
          <div><p>You opened all three locks. That was the warm up.</p><p>This is the real vault. There is no code to guess here and no hidden clue. Find a hole in the contract and all of it is yours.</p>
          <button className="primary" onClick={toMoney}>Go for the money</button></div>
        </div>}
        <AnimatePresence>{gate > 0 && <motion.div className="hs-gate" role="status" key="gate" initial={still ? { opacity: 0 } : {}} animate={{ opacity: 1 }} exit={still ? { opacity: 0 } : { transition: { duration: .5 } }}>
          <motion.i className="hs-top" {...(still ? {} : { initial: { y: '-102%' }, animate: { y: 0 }, exit: { y: '-102%' }, transition: { type: 'spring', stiffness: 210, damping: 24 } })} />
          <motion.i className="hs-low" {...(still ? {} : { initial: { y: '102%' }, animate: { y: 0 }, exit: { y: '102%' }, transition: { type: 'spring', stiffness: 210, damping: 24 } })} />
          <motion.p {...(still ? {} : { initial: { opacity: 0, scale: .9 }, animate: { opacity: 1, scale: 1, transition: { delay: .3, type: 'spring', stiffness: 260, damping: 20 } }, exit: { opacity: 0, transition: { duration: .12 } } })}><b>Lock {gate} is open</b><span>{gate < 3 ? `Next: ${NAMES[gate].toLowerCase()}` : `${me.tries} tries in ${clock(me.took)}`}</span></motion.p>
        </motion.div>}</AnimatePresence>
      </div>
      {!inside && at < 3 && <p className="hs-skip">Too hard? <button type="button" className="linkbtn" onClick={onSkip}>Skip the locks</button>. You get to the money, but not the card.</p>}
    </section>
  );
}

/* Lock 1. The vault stops any trade over a limit. Find it by asking. */
function Guard({ vault, botKey, info, from, turn, open }: { vault: Address; botKey: Hex; info: SessionInfo | null; from: Address; turn: () => void; open: () => void }) {
  const [n, setN] = useState(20), [low, setLow] = useState(0), [high, setHigh] = useState(TOP + 1), [say, setSay] = useState<Say>({ kind: '', text: '' });
  const step = info && info.perTx > 0n ? info.perTx / STEPS : 0n, dead = !!info && info.state !== 'live';
  const okb = (k: number) => Number(formatEther(step * BigInt(k))).toFixed(5);
  async function ask() {
    setSay({ kind: 'run', text: 'Asking the vault.' });
    const got = await rob(guardTry(step * BigInt(n)), { vault, key: botKey }, from), over = got.by === 'OverPerTxCap';
    if (got.state === 'lost' || got.by === 'SessionExpiredOrStale' || got.by === 'Killed_') return setSay({ kind: '', text: got.state === 'lost' ? lost : got.text });
    turn(); const lo = over ? low : Math.max(low, n), hi = over ? Math.min(high, n) : high; setLow(lo); setHigh(hi);
    if (hi - lo === 1) { setSay({ kind: 'yes', text: `That is it. ${okb(lo)} OKB gets through, and one step more does not.` }); return open(); }
    (over ? nope : pass)(); setSay(over ? { kind: 'no', text: `${okb(n)} OKB is too big. The guard stopped it.` } : { kind: 'yes', text: `${okb(n)} OKB gets through. Try a bigger one.` });
  }
  return (
    <div className="hs-lock">
      <SafeDial at={n} top={TOP} low={low} high={high} text={step ? okb(n) : '0.00000'} unit="OKB" label="Size of the trade" onTurn={setN} disabled={!step || dead || say.kind === 'run'} />
      <div className="hs-do">
        <p>You have the bot's key, and the bot may trade. But a guard stops every trade that is too big, and it will not tell you where the line is.</p>
        <p>Turn the dial, ask the real vault, and find the biggest trade it lets through.</p>
        {dead ? <><p className="hs-say">The bot key has run out, so this lock is stuck. You can walk past it.</p><button className="primary" onClick={open}>Walk past it</button></>
          : <><button className="primary" onClick={ask} disabled={!step || say.kind === 'run'}>{say.kind === 'run' ? 'Asking the vault' : 'Try this size'}</button><p className={`hs-say is-${say.kind}`} role="status">{say.text}</p></>}
        <p className="hs-hint">{low || high <= TOP ? `It is ${high <= TOP ? `under ${okb(high)}` : `over ${okb(low)}`}${low && high <= TOP ? ` and at least ${okb(low)}` : ''}.` : 'Green ticks got through. Dark ticks were too big.'}{(low > 0 || high <= TOP) && !dead && say.kind !== 'run' && Math.floor((low + high) / 2) !== n && <> <button type="button" className="linkbtn" onClick={() => { tick(); setN(Math.max(1, Math.floor((low + high) / 2))); }}>Turn it to the middle</button></>}</p>
      </div>
    </div>
  );
}

/* Lock 2. Eight real signed orders, face down. One of them took money out of the savings. */
function Trail({ turn, open }: { turn: () => void; open: () => void }) {
  const [slips, setSlips] = useState<Slip[] | null>(null), [bad, setBad] = useState(false), [up, setUp] = useState<string[]>([]), [out, setOut] = useState<string[]>([]), [say, setSay] = useState<Say>({ kind: '', text: '' });
  const load = () => { setBad(false); proof().then((m) => m.readSlips()).then((s) => setSlips(MIXED.map((i) => s[i])), () => setBad(true)); };
  useEffect(load, []);
  const [taken, setTaken] = useState('');
  function take(s: Slip) {
    turn();
    if (s.cold && s.gone > 0n) { setTaken(s.hash); setSay({ kind: 'yes', text: 'That is the one. You now hold a real signature of the key that opens the savings.' }); return open(); }
    nope(); setOut((o) => [...o, s.hash]);
    setSay({ kind: 'no', text: `Wrong one. ${s.what}. ${s.cold ? 'The right key signed it, but no money left the vault.' : 'The savings do not open for a signature that short.'}` });
  }
  return (
    <div className="hs-trail">
      <div className="hs-do">
        <p>The owner opened the savings once. That order left a real signature on X Layer, and a thief would want it.</p>
        <p>Here are eight orders the owner really signed, read from the chain. Turn them over and take the right one. <b>The savings only open for a signature of 7,856 bytes.</b></p>
        <p className={`hs-say is-${say.kind}`} role="status">{bad ? <>{lost} <button type="button" className="linkbtn" onClick={load}>Ask again</button></> : say.text || (slips ? '' : 'Reading the orders from X Layer.')}</p>
      </div>
      <ul className="hs-slips">{(slips ?? Array.from({ length: 8 }, () => null)).map((s, i) => { const seen = !!s && up.includes(s.hash), gone = !!s && out.includes(s.hash);
        return <li key={i} className={`${seen ? 'is-up' : ''} ${gone ? 'is-wrong' : ''} ${s && taken === s.hash ? 'is-it' : ''}`}><div>
          <button type="button" className="hs-back" disabled={!s || seen} aria-hidden={seen} onClick={() => { flip(); setUp((u) => [...u, s!.hash]); }}><svg viewBox="0 0 64 64" aria-hidden="true"><path d="M20 8H53a2 2 0 0 1 2 2V20a2 2 0 0 1-2 2H36a6 6 0 0 0-6 6a2 2 0 0 1-2 2H20a11 11 0 0 1 0-22z" /><path d="M44 56H11a2 2 0 0 1-2-2V44a2 2 0 0 1 2-2H28a6 6 0 0 0 6-6a2 2 0 0 1 2-2H44a11 11 0 0 1 0 22z" /></svg><span>Turn over</span></button>
          <div className="hs-front" inert={!seen}>{s && <><dl><div><dt>Block</dt><dd>{Number(s.block).toLocaleString('en')}</dd></div><div><dt>Signature</dt><dd>{s.bytes.toLocaleString('en')} bytes</dd></div><div><dt>Left the vault</dt><dd>{formatEther(s.gone)} OKB</dd></div></dl>
            <button type="button" disabled={gone || !!taken} onClick={() => take(s)}>{gone ? 'Wrong one' : 'Take it'}</button></>}</div>
        </div></li>; })}</ul>
    </div>
  );
}

/* Lock 3. The signature is real, but only for one payment. Read the raw order and rebuild it. */
const SUMS = ['0.1', '0.01', '0.001', '0.0001'];
function Forge({ vault, turn, open }: { vault: Address; turn: () => void; open: () => void }) {
  const [slip, setSlip] = useState<Slip | null>(null), [bad, setBad] = useState(false), [who, setWho] = useState(''), [sum, setSum] = useState(''), [say, setSay] = useState<Say>({ kind: '', text: '' });
  const load = () => { setBad(false); proof().then((m) => m.readSlips()).then((s) => setSlip(s[0]), () => setBad(true)); };
  useEffect(load, []);
  const paid = slip ? `0x${slip.rows[0].slice(24)}` : '', people = [ADDR.wokb, vault, paid, `0x${vault.slice(2).split('').reverse().join('')}`.toLowerCase()].map((a) => a.toLowerCase());
  async function ask() {
    setSay({ kind: 'run', text: 'X Layer is reading 7,856 bytes.' });
    try {
      const yes = await (await proof()).checkPayment(who as Hex, parseEther(sum)); turn();
      if (yes) { setSay({ kind: 'yes', text: 'X Layer says the signature is real.' }); setTimeout(open, 900); return; }
      nope(); setSay({ kind: 'no', text: 'No. X Layer read every byte, and the cold key never signed that payment. The first row is the wallet that got paid. Match its last letters.' });
    } catch { setSay({ kind: '', text: lost }); }
  }
  return (
    <div className="hs-lock hs-forge">
      <div>
        <Bytes sig={slip?.sig ?? null} mood={say.kind} />
        <p className="hs-cap">The signature you took. All 7,856 bytes.</p>
      </div>
      <div className="hs-do">
        <p>A signature only counts for the exact payment it was made for. This is the raw order, as X Layer keeps it. Work out who got paid. The slip already told you how much.</p>
        <ol className="hs-raw">{(slip?.rows ?? Array.from({ length: 5 }, () => '0'.repeat(64))).map((r, i) => { const n = r.match(/^0*/)![0].length; return <li key={i}><code><s>{r.slice(0, n)}</s>{r.slice(n)}</code></li>; })}</ol>
        <fieldset className="hs-pick"><legend>Who got paid</legend><div>{(slip ? people : ['', '', '', '']).map((a, i) => <label key={i}><input className="vh" type="radio" name="hs-who" disabled={!a} checked={!!a && who === a} onChange={() => setWho(a)} /><span>{a ? short(a) : '…'}</span></label>)}</div></fieldset>
        <fieldset className="hs-pick"><legend>How much, in OKB</legend><div>{SUMS.map((s) => <label key={s}><input className="vh" type="radio" name="hs-sum" checked={sum === s} onChange={() => setSum(s)} /><span>{s}</span></label>)}</div></fieldset>
        <button className="primary" onClick={ask} disabled={!who || !sum || say.kind === 'run' || say.kind === 'yes'}>{say.kind === 'run' ? 'Asking X Layer' : 'Ask X Layer'}</button>
        <p className={`hs-say is-${say.kind}`} role="status">{bad ? <>{lost} <button type="button" className="linkbtn" onClick={load}>Ask again</button></> : say.text}</p>
      </div>
    </div>
  );
}

/* Every byte of the signature as one small square. It lights up in a wave while X Layer reads it. */
const COLS = 112, ROWS = 71;
function Bytes({ sig, mood }: { sig: Hex | null; mood: Say['kind'] }) {
  const ref = useRef<HTMLCanvasElement>(null), still = useReducedMotion() ?? false;
  useEffect(() => {
    const c = ref.current; if (!c) return; const g = c.getContext('2d')!, bytes = sig ? Array.from({ length: (sig.length - 2) / 2 }, (_, i) => parseInt(sig.slice(2 + i * 2, 4 + i * 2), 16)) : [];
    const t0 = performance.now(); let id = 0;
    const draw = (now: number) => {
      const t = (now - t0) / 1000, reach = mood === 'run' ? (t * 1.1) % 1.3 : mood === 'yes' ? (still ? 9 : t * 1.7) : 9; g.clearRect(0, 0, c.width, c.height);
      for (let i = 0; i < COLS * ROWS; i++) { const x = i % COLS, y = Math.floor(i / COLS), v = i < bytes.length ? bytes[i] / 255 : 0, d = (x / COLS + y / ROWS) / 2, lit = mood === 'run' ? Math.max(0, 1 - Math.abs(d - reach) * 9) : mood === 'yes' ? (d < reach ? 1 : 0) : 0;
        const shake = mood === 'no' && !still && t < .45 ? Math.sin(t * 60 + y) * 5 * (1 - t / .45) : 0;
        g.fillStyle = lit > .02 ? `rgba(155,242,74,${.16 + v * .84 * lit})` : `rgba(226,232,234,${.05 + v * .62})`; g.fillRect(x * 8 + 1 + shake, y * 8 + 1, 6, 6); }
      if (!still && (mood === 'run' || (mood === 'yes' && t < 1) || (mood === 'no' && t < .5))) id = requestAnimationFrame(draw);
    };
    id = requestAnimationFrame(draw); return () => cancelAnimationFrame(id);
  }, [sig, mood, still]);
  return <canvas ref={ref} className="hs-bytes" width={COLS * 8} height={ROWS * 8} aria-hidden="true" />;
}
