import { useSyncExternalStore } from 'react';

/* The guided mode: on or off, remembered for this visit. Somebody who joined the bounty starts with it on. */
const KEY = 'sluice.guided', calls = new Set<() => void>();
const read = () => { try { return sessionStorage.getItem(KEY); } catch { return null; } };
let state = read();
export const setGuided = (on: boolean) => { state = on ? 'on' : 'off'; try { sessionStorage.setItem(KEY, state); } catch { /* it lasts until the page closes */ } calls.forEach((f) => f()); };
export const useGuided = (tester: boolean) => {
  const s = useSyncExternalStore((f) => { calls.add(f); return () => { calls.delete(f); }; }, () => state);
  return s ? s === 'on' : tester;
};
