import { useCallback, useEffect, useState } from 'react';
import type { Address } from 'viem';
import { STEPS, readProgress, readTester, type Progress } from './bounty';

/* The last reading, so moving between pages does not start again from nothing. */
let last: { account: Address; progress: Progress } | null = null;

/* The tester's place in the checklist. It reads again after each transaction and when they come back to the tab. */
export function useTester(account: Address | null) {
  const [tester, setTester] = useState(readTester);
  const [progress, setProgress] = useState<Progress | null>(() => (last && last.account === account ? last.progress : null));
  const [failed, setFailed] = useState(false);
  const reload = useCallback(() => {
    setTester(readTester());
    if (!account) { setProgress(null); return Promise.resolve(); }
    return readProgress(account).then((p) => { last = { account, progress: p }; setProgress(p); setFailed(false); }, () => setFailed(true));
  }, [account]);
  useEffect(() => {
    reload();
    const back = () => { if (!document.hidden) reload(); };
    addEventListener('sluice:step', reload); document.addEventListener('visibilitychange', back);
    return () => { removeEventListener('sluice:step', reload); document.removeEventListener('visibilitychange', back); };
  }, [reload]);
  const next = progress && STEPS.find((s) => !progress.done[s.id]);
  // Day 2 starts 20 hours after the first sale, by the chain's clock.
  const waiting = !!progress && next?.day === 2 && progress.day2 !== null && progress.now < progress.day2;
  return { tester, progress, next: next ?? null, waiting, failed, reload };
}
export const when = (seconds: number) => new Date(seconds * 1000).toLocaleString('en', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
