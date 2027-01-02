import { useCallback, useEffect, useRef, useState } from 'react';
import type { Address } from 'viem';
import { STEPS, TooMany, findSteps, readProgress, readTester, type Progress } from './bounty';

/* The last reading, so moving between pages does not start again from nothing. */
let last: { account: Address; progress: Progress } | null = null;
const looked = new Set<Address>();   // wallets whose steps were looked up already, in this visit
/* One search for one wallet, however many parts of the page wait for it. */
const going = new Map<Address, { job: Promise<number>; ears: Set<(percent: number) => void> }>();
function searchOnce(account: Address, tell: (percent: number) => void) {
  let g = going.get(account);
  if (!g) {
    const ears = new Set<(percent: number) => void>();
    g = { ears, job: findSteps(account, (n) => ears.forEach((f) => f(n))).finally(() => going.delete(account)) };
    going.set(account, g);
  }
  g.ears.add(tell); return g.job;
}

/* The tester's place in the checklist. It reads again after each transaction and when they come back to the tab.
   In a browser that never saw their steps, it finds them on X Layer by itself. Nobody should read "0 of 9" after a day of work. */
export function useTester(account: Address | null, always = false) {
  const [tester, setTester] = useState(readTester);
  const [progress, setProgress] = useState<Progress | null>(() => (last && last.account === account ? last.progress : null));
  const [fails, setFails] = useState(0), failed = fails > 0;
  const now = useRef(account); now.current = account;   // an answer about the wallet before this one is dropped
  const reload = useCallback(() => {
    setTester(readTester());
    if (!account) { setProgress(null); return Promise.resolve(); }
    return readProgress(account).then((p) => { if (now.current !== account) return; last = { account, progress: p }; setProgress(p); setFails(0); }, () => { if (now.current === account) setFails((n) => n + 1); });
  }, [account]);
  useEffect(() => {
    reload();
    const back = () => { if (!document.hidden) reload(); };
    addEventListener('sluice:step', reload); document.addEventListener('visibilitychange', back);
    return () => { removeEventListener('sluice:step', reload); document.removeEventListener('visibilitychange', back); };
  }, [reload]);
  // X Layer did not answer: ask again by itself, a little later each time.
  useEffect(() => { if (!fails) return; const t = setTimeout(() => { if (!document.hidden) reload(); }, Math.min(1000 * 2 ** (fails - 1), 15_000)); return () => clearTimeout(t); }, [fails, reload]);
  const [finding, setFinding] = useState<number | null>(null);
  useEffect(() => { setFinding(null); setProgress(last?.account === account ? last.progress : null); }, [account]);   // never another wallet's steps
  const search = useCallback(async () => {
    if (!account) return 0;
    setFinding((n) => n ?? 0);
    const n = await searchOnce(account, (p) => { if (now.current === account) setFinding(p); }); looked.add(account);
    await reload(); if (now.current === account) setFinding(null); return n;
  }, [account, reload]);
  const [trouble, setTrouble] = useState<'' | 'slow' | 'many'>(''); useEffect(() => setTrouble(''), [account]);
  const find = () => search().catch((e) => { setFinding(null); throw e; });   // the button: say that it failed
  // By itself: keep asking until the steps are there, and never show a count that is too low in between.
  const lost = !!account && !!progress?.blank && (always || !!tester) && !looked.has(account);
  useEffect(() => {
    if (!lost) return;
    let on = true, t = 0, wait = 1500;
    const go = () => { search().then(() => on && setTrouble(''), (e) => {
      if (e instanceof TooMany) { looked.add(account!); if (on) { setFinding(null); setTrouble('many'); } return; }
      if (on) { t = window.setTimeout(go, wait); if (wait > 5000) setTrouble('slow'); wait = Math.min(wait * 2, 15_000); }
    }); };
    go();
    return () => { on = false; clearTimeout(t); };
  }, [lost, account, search]);
  const next = progress && STEPS.find((s) => !progress.done[s.id]);
  // Day 2 starts 20 hours after the first sale, by the chain's clock.
  const waiting = !!progress && next?.day === 2 && progress.day2 !== null && progress.now < progress.day2;
  return { tester, progress, next: next ?? null, waiting, failed, reload, /** How far the search for steps from another browser is, in percent. */ finding: finding ?? (lost ? 0 : null), /** Why that search has no answer: X Layer is slow, or the wallet sent too much to look through. */ trouble, find };
}
export const when = (seconds: number) => new Date(seconds * 1000).toLocaleString('en', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
