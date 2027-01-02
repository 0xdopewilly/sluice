import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { motion, useReducedMotion, useSpring } from 'motion/react';
import { type Address, formatEther, parseEther } from 'viem';
import { pub } from '../chain';
import { STEPS, type StepId } from '../bounty';
import { StepRing } from '../fx/StepRing';
import { txIsland } from '../fx/txStore';
import { setGuided } from '../guided';
import { OpenInWallet, useNoWallet } from '../fx/CopyLink';
import { go, type ConsoleTab } from '../site';
import { when, type useTester } from '../useTester';
import { Remind } from './Remind';
import '../styles/coach.css';

/* The guide. It darkens the page, lights the one thing to press next, and moves on by itself when X Layer says the
   step is done. While it is on, a press anywhere else does nothing, so nobody changes a setting by accident.
   After the Kites clip "Spotlight tour on a foldable phone" by @_Kavsoft: the opening slides and reshapes from one
   target to the next, and the card travels with it.

   Each screen marks its own next control with data-guide. The guide only picks from the marks its step allows. */
type Mark = 'password' | 'choose' | 'create' | 'unlock' | 'register' | 'fund' | 'buy' | 'sell' | 'kill' | 'withdraw' | 'card' | 'sweep';
const OPEN: Mark[] = ['unlock', 'register'];   // 'unlock' shows only when the key is in another browser
const MARKS: Record<StepId, Mark[]> = {
  made: ['password', 'choose', 'create'], session: OPEN, funded: ['fund'], bought: [...OPEN, 'buy', 'fund'], sold: [...OPEN, 'sell', 'buy', 'fund'],
  again: [...OPEN, 'sell', 'buy', 'fund'], stopped: ['unlock', 'kill'], hotout: ['unlock', 'withdraw'], coldout: ['card', 'sweep'],
};
const SAY: Record<Mark, [title: string, say: string]> = {
  password: ['Choose a password', 'Use 8 characters or more, then press Make my keys. Write the password down now. You need it again on day 2, and nobody can reset it.'],
  choose: ['Show that you have your card', 'Your Recovery Card was just saved as a file. Press the green button and pick it. This file is the only thing that opens your savings, so keep it safe and show it to nobody.'],
  create: ['Create the vault', 'Every amount is already at its lowest, so there is nothing to change. Press the button and confirm in your wallet.'],
  unlock: ['This vault lives in another browser', ''],
  register: ['Start the bot', 'Press Start the bot. Every amount is already at its lowest. Your wallet can ask twice: once for the limits, once for a little OKB.'],
  fund: ['Give the bot a little OKB', 'The amount is already set to the least you need. It is the only money the bot can reach.'],
  buy: ['Let the bot buy', 'Press Buy. The bot buys a small coin with a tiny amount. You only confirm the gas.'],
  sell: ['Now sell it', 'Press Sell all. Watch a part of the sale fall into your savings.'],
  kill: ['Imagine the bot key was stolen', 'Press the red button and keep holding until it is full. Every bot key dies at once. Your money stays in the vault, and you take it out next.'],
  withdraw: ['Take back the bot\'s money', 'Press the button and confirm. It goes straight to your wallet.'],
  card: ['Load your Recovery Card', 'Press the button and pick the card file you saved on day 1. If you kept it as text, paste it instead.'],
  sweep: ['Open your savings', 'Press and hold until it is full. Your browser signs for a few seconds, then you confirm in your wallet.'],
};
const DONE: Record<StepId, string> = {
  made: 'Your vault is live', session: 'The bot has its limits', funded: 'The bot has money to use', bought: 'The bot bought it', sold: 'Sold, and your savings grew',
  again: 'That is day 2 of trading', stopped: 'Every bot key is dead', hotout: 'The bot\'s money is back with you', coldout: 'Your savings are back with you',
};
const AGAIN: Partial<Record<Mark, string>> = {
  register: 'The bot key was forgotten when you closed the page, on purpose. So start the bot again.',
  buy: 'The same again, a day later. Press Buy and confirm.',
};
const PAD = 10, GAP = 20, SPRING = { stiffness: 247, damping: 27 };
const seen = (e: Element) => { const r = e.getBoundingClientRect(); return r.width > 4 && r.height > 4 && !e.closest('[inert]'); };
const wide = matchMedia('(min-width: 821px)');
const okb = (v: bigint) => Number(formatEther(v)).toLocaleString('en', { maximumSignificantDigits: 4, maximumFractionDigits: 8 });

