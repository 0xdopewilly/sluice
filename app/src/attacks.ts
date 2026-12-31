import { type Address, type Hex, decodeFunctionData, parseEther } from 'viem';
import { privateKeyToAccount, generatePrivateKey } from 'viem/accounts';
import { ADDR, KNOWN_TOKENS, ORDER_TTL, PQ_TTL, chainTime, pub, vaultAbi } from './chain';
import { signOrder, type Order } from './actions';
import { decodeErr, sayErr, vaultSaidNo } from './site';

/* Ten ways to rob a vault with everything a thief can get: the leaked bot key, and every signature the vault ever
   showed on X Layer. Each one runs on the real contract as a free call, so nothing is sent. The same ten run from a
   terminal with scripts/attacks-check.mjs. */
const TOKEN = KNOWN_TOKENS[0].address as Address, THIEF = '0x000000000000000000000000000000000000dEaD' as Address;
// Real transactions of the public vault. Their signatures are on X Layer, so a thief has them too.
const OLD = {
  session: '0x54c813556a6091a1d72d435909136a1013bf9b484e02ebd0d2cc9417a5dc19e8',
  sweep: '0x346006daf77f6132870cca5d1bd410ebe8710d9f4cbd56045fc3d52ba58efcbc',
  buy: '0x9ddbddf1991158435dcfe91b34f4e961b2650ff18bea66088c6ba94b75781435',
} as const;
const seen = new Map<Hex, readonly unknown[]>();
async function old(which: keyof typeof OLD): Promise<any> {
  const hash = OLD[which], had = seen.get(hash); if (had) return had;
  const { args } = decodeFunctionData({ abi: vaultAbi, data: (await pub.getTransaction({ hash })).input });
  seen.set(hash, args!); return args;
}

type Call = { functionName: 'executeSession' | 'registerSession' | 'coldSweep'; args: readonly unknown[] };
type Ctx = { vault: Address; key: Hex };
export type Attack = {
  id: string; name: string; how: string;
  /** What the thief holds: the leaked bot key, or signatures of the two post-quantum keys. */
  by: 'bot' | 'pq';
  /** The error the vault should give, and the same thing in words. */
  want: string; why: string;
  /** The post-quantum check that stops it, when one does. */
  pq?: 'ML-DSA-65' | 'SLH-DSA';
  /** Needs the public vault's own past transactions. */
  past?: true;
  make: (c: Ctx) => Promise<Call>;
};

// All ten need the chain's clock, so it is read once and shared for a few seconds.
let clock: { at: number; time: Promise<bigint> } | null = null;
const soon = async (seconds: number) => {
  if (!clock || Date.now() - clock.at > 8000) { const time = chainTime(); clock = { at: Date.now(), time }; time.catch(() => { clock = null; }); }
  return (await clock.time) + BigInt(seconds);
};
const trade = async ({ vault, key }: Ctx, o: Partial<Order>, by: Hex = key): Promise<Call> => {
  const order: Order = { side: 0, token: TOKEN, amountIn: parseEther('0.0005'), amountOutMin: 0n, orderNonce: BigInt(Date.now()), deadline: await soon(ORDER_TTL), ...o };
  return { functionName: 'executeSession', args: [order, await signOrder(vault, order, by)] };
};
/** One small buy with the bot key, as big as the visitor dares. The first lock asks the vault about it. */
export const guardTry = (amountIn: bigint): Attack => ({ id: 'guard', by: 'bot', name: 'Get past the guard', how: '', want: 'OverPerTxCap', why: '', make: (c) => trade(c, { amountIn }) });
const RICH = parseEther('1000'), savings = (vault: Address) => pub.readContract({ address: vault, abi: vaultAbi, functionName: 'coldBalance' });   // a thief asks for all of it

