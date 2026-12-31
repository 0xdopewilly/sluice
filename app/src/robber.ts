/* What one visitor did to the public vault, kept in this browser only. It decides the rank on their robber's card. */
export type Robber = { name: string; face: number; tries: number; did: string[]; plan: boolean; tx: string; block: string; opened: boolean;
  /** How many of the three locks are open, when the first turn was, and how long all three took. */
  locks: number; start: number; took: number;
  /** Past the door: they said who they are, or walked past it. */
  in: boolean };
const KEY = 'sluice.robber', NEW: Robber = { name: '', face: 0, tries: 0, did: [], plan: false, tx: '', block: '', opened: false, locks: 0, start: 0, took: 0, in: false };
/** An X name, however it was typed or pasted: name, @name or a link to the profile. X allows letters, numbers and _, 15 at most. */
export const cleanName = (s: string) => { const n = s.trim().replace(/^.*(?:x|twitter)\.com\//i, '').split(/[/?#]/)[0].replace(/\W/g, '').slice(0, 15); return n && `@${n}`; };
export function readRobber(): Robber {
  try { const r = { ...NEW, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; return { ...r, name: cleanName(String(r.name)), did: Array.isArray(r.did) ? r.did : [] }; } catch { return NEW; }
}
export const saveRobber = (r: Robber) => { try { localStorage.setItem(KEY, JSON.stringify(r)); } catch { /* a private window: the card lasts until it closes */ } };

export const RANKS = [
  { name: 'Pickpocket', how: 'Get past the guard.' },
  { name: 'Safecracker', how: 'Find the stolen signature.' },
  { name: 'Mastermind', how: 'Make X Layer say it is real.' },
  { name: 'Most wanted', how: 'Do it for real, on chain. Your card turns green and shows the transaction.' },
] as const;
/** The highest rank earned so far, or -1 before the first lock is open. */
export const rankOf = (r: Robber) => (r.tx ? 3 : Math.min(3, r.locks) - 1);
export const earned = (r: Robber) => [r.locks > 0, r.locks > 1, r.locks > 2, !!r.tx];
/** 4:12, or 1h 05m for the patient ones. */
export const clock = (ms: number) => { const s = Math.max(0, Math.floor(ms / 1000)), m = Math.floor(s / 60); return m < 60 ? `${m}:${String(s % 60).padStart(2, '0')}` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`; };