export function Coach({ at, account, connect, tab, setTab, vault, setVault, toKey, toWithdraw }: {
  at: ReturnType<typeof useTester>; account: Address | null; connect: () => void; tab: ConsoleTab; setTab: (t: ConsoleTab) => void; vault: Address | null; setVault: (v: Address) => void;
  /** Both turn the guide off: where the card makes a new key, and the Withdraw screen. */ toKey: () => void; toWithdraw: () => void;
}) {
  const { tester, progress, next, waiting, failed, finding, trouble } = at;
  const noWallet = useNoWallet(), calm = useReducedMotion() ?? false, tx = useSyncExternalStore(txIsland.subscribe, txIsland.get), desk = useSyncExternalStore((f) => { wide.addEventListener('change', f); return () => wide.removeEventListener('change', f); }, () => wide.matches);
  const [read, setRead] = useState<Record<string, true>>({}), [mark, setMark] = useState<{ el: HTMLElement; id: Mark } | null>(null), [slow, setSlow] = useState(false), [dead, setDead] = useState(false), [moved, setMoved] = useState(false), [stuck, setStuck] = useState(false), [remake, setRemake] = useState<Address | null>(null);
  const [cheer, setCheer] = useState<StepId | null>(null), [purse, setPurse] = useState<bigint | null>(null), [look, setLook] = useState(0), [nudge, setNudge] = useState(0), [copied, setCopied] = useState(false);
  const card = useRef<HTMLDivElement>(null), had = useRef<{ who: Address | null; done: string[] } | null>(null), n = progress?.count ?? 0;

  // A finished step gets its moment, then the light moves on.
  useEffect(() => {
    if (!progress) return;
    const was = had.current, done = Object.keys(progress.done); had.current = { who: account, done };
    if (!was || was.who !== account || finding !== null) return;   // steps from another browser come back quietly
    const fresh = STEPS.filter((s) => done.includes(s.id) && !was.done.includes(s.id)).at(-1);
    if (fresh) setCheer(fresh.id);
  }, [progress, account]);
  useEffect(() => { if (!cheer) return; const t = setTimeout(() => setCheer(null), 1600); return () => clearTimeout(t); }, [cheer]);

  // Without the bounty the guide covers one full loop, which is day 1.
  // Somebody whose first vault lives in another browser can start again with a new one here.
  const again = !!remake && progress?.vault === remake, step = again ? STEPS[0] : next && !waiting && (tester || next.day === 1) ? next : null;
  useEffect(() => { if (step && !cheer && account) setTab(step.tab); /* only when the step changes, never against the person */ // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step?.id, cheer, account]);
  // The vault that counts is the one that got furthest. Work on that one.
  useEffect(() => { if (!again && progress?.vault && vault && progress.vault.toLowerCase() !== vault.toLowerCase()) setVault(progress.vault); }, [again, progress?.vault, vault, setVault]);

  // Enough OKB for what is left? Asked at each step, and again while it is short.
  const needs = !progress || progress.done.funded ? parseEther('0.0002') : parseEther('0.0025'), short = purse !== null && purse < needs;
  useEffect(() => {
    if (!account) { setPurse(null); return; }
    let on = true; const ask = () => pub.getBalance({ address: account }).then((v) => on && setPurse(v), () => {});
    ask(); const t = short ? setInterval(ask, 12_000) : 0;
    return () => { on = false; clearInterval(t); };
  }, [account, step?.id, short, look]);

  const hello = !!tester && n === 0 && !read.hello, many = trouble === 'many' && !read.many, plain = !account || hello || !progress || finding !== null || many || short || !step || !!cheer;
  // Which control is next? The screens say so themselves; this only listens.
  useEffect(() => {
    setMark(null); setSlow(false); setStuck(false);
    if (plain || !step) return;
    const find = () => {
      setDead(step.tab === 'session' && !!document.querySelector('.sw[data-state="killed"]')); setMoved(!!document.querySelector('.sw[data-moved]'));
      for (const id of MARKS[step.id]) { const el = [...document.querySelectorAll<HTMLElement>(`[data-guide="${id}"]`)].find(seen); if (el) { setMark((m) => (m?.el === el && m.id === id ? m : { el, id })); return; } }
      setMark(null);
    };
    find(); const h = setInterval(find, 200), t = setTimeout(() => setSlow(true), 900), l = setTimeout(() => setStuck(true), 12_000);
    return () => { clearInterval(h); clearTimeout(t); clearTimeout(l); };
  }, [plain, step, tab]);

  // The opening and the card, in page coordinates, so scrolling never makes them lag.
  const x = useSpring(0, SPRING), y = useSpring(0, SPRING), w = useSpring(0, SPRING), h = useSpring(0, SPRING), cx = useSpring(0, SPRING), cy = useSpring(0, SPRING), shown = useRef(false);
  const el = mark?.el ?? null;
  useLayoutEffect(() => {
    if (!el) { shown.current = false; return; }
    const put = (v: typeof x, to: number) => { if (!shown.current || calm) v.jump(to); else if (Math.abs(v.get() - to) > 0.4 || v.isAnimating()) v.set(to); };
    let raf = 0;
    const place = () => {
      const r = el.getBoundingClientRect(), L = r.left + scrollX - PAD, T = r.top + scrollY - PAD, W = r.width + PAD * 2, H = r.height + PAD * 2, c = card.current;
      put(x, L); put(y, T); put(w, W); put(h, H);
      if (c && desk) {
        const cw = c.offsetWidth, ch = c.offsetHeight, edge = innerWidth - 16, mid = T + H / 2 - ch / 2, right = L + W + GAP + cw < edge, left = L - GAP - cw > 16;
        put(cx, right ? L + W + GAP : left ? L - GAP - cw : Math.min(edge - cw, Math.max(16, L + W / 2 - cw / 2)));
        put(cy, right || left ? Math.max(scrollY + 84, mid) : r.top - ch - GAP > 80 ? T - ch - GAP : T + H + GAP);
      }
      shown.current = true; raf = requestAnimationFrame(place);
    };
    place(); return () => cancelAnimationFrame(raf);
  }, [el, desk, calm, x, y, w, h, cx, cy]);
  useEffect(() => {
    if (!el) return;
    let own = false; const mine = () => { own = true; };
    const where = () => { const r = el.getBoundingClientRect(), room = desk ? innerHeight : innerHeight - (card.current?.offsetHeight ?? 0) - 24; return { r, room, tall: r.height > room - 120 }; };
    const aim = () => { const { r, room, tall } = where(); scrollTo({ top: Math.max(0, scrollY + (tall ? r.top - 96 : r.top + r.height / 2 - (room + 64) / 2)), behavior: calm ? 'auto' : 'smooth' }); };
    const t = setTimeout(aim, 120);   // after the screen has settled
    // The page can still grow or shrink above it, and take the button off the screen. Look again until the person scrolls for themselves.
    const again = setInterval(() => { if (own) return; const { r, room, tall } = where(); if (tall ? r.top > room - 120 || r.bottom < 120 : r.top < 64 || r.bottom > room) aim(); }, 700);
    addEventListener('wheel', mine, { passive: true }); addEventListener('touchmove', mine, { passive: true });
    return () => { clearTimeout(t); clearInterval(again); removeEventListener('wheel', mine); removeEventListener('touchmove', mine); };
  }, [el, desk, calm]);

  // From the press until X Layer confirms the step, the button is out of reach. Pressing twice would pay twice.
  const busy = !!tx && (tx.phase === 'signing' || tx.phase === 'pending'), wrong = !!tx && tx.phase === 'failed', sent = useRef<Mark | null>(null);
  useEffect(() => { if (busy && mark) sent.current = mark.id; else if (wrong) sent.current = null; }, [busy, wrong, mark]);
  const landed = !!mark && !busy && tx?.phase === 'mined' && sent.current === mark.id;
  // Only the lit control can be pressed. Everything else is out of reach of a finger, though scrolling still works.
  useEffect(() => { document.body.classList.add('is-guided'); return () => document.body.classList.remove('is-guided'); }, []);
  useEffect(() => {
    if (!el) return;
    el.setAttribute('data-lit', ''); if (landed) el.setAttribute('data-sent', '');
    return () => { el.removeAttribute('data-lit'); el.removeAttribute('data-sent'); };
  }, [el, landed]);
  useEffect(() => { if (desk) el?.querySelector<HTMLElement>('input[type="password"]')?.focus({ preventScroll: true }); }, [el, desk]);
  // A press outside the light makes it blink, so nobody wonders why nothing happened.
  const inside = useCallback((t: EventTarget | null) => !(t instanceof Element) || !!el?.contains(t) || !!t.closest('.coach-card, .fx-txisland, dialog'), [el]);
  useEffect(() => {
    const miss = (e: MouseEvent) => { if (e.isTrusted && !inside(e.target)) setNudge((k) => k + 1); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('dialog[open]')) setGuided(false); };
    addEventListener('click', miss); addEventListener('keydown', key);
    return () => { removeEventListener('click', miss); removeEventListener('keydown', key); };
  }, [inside]);

  const day = <>Step {again ? 1 : Math.min(n + 1, tester ? STEPS.length : 5)} of {tester ? STEPS.length : 5}</>;
  let title: string, say: ReactNode, act: ReactNode = null, key: string;
  if (hello) {
    key = 'hello'; title = `Welcome, @${tester!.x}`; say = <>We light up the one thing to press, and move on when it is done. Five steps today, then four more after 20 hours. You need about 0.005 OKB on X Layer and a safe place for one file.</>;
    act = <button className="primary" onClick={() => setRead((r) => ({ ...r, hello: true }))}>Start</button>;
  } else if (!account && busy) {
    key = 'connect-wait'; title = 'Look at your wallet'; say = 'Approve the connection there. If you do not see a window, click the wallet icon at the top of your browser.';
    act = <button onClick={connect}>Ask it again</button>;
  } else if (!account && noWallet) {
    key = 'move'; title = 'Open this in your wallet app'; say = 'This browser has no wallet in it. Pick your wallet and this page opens inside it. Then the guide goes on.';
    act = <OpenInWallet to={tester ? 'bounty' : 'app?guide=1'} />;
  } else if (!account) {
    key = 'connect'; title = 'Connect your wallet'; say = 'Use one with a little OKB on X Layer. If it asks to add X Layer, say yes. On a phone, open this site in the browser inside your wallet app.';
    act = <button className="primary" onClick={connect}>Connect wallet</button>;
  } else if (!progress) { key = 'reading'; title = failed ? 'X Layer did not answer' : 'Reading X Layer'; say = failed ? 'Check your connection. Then try again.' : 'Looking for the steps you already did.'; if (failed) act = <button className="primary" onClick={at.reload}>Try again</button>;
  } else if (finding !== null) { key = 'finding'; title = 'Finding your steps'; say = trouble === 'slow' ? 'X Layer is slow to answer. We keep asking, and your steps are safe.' : `You did some of them in another browser. X Layer has them all. ${finding}%`;
  } else if (many) { key = 'many'; title = 'Some steps may be missing here'; say = 'This wallet has sent too many transactions for us to look through. Steps from another browser still count on X Layer. To see them, open Sluice in that browser.'; act = <button className="primary" onClick={() => setRead((r) => ({ ...r, many: true }))}>Go on here</button>;
  } else if (cheer) { key = `done-${cheer}`; title = DONE[cheer]; say = tester ? `${n} of ${STEPS.length} steps. X Layer has it on record.` : 'X Layer has it on record.';
  } else if (!step) {
    if (tester && !next) { key = 'end'; title = 'All nine steps are done'; say = 'Your OKB is back with you. One thing is left: tell us what you really think.'; act = <button className="primary" onClick={() => { setGuided(false); go('/bounty/report'); }}>Write the report</button>; }
    else if (tester) { key = 'day1'; title = 'Day 1 is done'; say = <>{progress.saved !== undefined && <>Your first sale saved <strong>{okb(progress.saved)} OKB</strong>. Write that down, the report asks for it. </>}Come back after <strong>{when(progress.day2!)}</strong> with your password and your card file.<Remind at={progress.day2!} /></>; act = <button className="primary" onClick={() => setGuided(false)}>Got it</button>; }
    else { key = 'loop'; title = 'That is the whole loop'; say = <>{progress.saved !== undefined && <>Your savings got <strong>{okb(progress.saved)} OKB</strong>. </>}To take your money out, open Withdraw. Your password takes back the bot's money, and your card opens the savings.</>; act = <button className="primary" onClick={toWithdraw}>Open Withdraw</button>; }
  } else if (short) {
    key = 'short'; title = 'You need OKB on X Layer'; say = <>This wallet has {okb(purse!)} OKB there. {progress.done.funded ? 'You need a little for gas.' : 'About 0.005 is enough for everything.'} On an exchange, withdraw OKB and choose <strong>X Layer</strong> as the network. Send it to your own address:<code>{account}</code></>;
    act = <><button className="primary" onClick={() => setLook((k) => k + 1)}>Check again</button><button onClick={() => { navigator.clipboard?.writeText(account).then(() => setCopied(true), () => {}); }}>{copied ? 'Copied' : 'Copy my address'}</button></>;
  } else if (dead) { key = 'dead'; title = 'This vault was stopped'; say = 'Its bot keys are all dead. Make a new key with your Recovery Card. Then turn the guide on again.'; act = <button className="primary" onClick={toKey}>Make a new key</button>;
  } else if (mark?.id === 'unlock' && mark.el.hasAttribute('data-away')) {
    key = 'away'; title = 'This vault lives in another browser'; say = step.day === 1
      ? 'Its key never leaves the browser you made it in. Open Sluice there with this wallet, and the guide goes on. Or make a new vault here.'
      : 'Its key never leaves the browser you made it in. Open Sluice there with this wallet. If that browser is gone, make a new key with your Recovery Card, then turn the guide on again.';
    act = step.day === 1 ? <button className="primary" onClick={() => setRemake(progress!.vault)}>Make a new vault here</button> : <button className="primary" onClick={toKey}>Use my Recovery Card</button>;
  } else if (!mark) {
    key = stuck ? 'stuck' : slow ? 'moment' : 'next'; title = stuck ? 'This is taking long' : slow ? 'One moment' : step.title; say = stuck ? 'Reload the page. Your vault and your steps are safe. If it stays like this, hide the guide and carry on without it.' : slow ? 'Waiting for X Layer to answer.' : '';
    if (stuck) act = <button className="primary" onClick={() => location.reload()}>Reload the page</button>;
  } else {
    key = mark.id; title = SAY[mark.id][0]; say = (step.day === 2 && AGAIN[mark.id]) || SAY[mark.id][1];
    if (moved && mark.id === 'register') { key += '-moved'; title = 'The price moved'; say = 'This coin left the price range you signed, so the vault protects you and refuses. Start the bot again to sign a new range.'; }
    if (mark.el.querySelector('.warm')) say = `Type your vault password first. ${say}`;   // the field is there only while the key is locked
    if (landed) { key = 'landed'; title = 'It went through'; say = 'Reading it back from X Layer.'; act = null; }
    if (busy && tx) { key = `busy-${tx.phase}`; title = tx.phase === 'signing' ? 'Signing' : tx.at === 'chain' ? 'It is on its way' : 'Look at your wallet'; say = tx.phase === 'signing' ? 'Your browser is making the post-quantum signature. Keep this page open.' : tx.at === 'chain' ? 'X Layer takes a second or two.' : <>{tx.at === 'wallet' ? tx.detail : 'Confirm it in your wallet.'} If you do not see a window, click the wallet icon at the top of your browser.</>; act = null; }
  }

  return createPortal(
    <div className={`coach ${mark && !plain ? 'has-light' : ''} ${desk ? '' : 'is-phone'}`}>
      {mark && !plain ? <motion.div className="coach-light" style={{ x, y, width: w, height: h }}><i key={nudge} className={nudge ? 'is-nudged' : ''} /></motion.div> : <div className="coach-dim" />}
      <motion.section ref={card} className="coach-card" style={mark && !plain && desk ? { x: cx, y: cy } : undefined} aria-label="Guide">
        <header><StepRing done={finding !== null ? 0 : tester ? n : Math.min(n, 5)} of={tester ? STEPS.length : 5} /><span>{finding !== null ? 'Your steps' : step ? day : tester ? `${n} of ${STEPS.length} done` : 'Guide'}</span><button type="button" className="coach-off" onClick={() => setGuided(false)}>Hide the guide</button></header>
        <div key={key} className="coach-say" role="status"><h2>{title}</h2>{say && <p>{say}</p>}</div>
        {wrong && tx && mark && <p className="coach-bad" role="alert">{tx.title}. {tx.detail}{moved ? '' : ' You can press it again.'}</p>}
        {act && <div className="coach-act">{act}</div>}
      </motion.section>
    </div>, document.body);
}
