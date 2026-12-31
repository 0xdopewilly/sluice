/* What one visitor did to the public vault, kept in this browser only. It decides the rank on their robber's card. */
export type Robber = { name: string; face: number; tries: number; did: string[]; plan: boolean; tx: string; block: string; opened: boolean };
const KEY = 'sluice.robber', NEW: Robber = { name: '', face: 0, tries: 0, did: [], plan: false, tx: '', block: '', opened: false };
export const cleanName = (s: string) => s.replace(/[^\w@. -]/g, '').replace(/\s+/g, ' ').slice(0, 16);
export function readRobber(): Robber {
  try { const r = { ...NEW, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; return { ...r, name: cleanName(String(r.name)), did: Array.isArray(r.did) ? r.did : [] }; } catch { return NEW; }
}
export const saveRobber = (r: Robber) => { try { localStorage.setItem(KEY, JSON.stringify(r)); } catch { /* a private window: the card lasts until it closes */ } };

export const RANKS = [
  { name: 'Pickpocket', how: 'Try one attack.' },
  { name: 'Safecracker', how: 'Try all of them.' },
  { name: 'Mastermind', how: 'Plan a robbery of your own.' },
  { name: 'Most wanted', how: 'Do it for real, on chain. Your card turns green and shows the transaction.' },
] as const;
/** The highest rank earned so far, or -1 before the first try. `all` is how many attacks are on the board. */
export const rankOf = (r: Robber, all: number) => (r.tx ? 3 : r.plan ? 2 : r.did.length >= all ? 1 : r.tries ? 0 : -1);
export const earned = (r: Robber, all: number) => [r.tries > 0, r.did.length >= all, r.plan, !!r.tx];
