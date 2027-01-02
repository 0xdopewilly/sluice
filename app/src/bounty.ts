import { type Address, type Hex, decodeEventLog, formatUnits, parseAbi } from 'viem';
import { ADDR, chainTime, erc20Abi, factoryAbi, pub } from './chain';
import { BOUNTY } from './site';
import { remember, sentTo, knowAll, knowsAll } from './steps';

const USDT0 = '0x779Ded0c9e1022225f8E0630b35a9b54bE713736' as Address;

/* The tester bounty: nine steps on the tester's own vault, each one proved by an event the vault wrote on X Layer. */
export const WAIT = 20 * 3600;   // seconds between the first sale and the second day
export const bountyAbi = parseAbi([
  'function report(bytes sealedReport)', 'function claim(address tester, bytes pk, bytes sig)',
  'function reportBlock(address) view returns (uint64)', 'function testerCount() view returns (uint256)', 'function claimed(address) view returns (bool)', 'function funded() view returns (bool)',
  'error Closed()', 'error NoVault()', 'error BadReport()', 'error NoReport()', 'error AlreadyClaimed()', 'error AllPaid()', 'error NotApproved()',
]);
const events = parseAbi([
  'event HotDeposited(address indexed from, uint256 amount)', 'event Killed(uint64 newEpoch)', 'event HotWithdrawn(address indexed to, uint256 amount, bool unwrapped)',
  'event Swapped(address indexed sessionKey, uint8 side, address indexed token, uint256 amountIn, uint64 orderNonce)', 'event SluiceSkimmed(uint256 riffleSkim, uint256 weirOverflow, uint256 newColdBalance)',
  'event ColdSwept(address indexed to, address indexed token, uint256 amount, uint256 newColdBalance)',
  'event SessionRegistered(address indexed sessionKey, uint64 epoch, uint64 expiry, uint128 dailyCap, uint128 perTxCap)',
]);

export type Tab = 'create' | 'session' | 'defense';
export type StepId = 'made' | 'session' | 'funded' | 'bought' | 'sold' | 'again' | 'stopped' | 'hotout' | 'coldout';
export const STEPS: { id: StepId; day: 1 | 2; tab: Tab; title: string; how: string }[] = [
  { id: 'made', day: 1, tab: 'create', title: 'Make your own vault', how: 'Choose a password, check the Recovery Card that saves itself, then create the vault. Keep the card and the password. You need both on day 2.' },
  { id: 'session', day: 1, tab: 'session', title: 'Start the bot', how: 'Read what it may do, then press Start the bot. Your wallet asks once for the limits and once for a little OKB.' },
  { id: 'funded', day: 1, tab: 'session', title: 'Give the bot a little OKB', how: '0.002 OKB is enough for two small trades. This is the only money the bot can reach.' },
  { id: 'bought', day: 1, tab: 'session', title: 'Let the bot buy', how: 'Press Buy. The bot key signs the trade, and your wallet pays the gas.' },
  { id: 'sold', day: 1, tab: 'session', title: 'Sell, and check your savings', how: 'Press Sell all. Write down how much went into the savings. The report asks for it.' },
  { id: 'again', day: 2, tab: 'session', title: 'Buy and sell once more', how: 'The bot key is gone once you close the tab, so start the bot again first. Then buy and sell.' },
  { id: 'stopped', day: 2, tab: 'defense', title: 'Stop the bot', how: 'Imagine its key was stolen. On Withdraw, open Stop the bot, type your password and hold the red button.' },
  { id: 'hotout', day: 2, tab: 'defense', title: 'Take back the bot\'s money', how: 'Press Take back all. It goes to your wallet.' },
  { id: 'coldout', day: 2, tab: 'defense', title: 'Open your savings', how: 'Load your Recovery Card and hold the button. Then your OKB is back with you.' },
];

type Fact = { event: string; side?: number; saved?: string; at: number; hash: Hex };
const FACTS = 'sluice.facts';
const cache: Record<string, Fact[]> = (() => { try { return JSON.parse(localStorage.getItem(FACTS) ?? '{}'); } catch { return {}; } })();

