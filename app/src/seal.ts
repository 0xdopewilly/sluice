import { ml_kem768 } from '@noble/post-quantum/ml-kem.js';
import { type Address, bytesToHex, encodeAbiParameters, hexToBytes, parseAbiParameters } from 'viem';
import { REPORT_KEY } from './bountyKey';

/* Seals a report so that only the team can read it, now or after a quantum computer exists. ML-KEM-768 makes a one-time
   key and AES-256-GCM locks the text with it. The wallet and the contract are bound in, so nobody can copy a sealed
   report from the chain and send it as their own.
   Layout: version 1 (1 byte), ML-KEM ciphertext (1088), AES nonce (12), locked text. */
export async function seal(text: string, tester: Address, contract: Address): Promise<`0x${string}`> {
  const { cipherText, sharedSecret } = ml_kem768.encapsulate(Uint8Array.from(atob(REPORT_KEY), (c) => c.charCodeAt(0)));
  const base = await crypto.subtle.importKey('raw', sharedSecret as BufferSource, 'HKDF', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: new TextEncoder().encode('SLUICE_REPORT_V1') }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
  sharedSecret.fill(0);
  const iv = crypto.getRandomValues(new Uint8Array(12)), additionalData = hexToBytes(encodeAbiParameters(parseAbiParameters('uint256, address, address'), [196n, contract, tester])) as BufferSource;
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, key, new TextEncoder().encode(text)));
  const out = new Uint8Array(1 + cipherText.length + 12 + body.length);
  out[0] = 1; out.set(cipherText, 1); out.set(iv, 1 + cipherText.length); out.set(body, 13 + cipherText.length);
  if (out.length > 12_000) throw new Error('The report is too long. Shorten it a little.');
  return bytesToHex(out);
}
