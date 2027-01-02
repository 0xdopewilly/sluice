/// PQ keystore Web Worker. The warm ML-DSA-65 key is made, unlocked and used only in here: the page gets its public
/// key, an encrypted copy and signatures, never the seed. The cold SLH-DSA seed does pass through the page, because it
/// has to be printed on the Recovery Card and typed or loaded back. The page holds it from the moment the keys are made
/// until the vault is live, and again while a loaded card is on the Withdraw screen. It is never saved in the browser.
/// Every key and signature is made with xlayer-pqc, X Layer's official SDK (vendor/xlayer-pqc, unchanged).
import * as ml from 'xlayer-pqc/ml-dsa';
import * as slh from 'xlayer-pqc/slh-dsa';
import { keccak_256 } from '@noble/hashes/sha3.js';
import { bytesToHex, hexToBytes, randomBytes } from '@noble/hashes/utils.js';

const strip = (h: string) => hexToBytes(h.replace(/^0x/, ''));
const x = (u: Uint8Array) => ('0x' + bytesToHex(u)) as `0x${string}`;
// Copy into a fresh ArrayBuffer so WebCrypto's BufferSource typing (no SharedArrayBuffer) is satisfied.
const ab = (u: Uint8Array): ArrayBuffer => { const b = new ArrayBuffer(u.byteLength); new Uint8Array(b).set(u); return b; };

let warmSeed: Uint8Array | null = null;
let warm: { publicKey: Uint8Array; secretKey: Uint8Array } | null = null;
let nextSeed: Uint8Array | null = null; // a replacement warm key, waiting for the chain to accept it

function mldsaPkHashOf(pk: Uint8Array) { return x(keccak_256(pk)); }

async function aesKey(password: string, salt: Uint8Array) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: ab(salt), iterations: 200_000, hash: 'SHA-256' },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  );
}

async function seal(seed: Uint8Array, password: string) {
  const salt = randomBytes(16); const iv = randomBytes(12);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: ab(iv) }, await aesKey(password, salt), ab(seed)));
  return { salt: bytesToHex(salt), iv: bytesToHex(iv), ct: bytesToHex(ct) };
}

self.onmessage = async (e: MessageEvent) => {
  const { id, type, payload } = e.data;
  try {
    let result: any = {};
    if (type === 'generateVault') {
      // Fresh warm (32B seed) + cold (48B seed). Warm seed stays; cold seed is returned ONCE for the card.
      warmSeed = randomBytes(32);
      warm = ml.keygenFromSeed(warmSeed);
      const coldSeed = randomBytes(48);
      const cold = slh.keygenFromSeed(coldSeed);
      result = {
        mldsaPkHash: mldsaPkHashOf(warm.publicKey),
        slhRootPk: x(cold.publicKey),
        warmPk: x(warm.publicKey),
        coldSeedHex: bytesToHex(coldSeed), // shown once on the Recovery Card, never persisted
      };
    } else if (type === 'encryptWarm') {
      if (!warmSeed) throw new Error('no warm seed in memory');
      result = await seal(warmSeed, payload.password);
    } else if (type === 'makeNewWarm') {
      nextSeed = randomBytes(32);
      result = { mldsaPkHash: mldsaPkHashOf(ml.keygenFromSeed(nextSeed).publicKey), blob: await seal(nextSeed, payload.password) };
    } else if (type === 'useNewWarm') {
      if (!nextSeed) throw new Error('no new warm key in memory');
      warmSeed = nextSeed; warm = ml.keygenFromSeed(nextSeed); nextSeed = null;
    } else if (type === 'unlockWarm') {
      const b = payload.blob;
      const key = await aesKey(payload.password, hexToBytes(b.salt));
      const seed = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ab(hexToBytes(b.iv)) }, key, ab(hexToBytes(b.ct))));
      warmSeed = seed; warm = ml.keygenFromSeed(seed);
      result = { mldsaPkHash: mldsaPkHashOf(warm.publicKey), warmPk: x(warm.publicKey) };
    } else if (type === 'signML') {
      if (!warm) throw new Error('warm keystore is locked');
      const sig = ml.sign(warm.secretKey, strip(payload.digest));
      result = { pk: x(warm.publicKey), sig: x(sig) };
    } else if (type === 'verifyCold') {
      // Derive the cold pubkey from a pasted/scanned 48-byte seed to prove the Recovery Card is valid.
      const cold = slh.keygenFromSeed(strip('0x' + payload.coldSeedHex.replace(/^0x/, '')));
      result = { slhRootPk: x(cold.publicKey) };
    } else if (type === 'signSLH') {
      // Cold signing uses a transient seed from the Recovery Card; it is never persisted here.
      const cold = slh.keygenFromSeed(strip('0x' + payload.coldSeedHex.replace(/^0x/, '')));
      const sig = slh.sign(cold.secretKey, strip(payload.digest));
      result = { pk: x(cold.publicKey), sig: x(sig) };
    } else if (type === 'lock') {
      warmSeed = null; warm = null; nextSeed = null;
    } else {
      throw new Error('unknown message ' + type);
    }
    (self as any).postMessage({ id, ok: true, result });
  } catch (err: any) {
    (self as any).postMessage({ id, ok: false, error: String(err?.message || err) });
  }
};
