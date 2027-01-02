import { formatEther, keccak256, parseEventLogs, type Address, type WalletClient } from 'viem';
import { privateKeyToAccount, generatePrivateKey, sign, serializeSignature } from 'viem/accounts';
import {
  factoryAbi, pub, ADDR, PRICE_ONE, vaultAbi, erc20Abi, v2FactoryAbi, v2PairAbi, type Market,
  ENGLISH,
} from './chain';
import { knowAll, remember } from './steps';
import { txIsland } from './fx/txStore';
import { KeyMakerLost, keystore } from './keystore';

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

// ---- the warm key signs, for one vault ----
/** Signs with the warm key that is open, but only if it is the key this vault knows. Another vault's key would make a
    transaction that can only fail, so it is locked instead and the person is asked for the right password. */
export async function signWarm(vault: Address, digest: string) {
  const [want, made] = await Promise.all([
    pub.readContract({ address: vault, abi: vaultAbi, functionName: 'mldsaPkHash' }) as Promise<string>, keystore.signML(digest).catch((e) => {   // the key maker went away, and the open key with it
      throw e instanceof KeyMakerLost || /keystore is locked/.test(String(e?.message)) ? new WrongKey('The key closed by itself. Type your vault password and try again.') : e;
    }),
  ]);
  if (keccak256(made.pk).toLowerCase() === want.toLowerCase()) return made;
  await keystore.lock();
  throw new WrongKey('The key of another vault was open. Type the password of this vault, then try again.');
}
export class WrongKey extends Error {}

/* Asks X Layer what would happen, before any wallet opens. If a contract would refuse, the person reads why and pays
   nothing. A refusal is asked again, because a node can be a block behind. When X Layer does not answer, the wallet decides. */
async function tryFirst(call: any) {
  for (let left = 2; ; left--) {
    try { await Promise.race([pub.simulateContract(call), new Promise((go) => setTimeout(go, 5000))]); return; }
    catch (e: any) {
      const no = e?.walk?.((x: any) => x?.name === 'ContractFunctionRevertedError') as { raw?: string } | null;
      if (!no?.raw || no.raw === '0x') return;
      if (!left) throw e;
      await new Promise((go) => setTimeout(go, 900));
    }
  }
}

// ---- generic write + wait ----
// `gas` is an explicit limit: passing it makes viem/OKX SKIP eth_estimateGas, which some wallets botch on the
// 5.3 KB (ML-DSA) / 7.9 KB (SLH-DSA) PQ calldata. We measured real usage on mainnet and buffer ~2x here.
/* What the wallet has to show, said before it opens. Wallets warn about contracts they do not know, and every vault is new. So nobody
   should have to guess: here is the address and the amount, and if the wallet shows anything else, the answer is no. */
const inWallet = (to: Address, value = 0n) => {
  const now = txIsland.get(); if (now?.phase !== 'pending') return;
  txIsland.show({ ...now, at: 'wallet', detail: `Confirm it in your wallet. It must go to ${to.slice(0, 6)}…${to.slice(-4)} and send ${value ? `${formatEther(value)} OKB` : 'no OKB, only the fee'}. Wallets can warn about a new contract. If the address or the amount is different, press Cancel.` });
};
const onItsWay = () => { const now = txIsland.get(); if (now?.phase === 'pending') txIsland.show({ ...now, at: 'chain', detail: 'Sent. X Layer takes a second or two.' }); };
/* A wallet with too little OKB fails in words nobody understands. Say it here, with both numbers. */
async function enough(who: Address, value = 0n, gas = 60_000n, again = true): Promise<void> {
  const got = await Promise.race([Promise.all([pub.getBalance({ address: who }), pub.getGasPrice()]), new Promise<null>((go) => setTimeout(() => go(null), 4000))]).catch(() => null);
  if (!got) return;   // X Layer did not answer: the wallet decides
  const [has, price] = got, need = value + gas * price;
  if (has >= need) return;
  // Money that arrived a moment ago may not be on every server yet. Look twice before saying no.
  if (again) return new Promise((go) => setTimeout(go, 1500)).then(() => enough(who, value, gas, false));
  const say = (v: bigint, digits: number) => Number(formatEther(v)).toLocaleString('en', { maximumSignificantDigits: digits });
  let d = 3; while (d < 12 && say(has, d) === say(need, d)) d++;   // never "you have 0.002 and need 0.002"
  throw new Error(`Your wallet has ${say(has, d)} OKB on X Layer, and this needs about ${say(need, d)}.`);
}
/* From here on the wallet was open, so something may be on its way even if an error comes back. */
const asked = (e: any): never => { throw Object.assign(e instanceof Error ? e : new Error(String(e?.message ?? e)), { asked: true }); };

/** The block of the last transaction sent from this page, while it is fresh. Readings start from there (see keepReading). */
let landed = { block: 0n, when: 0 };
export const justLanded = (): bigint | undefined => Date.now() - landed.when < 20_000 ? landed.block : undefined;

