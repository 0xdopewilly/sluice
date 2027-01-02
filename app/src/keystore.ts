// Main-thread proxy to the PQ keystore worker. Returns signatures/pubkeys only; never raw keys.
export type EncBlob = { salt: string; iv: string; ct: string };

let worker: Worker | null = null;
let answered = false;   // has this worker ever said anything?
let seq = 0;
const pending = new Map<number, { resolve: (v: any) => void; reject: (e: any) => void }>();

/** The key maker is gone. That says nothing about the password. */
export class KeyMakerLost extends Error {}

/* A worker that did not load, or went silent, never answers. Then everybody who waits is told, and the next press starts
   a new one. Without this a bad connection, or an update of the site while the page was open, left "Making the keys" up forever. */
function drop(why: string) {
  worker?.terminate(); worker = null;
  const waiting = [...pending.values()]; pending.clear();
  for (const p of waiting) p.reject(new KeyMakerLost(why));
}

function ensure() {
  if (worker) return;
  const w = new Worker(new URL('./pq-worker.ts', import.meta.url), { type: 'module' });
  worker = w; answered = false;
  w.onmessage = (e: MessageEvent) => {
    answered = true;
    const { id, ok, result, error } = e.data;
    const p = pending.get(id);
    if (!p) return;
    pending.delete(id);
    ok ? p.resolve(result) : p.reject(new Error(error));
  };
  w.onerror = (e) => { if (worker === w) drop(answered ? `The key maker stopped. ${e.message ?? ''}`.trim() : 'The key maker could not be loaded. Check your connection and reload the page.'); };
}

const PATIENCE = 90_000;   // a slow phone needs a few seconds for a card signature, never this long
function call<T = any>(type: string, payload?: any): Promise<T> {
  ensure();
  const id = ++seq;
  return new Promise<T>((resolve, reject) => {
    const late = setTimeout(() => { if (pending.has(id)) drop('The key maker did not answer. Reload the page and try again.'); }, PATIENCE);
    const done = <A extends unknown[]>(f: (...a: A) => void) => (...a: A) => { clearTimeout(late); f(...a); };
    pending.set(id, { resolve: done(resolve), reject: done(reject) });
    worker!.postMessage({ id, type, payload });
  });
}

export const keystore = {
  generateVault: () => call<{ mldsaPkHash: `0x${string}`; slhRootPk: `0x${string}`; warmPk: `0x${string}`; coldSeedHex: string }>('generateVault'),
  encryptWarm: (password: string) => call<EncBlob>('encryptWarm', { password }),
  unlockWarm: (blob: EncBlob, password: string) => call<{ mldsaPkHash: `0x${string}`; warmPk: `0x${string}` }>('unlockWarm', { blob, password }),
  signML: (digest: string) => call<{ pk: `0x${string}`; sig: `0x${string}` }>('signML', { digest }),
  verifyCold: (coldSeedHex: string) => call<{ slhRootPk: `0x${string}` }>('verifyCold', { coldSeedHex }),
  signSLH: (coldSeedHex: string, digest: string) => call<{ pk: `0x${string}`; sig: `0x${string}` }>('signSLH', { coldSeedHex, digest }),
  /** A second warm key, for replacing the first. It takes over in the worker only when `useNewWarm` is called. */
  makeNewWarm: (password: string) => call<{ mldsaPkHash: `0x${string}`; blob: EncBlob }>('makeNewWarm', { password }),
  useNewWarm: () => call('useNewWarm'),
  lock: () => call('lock'),
};

// Encrypted warm keys in localStorage (never the plaintext seed), one per key, filed under the hash the vault
// stores for it. A second vault in the same browser never overwrites the first one's key.
const K = 'sluice.warmKeys';
const all = (): Record<string, EncBlob> => { try { return JSON.parse(localStorage.getItem(K) || '{}'); } catch { return {}; } };
export function saveWarmBlob(mldsaPkHash: string, b: EncBlob) { localStorage.setItem(K, JSON.stringify({ ...all(), [mldsaPkHash.toLowerCase()]: b })); }
/** The key for one vault, or nothing. Another vault's key is never handed out in its place. */
export const loadWarmBlob = (mldsaPkHash: string): EncBlob | null => all()[mldsaPkHash.toLowerCase()] ?? null;