export const ATTACKS: Attack[] = [
  { id: 'over', by: 'bot', name: 'Spend 1,000 WOKB', how: 'Signed with the leaked key, far over the limit for one trade.', want: 'OverPerTxCap', why: 'That is over the limit per trade.', make: (c) => trade(c, { amountIn: RICH }) },
  { id: 'fake', by: 'bot', name: 'Buy my own fake token', how: 'A worthless token the thief made, so the vault pays the thief.', want: 'TokenNotAllowed', why: 'The owner never signed for that token.', make: (c) => trade(c, { token: THIEF }) },
  { id: 'self', by: 'bot', name: 'Trade the OKB for itself', how: 'A trade that is not a trade, to confuse the accounts.', want: 'BadToken', why: 'The vault\'s own money is not a token it can buy.', make: (c) => trade(c, { token: ADDR.wokb as Address }) },
  { id: 'other', by: 'bot', name: 'Sign with another key', how: 'A new key that the owner never gave any limits.', want: 'UnknownSigner', why: 'The vault does not know that key.', make: (c) => trade(c, {}, generatePrivateKey()) },
  { id: 'again', by: 'bot', name: 'Send an old trade again', how: 'A real trade of this vault, copied from X Layer.', want: 'Expired', why: 'That order was only good for a few minutes.', past: true, make: async () => ({ functionName: 'executeSession', args: await old('buy') }) },
  { id: 'date', by: 'bot', name: 'Redate an old trade', how: 'The same trade number, signed again with a new date.', want: 'OrderNonceUsed', why: 'Each trade number works once.', past: true,
    make: async (c) => trade(c, { ...(await old('buy'))[0], deadline: await soon(ORDER_TTL) }) },
  { id: 'limit', by: 'pq', name: 'Raise the bot\'s own limit', how: 'A real signature of the warm key, moved onto a limit of 1,000 OKB a day.', want: 'PqVerifyFailed', why: 'The signature is real, but it was made for other limits. X Layer\'s ML-DSA-65 check said no.', pq: 'ML-DSA-65', past: true,
    make: async () => { const [pk, sig, grant] = await old('session'), now = await soon(0); return { functionName: 'registerSession', args: [pk, sig, { ...grant, dailyCap: RICH, perTxCap: RICH, expiry: now + 86_400n }, now + BigInt(PQ_TTL)] }; } },
  { id: 'warm', by: 'pq', name: 'Try the warm key', how: 'The warm key can stop the bot. Here it asks for the savings.', want: 'BadPqKey', why: 'Only the cold key opens the savings.', past: true,
    make: async (c) => { const [pk, sig] = await old('session'); return { functionName: 'coldSweep', args: [pk, sig, THIEF, ADDR.wokb, await savings(c.vault), true, await soon(PQ_TTL)] }; } },
  { id: 'cold', by: 'pq', name: 'Empty the savings', how: 'A real signature of the cold key, changed to pay the thief.', want: 'PqVerifyFailed', why: 'The signature is real, but it was made for another payment. X Layer\'s SLH-DSA check said no.', pq: 'SLH-DSA', past: true,
    make: async (c) => { const [pk, sig] = await old('sweep'); return { functionName: 'coldSweep', args: [pk, sig, THIEF, ADDR.wokb, await savings(c.vault), true, await soon(PQ_TTL)] }; } },
  { id: 'repeat', by: 'pq', name: 'Repeat a withdrawal', how: 'A real order from the owner, sent a second time as it was.', want: 'SigExpired', why: 'Every order from the cold key runs out after a few minutes.', past: true, make: async () => ({ functionName: 'coldSweep', args: await old('sweep') }) },
];

/** A robbery the visitor makes up. Asks for the savings with whichever key they picked. */
export const ownPlan = (by: 'bot' | 'warm' | 'cold', amount: bigint, to: Address = THIEF): Attack => ({
  id: 'plan', by: by === 'bot' ? 'bot' : 'pq', name: 'My own plan', how: '', want: by === 'cold' ? 'PqVerifyFailed' : 'BadPqKey', past: true,
  why: by === 'bot' ? 'The bot key can only trade. It opens nothing here.' : by === 'warm' ? 'The warm key can stop the bot, but it cannot touch the savings.' : 'The signature is real, but the owner signed another payment. Change the amount or the address and it is worth nothing.',
  make: async (c) => {
    const bot = privateKeyToAccount(c.key), [pk, sig] = by === 'cold' ? await old('sweep') : by === 'warm' ? await old('session') : [bot.publicKey, await bot.signMessage({ message: 'Give me the savings.' })];
    return { functionName: 'coldSweep', args: [pk, sig, to, ADDR.wokb, amount, true, await soon(PQ_TTL)] };
  },
});

export type Said = { state: 'run' | 'no' | 'through' | 'lost'; by?: string; text: string };
/** One attack, on the live contract. A node that does not answer is asked once more. */
export async function rob(a: Attack, c: Ctx, from: Address): Promise<Said> {
  for (let left = 1; ; left--) {
    try {
      const call = await a.make(c);
      await pub.simulateContract({ address: c.vault, abi: vaultAbi, account: from, ...call } as any);
      return { state: 'through', text: 'The vault let it through. That should never happen, so look into it.' };
    } catch (e: any) {
      if (vaultSaidNo(e)) { const by = decodeErr(e); return { state: 'no', by, text: `Refused with ${by}. ${by === a.want ? a.why : sayErr(e)}` }; }
      if (!left) return { state: 'lost', text: `That did not run. ${sayErr(e)}` };
      await new Promise((go) => setTimeout(go, 800));
    }
  }
}