export async function send(
  wallet: WalletClient, address: Address, abi: any, functionName: string, args: any[], value?: bigint, gas?: bigint, doomed = false,
): Promise<`0x${string}`> {
  await enough(wallet.account!.address, value, gas);
  if (!doomed) await tryFirst({ address, abi, functionName, args, value, gas, account: wallet.account! });
  // Somebody can change the network in the wallet after connecting. Ask for X Layer again before anything is signed.
  if ((await wallet.getChainId().catch(() => 196)) !== 196) await wallet.switchChain({ id: 196 });
  inWallet(address, value);
  const hash = await wallet.writeContract({ address, abi, functionName, args, value, gas, account: wallet.account!, chain: wallet.chain }).catch(asked);
  onItsWay();
  const r = await pub.waitForTransactionReceipt({ hash }).catch(asked);
  if (r.status !== 'success') {
    // Ask the chain why, at the block it failed in, so the person reads a reason and not just "reverted".
    const why = await pub.simulateContract({ address, abi, functionName, args, value, account: wallet.account!, blockNumber: r.blockNumber }).then(() => new Error(`${functionName} reverted`), (e) => e);
    throw Object.assign(why, { txHash: hash });
  }
  landed = { block: r.blockNumber, when: Date.now() };
  // A vault made here has no steps in any other browser, so nobody has to look for them.
  if (address.toLowerCase() === ADDR.factory.toLowerCase()) knowAll(...parseEventLogs({ abi: factoryAbi, eventName: 'VaultCreated', logs: r.logs }).map((l) => l.args.vault));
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

/** `symbol` is the name to read. `real` is what the coin calls itself, when that is something else. */
export async function tokenMeta(token: Address): Promise<{ symbol: string; decimals: number; real?: string }> {
  try {
    const [symbol, decimals] = await Promise.all([
      pub.readContract({ address: token, abi: erc20Abi, functionName: 'symbol' }) as Promise<string>,
      pub.readContract({ address: token, abi: erc20Abi, functionName: 'decimals' }) as Promise<number>,
    ]);
    const english = ENGLISH[token.toLowerCase()];
    return english ? { symbol: english, decimals, real: symbol } : { symbol, decimals };
  } catch { return { symbol: '???', decimals: 18 }; }
}

export async function balanceOf(token: Address, who: Address, at?: bigint) {
  return pub.readContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [who], blockNumber: at }) as Promise<bigint>;
}

// ---- finding a vault again, on a browser that did not make it. Both factories count: the first one made the public vault. ----
const MAKERS = [ADDR.firstFactory, ADDR.factory] as Address[];
export async function vaultsMadeBy(who: Address, at?: bigint): Promise<Address[]> {
  const lists = await Promise.all(MAKERS.map((address) => pub.readContract({ address, abi: factoryAbi, functionName: 'vaultsOf', args: [who], blockNumber: at })));
  return lists.flat() as Address[];   // oldest first
}
/** The vaults a Recovery Card opens, whichever wallet made them, the oldest first. Each vault shows the card's public key, and
    anybody can make another vault that repeats it. A copy is made after the real one can be seen, so never open the newest. */
export async function vaultsOfCard(slhRootPk: string): Promise<Address[]> {
  const want = slhRootPk.toLowerCase(), found: Address[][] = [];
  for (const address of MAKERS) {
    const count = Number(await pub.readContract({ address, abi: factoryAbi, functionName: 'vaultCount' })), hits: Address[] = [];
    for (let from = 0; from < count; from += 20) {
      const part = await Promise.all(Array.from({ length: Math.min(20, count - from) }, (_, i) => pub.readContract({ address, abi: factoryAbi, functionName: 'allVaults', args: [BigInt(from + i)] })));
      const roots = await Promise.all(part.map((v) => pub.readContract({ address: v, abi: vaultAbi, functionName: 'slhRootPk' })));
      hits.push(...part.filter((_, i) => roots[i].toLowerCase() === want));
    }
    if (hits.length) found.push(hits);
  }
  // A factory lists its vaults in the order they were made. Both factories are open to anyone, so between them ask the chain.
  if (found.length > 1 && await isOlder(found[1][0], found[0][0])) found.reverse();
  return found.flat();
}
/** Was vault a on X Layer before vault b? Looks for a block where only one of them was there. */
async function isOlder(a: Address, b: Address): Promise<boolean> {
  let low = 79_897_934n, high = await pub.getBlockNumber();   // the first factory is from this block
  while (low <= high) {
    const blockNumber = (low + high) / 2n, [x, y] = await Promise.all([a, b].map(async (address) => !!(await pub.getCode({ address, blockNumber }))));
    if (x !== y) return x;
    if (x) high = blockNumber - 1n; else low = blockNumber + 1n;
  }
  throw new Error('Both vaults were made in the same block.');
}
/** Did some other wallet make this vault? */
export const madeByAnother = async (who: Address, vault: Address, at?: bigint) => !(await vaultsMadeBy(who, at)).some((v) => v.toLowerCase() === vault.toLowerCase());
export async function isOurVault(vault: Address): Promise<boolean> {
  return (await Promise.all(MAKERS.map((address) => pub.readContract({ address, abi: factoryAbi, functionName: 'isVault', args: [vault] })))).some(Boolean);
}
