import { type Address, type WalletClient } from 'viem';
import { privateKeyToAccount, generatePrivateKey, sign, serializeSignature } from 'viem/accounts';
import {
  factoryAbi, pub, ADDR, PRICE_ONE, vaultAbi, erc20Abi, v2FactoryAbi, v2PairAbi, type Market,
} from './chain';
import { remember } from './steps';

// ---- ephemeral ECDSA session key (hot, low-trust, deliberately exposable for the honeypot) ----
const SK = 'sluice.sessionKey';
export function getSessionKey(): { pk: `0x${string}`; address: Address } {
  let pk = sessionStorage.getItem(SK) as `0x${string}` | null;
  if (!pk) { pk = generatePrivateKey(); sessionStorage.setItem(SK, pk); }
  return { pk, address: privateKeyToAccount(pk).address };
}
export function rotateSessionKey() { sessionStorage.removeItem(SK); return getSessionKey(); }

export type Order = { side: number; token: Address; amountIn: bigint; amountOutMin: bigint; orderNonce: bigint; deadline: bigint };

export async function signOrder(vault: Address, order: Order, pk = getSessionKey().pk): Promise<`0x${string}`> {
  const digest = await pub.readContract({ address: vault, abi: vaultAbi, functionName: 'hashSwapOrder', args: [order] }) as `0x${string}`;
  const signature = await sign({ hash: digest, privateKey: pk });
  return serializeSignature(signature);
}

// ---- generic write + wait ----
// `gas` is an explicit limit: passing it makes viem/OKX SKIP eth_estimateGas, which some wallets botch on the
// 5.3 KB (ML-DSA) / 7.9 KB (SLH-DSA) PQ calldata. We measured real usage on mainnet and buffer ~2x here.
export async function send(
  wallet: WalletClient, address: Address, abi: any, functionName: string, args: any[], value?: bigint, gas?: bigint,
): Promise<`0x${string}`> {
  const hash = await wallet.writeContract({ address, abi, functionName, args, value, gas, account: wallet.account!, chain: wallet.chain });
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== 'success') {
    // Ask the chain why, at the block it failed in, so the person reads a reason and not just "reverted".
    await pub.simulateContract({ address, abi, functionName, args, value, account: wallet.account!, blockNumber: r.blockNumber });
    throw new Error(`${functionName} reverted`);
  }
  remember(address, hash);
  return hash;
}

// Explicit gas limits for the PQ-heavy calls (measured mainnet usage, buffered). Used when OKX estimation is unreliable.
export const GAS = {
  createVault: 5_000_000n, // vault deploy via factory (~3.2M measured)
  registerSession: (tokens: number) => 1_200_000n + 60_000n * BigInt(tokens), // ML-DSA verify + Fusebox eval + charge, plus one price band per token
  rotateMlDsaKey: 900_000n, // SLH-DSA verify, same cost shape as coldSweep
  mlDsaKillSwitch: 600_000n, // ML-DSA verify (~232k measured)
  coldSweep: 900_000n, // SLH-DSA verify + transfer (~340k measured)
  mlDsaWithdrawHot: 700_000n, // ML-DSA verify + transfer/unwrap
  raid: 250_000n, // pinned: a doomed raid reverts early, never pay MetaMask's ballooned estimate
} as const;

// ---- live quotes from the meme V2 pool (997/1000), the same maths the vault uses ----
export type Pool = { exists: boolean; wokb: bigint; token: bigint };
export async function readPool(token: Address): Promise<Pool> {
  const pair = await pub.readContract({ address: ADDR.memeFactory as Address, abi: v2FactoryAbi, functionName: 'getPair', args: [ADDR.wokb as Address, token] }) as Address;
  if (/^0x0+$/.test(pair)) return { exists: false, wokb: 0n, token: 0n };
  const [[r0, r1], token0] = await Promise.all([
    pub.readContract({ address: pair, abi: v2PairAbi, functionName: 'getReserves' }) as Promise<[bigint, bigint, number]>,
    pub.readContract({ address: pair, abi: v2PairAbi, functionName: 'token0' }) as Promise<Address>,
  ]);
  const [wokb, tok] = token0.toLowerCase() === ADDR.wokb.toLowerCase() ? [r0, r1] : [r1, r0];
  return { exists: wokb > 0n && tok > 0n, wokb, token: tok };
}
const outOf = (amountIn: bigint, rIn: bigint, rOut: bigint) => (amountIn * 997n * rOut) / (rIn * 1000n + amountIn * 997n);
/** What a trade would return right now. Side 0 pays WOKB in, side 1 pays the token in. */
export const quote = (p: Pool, side: 0 | 1, amountIn: bigint) =>
  !p.exists ? 0n : side === 0 ? outOf(amountIn, p.wokb, p.token) : outOf(amountIn, p.token, p.wokb);
/** The least a trade may return: the quote, less the slippage allowed in percent. */
export const leastOut = (out: bigint, slipPct: number) => (out * BigInt(Math.round((100 - slipPct) * 100))) / 10_000n;
export const spotPrice = (p: Pool) => (p.wokb * PRICE_ONE) / p.token;
const MAX_PRICE = (1n << 128n) - 1n;   // the vault stores prices as uint128
/** The price band to sign for one token: `pct` percent either side of the pool price. */
export function marketAround(token: Address, spot: bigint, pct: number): Market {
  const b = BigInt(Math.round(pct * 100));
  return { token, minPrice: (spot * (10_000n - b)) / 10_000n, maxPrice: (spot * (10_000n + b)) / 10_000n };
}
/** False when the band would lose its floor to rounding, or when its ceiling does not fit the vault. */
export const canBand = (m: Market) => m.minPrice > 0n && m.maxPrice <= MAX_PRICE;

export async function tokenMeta(token: Address) {
  try {
    const [symbol, decimals] = await Promise.all([
      pub.readContract({ address: token, abi: erc20Abi, functionName: 'symbol' }) as Promise<string>,
      pub.readContract({ address: token, abi: erc20Abi, functionName: 'decimals' }) as Promise<number>,
    ]);
    return { symbol, decimals };
  } catch { return { symbol: '???', decimals: 18 }; }
}

export async function balanceOf(token: Address, who: Address) {
  return pub.readContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [who] }) as Promise<bigint>;
}

// ---- finding a vault again, on a browser that did not make it. Both factories count: the first one made the public vault. ----
const MAKERS = [ADDR.firstFactory, ADDR.factory] as Address[];
export async function vaultsMadeBy(who: Address): Promise<Address[]> {
  const lists = await Promise.all(MAKERS.map((address) => pub.readContract({ address, abi: factoryAbi, functionName: 'vaultsOf', args: [who] })));
  return lists.flat() as Address[];   // oldest first
}
export async function isOurVault(vault: Address): Promise<boolean> {
  return (await Promise.all(MAKERS.map((address) => pub.readContract({ address, abi: factoryAbi, functionName: 'isVault', args: [vault] })))).some(Boolean);
}
