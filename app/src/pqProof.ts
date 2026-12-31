import { type Hex, decodeFunctionData, encodeAbiParameters, keccak256, parseAbi, parseAbiParameters, stringToHex, zeroHash } from 'viem';
import * as ml from 'xlayer-pqc/ml-dsa';
import * as slh from 'xlayer-pqc/slh-dsa';
import { pub } from './chain';
import proof from '../scripts/proof-txs.json';

/* The same check as scripts/verify-xlayer-pqc.mjs, in the page. It reads a real transaction, rebuilds the exact
   32 bytes that were signed, and asks X Layer's precompile about them with a free eth_call. */
const abi = parseAbi([
  'struct Market { address token; uint128 minPrice; uint128 maxPrice; }',
  'struct Grant { address sessionKey; uint128 dailyCap; uint128 perTxCap; uint64 expiry; Market[] markets; }',
  'function registerSession(bytes pk, bytes sig, Grant grant, uint64 sigExpiry)',
  'function mlDsaKillSwitch(bytes pk, bytes sig, uint64 sigExpiry)',
  'function mlDsaWithdrawHot(bytes pk, bytes sig, address to, uint256 amount, bool unwrap, uint64 sigExpiry)',
  'function coldSweep(bytes pk, bytes sig, address to, address token, uint256 amount, bool unwrap, uint64 sigExpiry)',
  'function rotateMlDsaKey(bytes pk, bytes sig, bytes32 newKeyHash, uint64 sigExpiry)',
]);
const TAG = keccak256(stringToHex('SLUICE_PQ_V1'));
const grantType = [{ type: 'tuple', components: [{ name: 'sessionKey', type: 'address' }, { name: 'dailyCap', type: 'uint128' }, { name: 'perTxCap', type: 'uint128' }, { name: 'expiry', type: 'uint64' },
  { name: 'markets', type: 'tuple[]', components: [{ name: 'token', type: 'address' }, { name: 'minPrice', type: 'uint128' }, { name: 'maxPrice', type: 'uint128' }] }] }] as const;

export type Signed = { hash: Hex; nonce: number; what: string };
export const SIGNED = proof.txs as Signed[];
export type Answer = { scheme: 'ML-DSA-65' | 'SLH-DSA-SHA2-128s'; signed: boolean; changed: boolean };

/* What each action signs, in the same order as the vault. */
function said(data: Hex): { id: number; cold: boolean; pk: Hex; sig: Hex; until: bigint; hash: Hex } {
  const d = decodeFunctionData({ abi, data });
  switch (d.functionName) {
    case 'registerSession': { const [pk, sig, grant, until] = d.args; return { id: 1, cold: false, pk, sig, until, hash: keccak256(encodeAbiParameters(grantType, [grant])) }; }
    case 'mlDsaKillSwitch': { const [pk, sig, until] = d.args; return { id: 2, cold: false, pk, sig, until, hash: zeroHash }; }
    case 'coldSweep': { const [pk, sig, to, token, amount, unwrap, until] = d.args; return { id: 3, cold: true, pk, sig, until, hash: keccak256(encodeAbiParameters(parseAbiParameters('address, address, uint256, bool'), [to, token, amount, unwrap])) }; }
    case 'rotateMlDsaKey': { const [pk, sig, next, until] = d.args; return { id: 4, cold: true, pk, sig, until, hash: keccak256(encodeAbiParameters(parseAbiParameters('bytes32'), [next])) }; }
    case 'mlDsaWithdrawHot': { const [pk, sig, to, amount, unwrap, until] = d.args; return { id: 5, cold: false, pk, sig, until, hash: keccak256(encodeAbiParameters(parseAbiParameters('address, uint256, bool'), [to, amount, unwrap])) }; }
  }
}

/* The robbery's second and third lock. A slip is one signed order of the vault, read from X Layer. */
export type Slip = { hash: Hex; what: string; block: bigint; bytes: number; cold: boolean; gone: bigint; rows: string[]; sig: Hex };
let slips: Promise<Slip[]> | null = null;
export const readSlips = () => slips ??= Promise.all(SIGNED.map(async ({ hash, what }): Promise<Slip> => {
  const { input, blockNumber } = await pub.getTransaction({ hash }), s = said(input), d = decodeFunctionData({ abi, data: input });
  const gone = d.functionName === 'coldSweep' ? d.args[4] : d.functionName === 'mlDsaWithdrawHot' ? d.args[3] : 0n;
  // The first two words only say where the key and the signature start. The order itself comes after them.
  const rows = Array.from({ length: 5 }, (_, i) => input.slice(10 + (i + 2) * 64, 10 + (i + 3) * 64));
  return { hash, what, block: blockNumber!, bytes: (s.sig.length - 2) / 2, cold: s.cold, gone, rows, sig: s.sig };
})).catch((e) => { slips = null; throw e; });
/** Did the cold key sign this payment? X Layer's own SLH-DSA check answers, on the real signature of the one withdrawal. */
export async function checkPayment(to: Hex, amount: bigint): Promise<boolean> {
  const { hash, nonce } = SIGNED[0], d = decodeFunctionData({ abi, data: (await pub.getTransaction({ hash })).input });
  if (d.functionName !== 'coldSweep') throw new Error('That is not the withdrawal.');
  const [pk, sig, , token, , unwrap, until] = d.args, what = keccak256(encodeAbiParameters(parseAbiParameters('address, address, uint256, bool'), [to, token, amount, unwrap]));
  const digest = keccak256(encodeAbiParameters(parseAbiParameters('bytes32, uint256, address, uint8, uint256, uint64, bytes32'), [TAG, 196n, proof.vault as Hex, 3, BigInt(nonce), until, what]));
  const q = slh.ethCallRequest(slh.encodeVerifyInput(ml.fromHex(pk), ml.fromHex(digest, 32), ml.fromHex(sig)));
  return ml.decodeOutput((await pub.call({ to: q.to as Hex, data: q.data as Hex })).data ?? '0x');
}

export async function checkSigned({ hash, nonce }: Signed): Promise<Answer> {
  const tx = await pub.getTransaction({ hash });
  if (tx.to?.toLowerCase() !== proof.vault.toLowerCase()) throw new Error('That transaction was not sent to the vault.');
  const s = said(tx.input);
  const digest = ml.fromHex(keccak256(encodeAbiParameters(parseAbiParameters('bytes32, uint256, address, uint8, uint256, uint64, bytes32'),
    [TAG, 196n, proof.vault as Hex, s.id, BigInt(nonce), s.until, s.hash])), 32);
  const pk = ml.fromHex(s.pk), sig = ml.fromHex(s.sig), changed = Uint8Array.from(digest); changed[0] ^= 1;
  const ask = async (msg: Uint8Array) => {
    const q = s.cold ? slh.ethCallRequest(slh.encodeVerifyInput(pk, msg, sig)) : ml.ethCallRequest(ml.encodeVerifyInput(pk, sig, msg));
    const { data } = await pub.call({ to: q.to as Hex, data: q.data as Hex });
    return ml.decodeOutput(data ?? '0x');
  };
  const [signed, other] = await Promise.all([ask(digest), ask(changed)]);
  return { scheme: s.cold ? 'SLH-DSA-SHA2-128s' : 'ML-DSA-65', signed, changed: other };
}