/* What one transaction made the vault say. It never changes, so it is read once. */
async function factsIn(vault: Address, hash: Hex): Promise<Fact[]> {
  const key = `${vault.toLowerCase()}:${hash}`;
  if (cache[key]) return cache[key];
  const r = await pub.getTransactionReceipt({ hash }), { timestamp } = await pub.getBlock({ blockNumber: r.blockNumber }), out: Fact[] = [];
  for (const l of r.logs) {
    if (l.address.toLowerCase() !== vault.toLowerCase()) continue;
    try {
      const e = decodeEventLog({ abi: events, data: l.data, topics: l.topics });
      out.push({ event: e.eventName, at: Number(timestamp), hash, side: e.eventName === 'Swapped' ? e.args.side : undefined, saved: e.eventName === 'SluiceSkimmed' ? String(e.args.riffleSkim + e.args.weirOverflow) : undefined });
    } catch { /* another event of the vault */ }
  }
  cache[key] = out;
  try { localStorage.setItem(FACTS, JSON.stringify(cache)); } catch { /* it is only a cache */ }
  return out;
}

export type Progress = { vault: Address | null; done: Partial<Record<StepId, { at: number; hash?: Hex }>>; count: number; day2: number | null; now: number; saved?: bigint; /** This browser may have missed steps: one of these vaults was not made here, and nobody looked for its steps yet. */ blank?: boolean };
function judge(vault: Address, facts: Fact[], now: number): Progress {
  const f = [...facts].sort((a, b) => a.at - b.at), first = (event: string, from = 0, side?: number) => f.find((x) => x.event === event && x.at >= from && (side === undefined || x.side === side));
  const sold = first('Swapped', 0, 1), day2 = sold ? sold.at + WAIT : null, later = (event: string, side?: number) => (day2 === null ? undefined : first(event, day2, side));
  const done: Progress['done'] = { made: { at: 0 } };
  const put = (id: StepId, x?: Fact) => { if (x) done[id] = { at: x.at, hash: x.hash }; };
  put('session', first('SessionRegistered')); put('funded', first('HotDeposited')); put('bought', first('Swapped', 0, 0)); put('sold', sold);
  put('again', later('Swapped', 1)); put('stopped', later('Killed')); put('hotout', later('HotWithdrawn')); put('coldout', later('ColdSwept'));
  const skim = sold && f.find((x) => x.event === 'SluiceSkimmed' && x.hash === sold.hash);
  return { vault, done, count: Object.keys(done).length, day2, now, saved: skim?.saved ? BigInt(skim.saved) : undefined };
}

/* A person can own several vaults. The one that got furthest counts. */
export async function readProgress(account: Address): Promise<Progress> {
  const [vaults, now] = await Promise.all([pub.readContract({ address: ADDR.factory, abi: factoryAbi, functionName: 'vaultsOf', args: [account] }) as Promise<Address[]>, chainTime().then(Number)]);
  let best: Progress = { vault: null, done: {}, count: 0, day2: null, now };
  for (const v of vaults.slice(-6)) {
    const p = judge(v, (await Promise.all(sentTo(v).map((h) => factsIn(v, h as Hex)))).flat(), now);
    if (p.count >= best.count) best = p;
  }
  // Asked for each vault, because two wallets can share one browser. The second half is for vaults made here before this list existed.
  const ours = (v: Address) => knowsAll(v) || (sentTo(v).length > 0 && sentTo(ADDR.factory).length > 0);
  return { ...best, blank: vaults.slice(-6).some((v) => !ours(v)) };
}

/* For someone who changed browser. Every step is a transaction of their own wallet, and X Layer knows how many of those there were
   at any block. So halve the time between "none yet" and "all of them" until each one is found, and read only those blocks. */
