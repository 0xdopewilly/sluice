/* Reads now, every 15 seconds, and when somebody comes back to the tab. A read that fails is asked again within a second or two: one of X Layer's
   servers may not know a vault that was made a moment ago, and a screen that waits for it must not wait for the next round. */
const late = () => new Promise<never>((_, no) => { setTimeout(() => no(new Error('no answer')), 6000); });

export function keepReading(read: () => Promise<unknown>): () => void {
  let t = 0, turn = 0, wait = 800, on = true;
  const go = async () => {
    const mine = ++turn; clearTimeout(t);
    let next = 15_000;
    if (!document.hidden) {   // nobody is looking: leave the network alone
      try { await Promise.race([read(), late()]); wait = 800; } catch { next = wait; wait = Math.min(wait * 2, 3000); }
    }
    if (on && mine === turn) t = window.setTimeout(go, next);
  };
  go();
  document.addEventListener('visibilitychange', go);
  return () => { on = false; clearTimeout(t); document.removeEventListener('visibilitychange', go); };
}
