// Main-thread proxy to the PQ keystore worker. Returns signatures/pubkeys only; never raw keys.
export type EncBlob = { salt: string; iv: string; ct: string };

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, { resolve: (v: any) => void; reject: (e: any) => void }>();

function ensure() {
  if (!worker) {
    worker = new Worker(new URL('./pq-worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent) => {
      const { id, ok, result, error } = e.data;
      const p = pending.get(id);
      if (!p) return;
      pending.delete(id);
      ok ? p.resolve(result) : p.reject(new Error(error));
    };
  }
}

function call<T = any>(type: string, payload?: any): Promise<T> {
  ensure();
  const id = ++seq;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve, reject });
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
const K = 'sluice.warmKeys', OLD = 'sluice.warmBlob';
const all = (): Record<string, EncBlob> => { try { return JSON.parse(localStorage.getItem(K) || '{}'); } catch { return {}; } };
export function saveWarmBlob(mldsaPkHash: string, b: EncBlob) { localStorage.setItem(K, JSON.stringify({ ...all(), [mldsaPkHash.toLowerCase()]: b })); }
/** The key for one vault. Before keys were filed by hash there was a single slot, so that is the fallback. */
export function loadWarmBlob(mldsaPkHash: string): EncBlob | null {
  const hit = all()[mldsaPkHash.toLowerCase()]; if (hit) return hit;
  const old = localStorage.getItem(OLD); return old ? JSON.parse(old) : null;
}
