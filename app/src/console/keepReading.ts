import { justLanded } from '../actions';

/* Reads now, every 15 seconds, and when somebody comes back to the tab. A read that fails is asked again within a second or two.

   X Layer has many servers, and one of them can be a block behind the transaction that was just confirmed. Its answer would bring back the
   old amounts, and with them a button that was already pressed. So the first reading after a transaction asks for the block that
   transaction is in: a server that does not have it yet says so, and is asked again. Only the newest question may answer. */
const late = (ms: number) => new Promise<never>((_, no) => { setTimeout(() => no(new Error('no answer')), ms); });

export function keepReading<T>(ask: (at?: bigint) => Promise<T>, show: (v: T) => void, once = false): () => void {
  let t = 0, turn = 0, wait = 800, tries = 0, on = true, at = justLanded();
  const go = async () => {
    const mine = ++turn; clearTimeout(t);
    let next = 15_000;
    if (!document.hidden) {   // nobody is looking: leave the network alone
      try {
        const got = await Promise.race([ask(at), late(Math.min(6000 + tries * 3000, 20_000))]);   // a slow connection gets longer each time
        if (!on || mine !== turn) return;
        show(got); wait = 800; tries = 0;
        if (once) return stop();
        if (at !== undefined) { at = undefined; next = 5000; }   // then what happened after it
      } catch {
        next = wait; wait = Math.min(wait * 2, 3000);
        if (++tries >= 6) at = undefined;   // better the newest answer there is than none
      }
    }
    if (on && mine === turn) t = window.setTimeout(go, next);
  };
  const stop = () => { on = false; clearTimeout(t); document.removeEventListener('visibilitychange', go); };
  document.addEventListener('visibilitychange', go);
  go();
  return stop;
}
