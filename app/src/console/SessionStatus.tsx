import { useEffect, useState } from 'react';
import { type Address, formatEther } from 'viem';
import { policyAbi, pub } from '../chain';
import { NumberFlow } from '../ui';

/* What the vault itself says about this session. Read only.
   The ring is the UTC day: the daily cap refills when its last dot goes out.
   After the Kites clip "Focus timer with dotted ring countdown" by @uixalamin.
   The ticks are the daily cap: each one that fills is spent until then. */

const sessionAbi = [
  { type: 'function', name: 'sessions', stateMutability: 'view', inputs: [{ type: 'address' }], outputs: [
    { name: 'sessionKey', type: 'address' }, { name: 'epoch', type: 'uint64' }, { name: 'expiry', type: 'uint64' },
    { name: 'perTxCap', type: 'uint128' }, { name: 'dailyCap', type: 'uint128' }, { name: 'spentToday', type: 'uint128' }, { name: 'dayStart', type: 'uint64' },
  ] },
  { type: 'function', name: 'sessionEpoch', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint64' }] },
  { type: 'function', name: 'killed', stateMutability: 'view', inputs: [], outputs: [{ type: 'bool' }] },
] as const;

const DAY = 86_400;
const DOTS = 60;
const TICKS = 40;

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
      if (document.hidden) return;   // nobody is looking: leave the network alone
      try {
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
      } catch { /* keep the last good reading */ }
    };
    read();
    const h = setInterval(read, 15_000);
    document.addEventListener('visibilitychange', read);
    return () => { on = false; clearInterval(h); document.removeEventListener('visibilitychange', read); };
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

const two = (n: number) => String(n).padStart(2, '0');
export const okb = (v: bigint) => String(Number(Number(formatEther(v)).toFixed(5)));

export function SessionStatus({ info, vault }: { info: SessionInfo | null; vault: Address | null }) {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => { const h = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000); return () => clearInterval(h); }, []);

  const left = DAY - (now % DAY);
  const live = info?.state === 'live';
  const lit = Math.ceil((left / DAY) * DOTS);
  const share = live && info.daily > 0n ? Math.min(1, Number((info.spent * 10_000n) / info.daily) / 10_000) : 0;
  const full = share > 0 ? Math.max(1, Math.round(share * TICKS)) : 0;
  const room = live ? (info.daily > info.spent ? info.daily - info.spent : 0n) : 0n;

  const title = !vault ? 'No vault yet' : !info ? 'Reading the vault' : { live: 'Session live', none: 'No session yet', ended: 'Session ended', killed: 'Vault killed' }[info.state];
  const line = !vault ? 'Create a vault first. Its session shows up here.'
    : !info ? 'Asking chain 196 for this session.'
    : info.state === 'live' ? `This key stops on ${new Date(info.expiry * 1000).toUTCString().slice(5, 22)} UTC.`
    : info.state === 'none' ? 'This key cannot trade until you register it below.'
    : info.state === 'ended' ? 'This key can no longer trade. Register it again to go on.'
    : 'Every session key is revoked. The cold card still opens the chamber.';

  return (
    <div className={`ss ${live ? 'is-live' : ''}`}>
      <div className="ss-ring">
        <svg viewBox="0 0 200 200" aria-hidden="true">
          {Array.from({ length: DOTS }, (_, i) => {
            const a = (i / DOTS) * Math.PI * 2 - Math.PI / 2;
            const head = i === lit - 1;
            return <circle key={i} cx={100 + Math.cos(a) * 90} cy={100 + Math.sin(a) * 90} r={head ? 5 : i < lit ? 2.6 : 1.8} className={head ? 'head' : i < lit ? 'on' : ''} />;
          })}
        </svg>
        <div className="ss-clock">
          <strong><NumberFlow value={`${two(Math.floor(left / 3600))}:${two(Math.floor((left % 3600) / 60))}:${two(left % 60)}`} /></strong>
          <span>until the cap refills</span>
        </div>
      </div>
      <div className="ss-body">
        <h3>{title}</h3>
        <p>{line}</p>
        <div className="ss-ticks" role="img" aria-label={live ? `${okb(info.spent)} of ${okb(info.daily)} OKB spent today` : 'No cap set'}>
          {Array.from({ length: TICKS }, (_, i) => <i key={i} className={i < full ? 'on' : ''} style={{ transitionDelay: `${i * 12}ms` }} />)}
        </div>
        <dl>
          <div><dt>Spent today</dt><dd>{live ? `${okb(info.spent)} OKB` : 'None'}</dd></div>
          <div><dt>Left today</dt><dd>{live ? `${okb(room)} OKB` : 'None'}</dd></div>
          <div><dt>Most per trade</dt><dd>{live ? `${okb(info.perTx)} OKB` : 'Not set'}</dd></div>
        </dl>
      </div>
    </div>
  );
}
