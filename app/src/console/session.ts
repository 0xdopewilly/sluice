import { useEffect, useState } from 'react';
import { type Address, formatEther } from 'viem';
import { policyAbi, pub } from '../chain';
import { keepReading } from './keepReading';

/* What the vault itself says about the bot key of this tab. Read only. */

const sessionAbi = [
  { type: 'function', name: 'sessions', stateMutability: 'view', inputs: [{ type: 'address' }], outputs: [
    { name: 'sessionKey', type: 'address' }, { name: 'epoch', type: 'uint64' }, { name: 'expiry', type: 'uint64' },
    { name: 'perTxCap', type: 'uint128' }, { name: 'dailyCap', type: 'uint128' }, { name: 'spentToday', type: 'uint128' }, { name: 'dayStart', type: 'uint64' },
  ] },
  { type: 'function', name: 'sessionEpoch', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint64' }] },
  { type: 'function', name: 'killed', stateMutability: 'view', inputs: [], outputs: [{ type: 'bool' }] },
] as const;

export const DAY = 86_400;

export type SessionInfo = { state: 'live' | 'none' | 'ended' | 'killed'; expiry: number; perTx: bigint; daily: bigint; spent: bigint };

/* The last reading of each session. A screen you come back to shows it at once, and the new one replaces it. */
const last = new Map<string, SessionInfo>();

export function useSession(vault: Address | null, key: Address, refresh: number): SessionInfo | null {
  const id = `${vault} ${key}`;
  const [info, setInfo] = useState<SessionInfo | null>(() => last.get(id) ?? null);
  useEffect(() => {
    setInfo(last.get(id) ?? null);
    if (!vault) return;
    let on = true;
    const read = async () => {
      const [s, epoch, killed] = await Promise.all([
        pub.readContract({ address: vault, abi: sessionAbi, functionName: 'sessions', args: [key] }),
        pub.readContract({ address: vault, abi: sessionAbi, functionName: 'sessionEpoch' }),
        pub.readContract({ address: vault, abi: sessionAbi, functionName: 'killed' }),
      ]);
      if (!on) return;
      const [owner, minted, expiry, perTx, daily, spent, dayStart] = s;
      const now = Math.floor(Date.now() / 1000);
      const none = /^0x0+$/.test(owner);
      const next: SessionInfo = {
        state: killed ? 'killed' : none ? 'none' : minted !== epoch || now > Number(expiry) ? 'ended' : 'live',
        expiry: Number(expiry), perTx, daily,
        spent: Number(dayStart) < Math.floor(now / DAY) * DAY ? 0n : spent,   // a new UTC day starts from zero
      };
      last.set(id, next); setInfo(next);
    };
    const stop = keepReading(read);   // while it fails, the last good reading stays
    return () => { on = false; stop(); };
  }, [vault, key, refresh]);
  return info;
}

/* Older vaults only: how many more sessions the prepaid Fusebox fee covers. Newer policies have no fee, so this stays null. At zero the policy
   reverts, so the screen says so before anyone signs. */
export function useSessionsCovered(policy: Address, refresh: number): number | null {
  const [n, setN] = useState<number | null>(null);
  useEffect(() => {
    let on = true; setN(null);
    Promise.all([
      pub.readContract({ address: policy, abi: policyAbi, functionName: 'sponsoredBalance' }) as Promise<bigint>,
      pub.readContract({ address: policy, abi: policyAbi, functionName: 'feePerRegistration' }) as Promise<bigint>,
    ]).then(([bal, fee]) => on && setN(fee > 0n ? Number(bal / fee) : null)).catch(() => {});
    return () => { on = false; };
  }, [policy, refresh]);
  return n;
}

export const okb = (v: bigint) => String(Number(Number(formatEther(v)).toFixed(5)));
