import { useSyncExternalStore } from 'react';

/* The guided mode: on or off, remembered for this visit. Somebody who joined the bounty starts with it on. */
const KEY = 'sluice.guided', calls = new Set<() => void>();
const read = () => { try { return sessionStorage.getItem(KEY); } catch { return null; } };
// A link that ends in ?guide=1 starts with it on: it is the one we hand to somebody who has to move to their wallet's browser.
let state = read() ?? (/[?&]guide=1\b/.test(location.search + location.hash) ? 'on' : null);
export const setGuided = (on: boolean) => { state = on ? 'on' : 'off'; try { sessionStorage.setItem(KEY, state); } catch { /* it lasts until the page closes */ } calls.forEach((f) => f()); };
export const useGuided = (tester: boolean) => {
  const s = useSyncExternalStore((f) => { calls.add(f); return () => { calls.delete(f); }; }, () => state);
  return s ? s === 'on' : tester;
};
