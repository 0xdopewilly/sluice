/* What the transaction pill is showing. Apart from the pill itself, so a page can
   speak through it without loading its animation library first. */
export type TxPhase = 'signing' | 'pending' | 'mined' | 'failed' | 'blocked';
export type TxIslandState = {
  phase: TxPhase;
  title: string;
  detail?: string;
  href?: string;
  /** Name of the explorer the link opens. Default "Explorer". */
  linkLabel?: string;
  /** While it is pending: is the wallet asking, or is it on its way to X Layer? */
  at?: 'wallet' | 'chain';
};

/* ------------------------------------------------------------------ store */

let current: TxIslandState | null = null;
const listeners = new Set<() => void>();
const emit = () => { listeners.forEach((cb) => cb()); };

export const txIsland = {
  /** Show a state. Calling it again while one is up morphs the same pill. */
  show(s: TxIslandState): void { current = { ...s }; emit(); },
  /** Collapse the pill. A no-op when nothing is showing. */
  hide(): void { if (current === null) return; current = null; emit(); },
  get(): TxIslandState | null { return current; },
  subscribe(cb: () => void): () => void {
    listeners.add(cb);
    return () => { listeners.delete(cb); };
  },
};
