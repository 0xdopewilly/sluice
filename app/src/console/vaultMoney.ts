import { useEffect, useState } from 'react';
import { type Address, formatEther, getAddress, isAddress } from 'viem';
import { KNOWN_TOKENS, MAX_MARKETS, pub, vaultAbi } from '../chain';
import { balanceOf, tokenMeta } from '../actions';
import { keepReading } from './keepReading';

/* The coins on a vault's list, remembered for each vault, so leaving the Trade screen does not lose them. */
const COINS = 'sluice.coins';
const allCoins = (): Record<string, Address[]> => { try { return JSON.parse(localStorage.getItem(COINS) || '{}'); } catch { return {}; } };
export const coinsOf = (vault: Address | null): Address[] => {
  const had = vault && allCoins()[vault.toLowerCase()];
  return Array.isArray(had) && had.length && had.length <= MAX_MARKETS && had.every((t) => isAddress(t, { strict: false })) ? had.map((t) => getAddress(t)) : [KNOWN_TOKENS[0].address];
};
export const keepCoins = (vault: Address, tokens: Address[]) => localStorage.setItem(COINS, JSON.stringify({ ...allCoins(), [vault.toLowerCase()]: tokens }));

/* An amount of OKB in plain digits, short enough to read at a glance. Never more than is there. */
export const amount = (v: bigint) => Number(formatEther(v)).toLocaleString('en', { maximumSignificantDigits: 4, maximumFractionDigits: 7, roundingMode: 'floor' } as Intl.NumberFormatOptions);

/* Where the money in a vault is: what the bot can use, what is sealed, and the coins it holds. Read only. */
export type Held = { at: Address; symbol: string; decimals: number; held: bigint };
export type Money = { free: bigint; cap: bigint; cold: bigint; skim: number; coins: Held[] };
const last = new Map<Address, Money>();   // a screen you come back to shows the last reading at once
const names = new Map<Address, { symbol: string; decimals: number }>();
async function coin(at: Address, vault: Address): Promise<Held> {
  const [held, m] = await Promise.all([balanceOf(at, vault), names.get(at) ?? tokenMeta(at)]);
  const { symbol, decimals } = { ...m, symbol: KNOWN_TOKENS.find((k) => k.address === at)?.symbol ?? m.symbol };
  if (symbol !== '???') names.set(at, { symbol, decimals });   // a name that could not be read is asked again
  return { at, held, symbol, decimals };
}

export function useMoney(vault: Address | null, beat: number): Money | null {
  const [money, setMoney] = useState<Money | null>(() => (vault && last.get(vault)) ?? null);
  useEffect(() => {
    setMoney((vault && last.get(vault)) ?? null);
    if (!vault) return;
    let on = true;
    const ask = (functionName: 'hotAvailable' | 'hotCap' | 'coldBalance' | 'skimBps') => pub.readContract({ address: vault, abi: vaultAbi, functionName }) as Promise<bigint>;
    const read = async () => {
      const [free, cap, cold, skim, coins] = await Promise.all([ask('hotAvailable'), ask('hotCap'), ask('coldBalance'), ask('skimBps'), Promise.all(coinsOf(vault).map((t) => coin(t, vault))).catch(() => [])]);
      const now = { free, cap, cold, skim: Number(skim), coins: coins.filter((c) => c.held > 0n) };
      last.set(vault, now); if (on) setMoney(now);
    };
    const stop = keepReading(read);   // while it fails, the last good reading stays
    return () => { on = false; stop(); };
  }, [vault, beat]);
  return money;
}