export class TooMany extends Error {}
const OPENED = 79_898_568n;   // no vault of this factory is older
export async function findSteps(account: Address, tell: (percent: number) => void): Promise<number> {
  const [vaults, head] = await Promise.all([pub.readContract({ address: ADDR.factory, abi: factoryAbi, functionName: 'vaultsOf', args: [account] }) as Promise<Address[]>, pub.getBlockNumber()]), mine = vaults.slice(-6);
  if (!mine.length) return 0;
  let busy = 0, over = false; const queue: (() => void)[] = [];   // six questions at a time: X Layer turns away a browser that asks too much
  const calmly = async <T,>(f: () => Promise<T>) => { if (busy >= 6) await new Promise<void>((go) => queue.push(go)); busy++; try { if (over) throw new Error('The search stopped.'); return await f(); } catch (e) { over = true; throw e; } finally { busy--; queue.shift()?.(); } };
  const sent = (blockNumber: bigint) => calmly(() => pub.getTransactionCount({ address: account, blockNumber })), blocks: bigint[] = [];
  const [from, to] = await Promise.all([sent(OPENED), sent(head)]), all = to - from;
  if (all > 300) throw new TooMany('This wallet sent too many transactions to look through.');
  let done = 0; const found = (n: number) => { done += n; tell(Math.min(99, Math.round((done / Math.max(1, all * 2)) * 100))); };
  const split = async (lo: bigint, hi: bigint, a: number, b: number): Promise<void> => {
    if (a === b) return;
    if (hi - lo === 1n) { blocks.push(hi); found(b - a); return; }
    const mid = (lo + hi) / 2n, m = await sent(mid);
    await Promise.all([split(lo, mid, a, m), split(mid, hi, m, b)]);
  };
  await split(OPENED, head, from, to);
  const logs = (await Promise.all(blocks.map((n) => calmly(() => pub.getLogs({ address: mine, fromBlock: n, toBlock: n })).then((l) => { found(1); return l; })))).flat();
  for (const v of mine) { const of = logs.filter((l) => l.address.toLowerCase() === v.toLowerCase()).map((l) => l.transactionHash); if (of.length) remember(v, ...of); }
  knowAll(...mine);
  return logs.length;
}

/** Day 2 has to open before the reports close. True when it no longer can for this person. */
export const tooLate = (p: Progress | null) => (p?.day2 ? p.day2 * 1000 > BOUNTY.reportsEnd : Date.now() > BOUNTY.lastSale);

/** What the bounty contract says about itself: the prize money in it, and how many people have sent a report. */
export async function readPot(): Promise<{ usd: number; reports: number }> {
  if (!BOUNTY.contract) throw new Error('No bounty contract.');
  const [money, n] = await Promise.all([pub.readContract({ address: USDT0, abi: erc20Abi, functionName: 'balanceOf', args: [BOUNTY.contract] }), pub.readContract({ address: BOUNTY.contract, abi: bountyAbi, functionName: 'testerCount' })]);
  return { usd: Number(formatUnits(money, 6)), reports: Number(n) };
}

export type Entry = { reported: boolean; claimed: boolean; funded: boolean | null };
export async function readEntry(account: Address | null): Promise<Entry> {
  if (!BOUNTY.contract) return { reported: false, claimed: false, funded: null };
  const it = { address: BOUNTY.contract, abi: bountyAbi } as const;
  const [block, claimed, funded] = await Promise.all([
    account ? pub.readContract({ ...it, functionName: 'reportBlock', args: [account] }) : 0n,
    account ? pub.readContract({ ...it, functionName: 'claimed', args: [account] }) : false,
    pub.readContract({ ...it, functionName: 'funded' }),
  ]);
  return { reported: block > 0n, claimed, funded };
}

/* The team's approvals, one ML-DSA-65 signature for each winner. Public, because each one only pays its own wallet. */
export type Winners = { published: boolean; pk?: Hex; winners: Record<string, Hex> };
export async function readWinners(): Promise<Winners> {
  const r = await fetch('/bounty-winners.json', { cache: 'no-cache' });
  if (!r.ok) throw new Error('The list of winners did not load.');
  return r.json();
}

const WHY: Record<string, string> = {
  Closed: 'The bounty is closed.', NoVault: 'This wallet has not made a Sluice vault yet.', BadReport: 'The report is too long. Shorten it a little.', NoReport: 'This wallet did not send a report.',
  AlreadyClaimed: 'This wallet was already paid.', AllPaid: 'Every prize was already paid.', NotApproved: 'This approval is not for this wallet.',
};
export const sayBounty = (e: any, other: (e: any) => string) => { const s = `${e?.shortMessage ?? ''} ${e?.message ?? e}`; const k = Object.keys(WHY).find((n) => new RegExp(`\\b${n}\\b`).test(s)); return k ? WHY[k] : other(e); };

/* Who joined, in this browser. */
export type Tester = { x: string };
export const readTester = (): Tester | null => { try { const t = JSON.parse(localStorage.getItem('sluice.tester') ?? 'null'); return t?.x ? t : null; } catch { return null; } };
export const saveTester = (t: Tester) => { localStorage.setItem('sluice.tester', JSON.stringify(t)); dispatchEvent(new Event('sluice:step')); };
