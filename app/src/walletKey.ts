import { type Address, getAddress, isAddress, parseAbi } from 'viem';
import { pub } from './chain';

/* Has this wallet switched off its old key? X Layer keeps the answer in its own contract, and we only read it. */
export const EOA_POLICY = '0x97cfA1F04861fEC1d3093Caae908261Fbe4e61Ae' as Address;
export type WalletKey = 'off' | 'on' | 'contract';

/* X Layer's own badge, "X Layer Quantum Protection SBT". Two contracts give it out, and both
   keep their pictures on OKX's file server. A wallet has the badge if either one says so. */
export const BADGES = ['0xb6cFCEf7BFA347e9976d2a22Eec6b8E48002Db04', '0xCA8dc945Efa666a52159DAA9E2c3145F8979806F'].map((a) => getAddress(a.toLowerCase()));

/** True, false, or null when X Layer did not answer, so we never say "no badge" by mistake. */
export async function readBadge(who: Address): Promise<boolean | null> {
  const held = await Promise.all(BADGES.map((address) => pub.readContract({ address, abi: parseAbi(['function balanceOf(address) view returns (uint256)']), functionName: 'balanceOf', args: [who] }).then((n) => n > 0n, () => null)));
  return held.includes(true) ? true : held.includes(null) ? null : false;
}

/** An X Layer address as people paste it: 0x…, or OKX's XKO… form of the same address. */
export function toWallet(text: string): Address | null {
  const t = text.trim().replace(/^xko/i, '0x');
  return isAddress(t, { strict: false }) ? getAddress(t.toLowerCase()) : null;
}

export async function readWalletKey(who: Address): Promise<WalletKey> {
  const [off, code] = await Promise.all([
    pub.readContract({ address: EOA_POLICY, abi: parseAbi(['function isEoaSignDisabled(address) view returns (bool)']), functionName: 'isEoaSignDisabled', args: [who] }),
    pub.getCode({ address: who }),
  ]);
  if (off) return 'off';
  return code && code !== '0x' && !code.toLowerCase().startsWith('0xef0100') ? 'contract' : 'on';   // 0xef0100 marks a wallet with smart features, not a contract
}
