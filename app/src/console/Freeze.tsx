import { useState } from 'react';
import { type StateOverride, parseEther } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { ADDR, KNOWN_TOKENS, ORDER_TTL, chainTime, explorerTx, pub, vaultAbi } from '../chain';
import { signOrder, type Order } from '../actions';
import { ARENA, decodeErr, sayErr, vaultSaidNo } from '../site';

/* What the public vault does on the day the quantum canary trips. Nobody can trip the real one without breaking
   secp256k1, so these are read-only calls to the live contracts with one bit changed: the canary's `tripped` flag,
   storage slot 0. Nothing is sent, and the real canary keeps its value. */
const TRIPPED: StateOverride = [{ address: ADDR.mainnetCanary, stateDiff: [{ slot: `0x${'0'.repeat(64)}`, value: `0x${'1'.padStart(64, '0')}` }] }];
/* The transaction in which this vault's Recovery Card really opened its cold chamber. It is run again as of the block before. */
const OPENED = '0x346006daf77f6132870cca5d1bd410ebe8710d9f4cbd56045fc3d52ba58efcbc';

type Row = { what: string; says: string; ok: boolean; why?: string };

export function Freeze() {
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState('');
  if (!ARENA) return null;
  const { vault, key } = ARENA;

  async function run() {
    setBusy(true); setRows([]); setFailed('');
    try {
      const account = privateKeyToAccount(key).address;
      const order: Order = { side: 0, token: KNOWN_TOKENS[0].address, amountIn: parseEther('0.0005'), amountOutMin: 0n, orderNonce: BigInt(Date.now()), deadline: await chainTime(ORDER_TTL) };
      const call = { address: vault, abi: vaultAbi, functionName: 'executeSession', args: [order, await signOrder(vault, order, key)], account } as const;
      const trade = async (what: string, tripped: boolean): Promise<Row> => {
        try { await pub.simulateContract(tripped ? { ...call, stateOverride: TRIPPED } : call); return { what, says: 'Allowed', ok: true }; }
        catch (e: any) { if (!vaultSaidNo(e)) throw e; return { what, says: `Refused with ${decodeErr(e)}`, ok: false, why: sayErr(e) }; }
      };
      const sweep = async (what: string): Promise<Row> => {
        const tx = await pub.getTransaction({ hash: OPENED });
        const then = { blockNumber: tx.blockNumber! - 1n, stateOverride: TRIPPED };
        // First make sure the vault really saw a tripped canary in that old block. A node that skips the change must not pass.
        if (await pub.readContract({ address: vault, abi: vaultAbi, functionName: 'canaryIntact', ...then })) throw new Error('This node did not apply the change.');
        await pub.call({ to: tx.to, data: tx.input, account: tx.from, ...then });
        return { what, says: 'Still opens', ok: true };
      };
      // One line that cannot be read says so, and the others still answer.
      const line = (what: string, ask: (what: string) => Promise<Row>) => ask(what).catch((): Row => ({ what, says: 'Could not be read. Try again.', ok: false }));
      setRows(await Promise.all([
        line('The bot key trades today', (w) => trade(w, false)),
        line('The same trade, canary tripped', (w) => trade(w, true)),
        line('The Recovery Card, canary tripped', sweep),
      ]));
    } catch (e: any) { setFailed(`That did not run. ${sayErr(e)}`); } finally { setBusy(false); }
  }

  return (
    <div className="df-canary">
      <div>
        <h3>See the freeze happen</h3>
        <p>The canary trips when somebody breaks today's wallet keys. This asks our live vault what it would do that day. It is a simulation: nothing is sent, and the real canary is not touched.</p>
      </div>
      <div className="df-moves"><button onClick={run} disabled={busy}>{busy ? 'Asking the vault' : 'Pretend it tripped'}</button></div>
      <div className="df-freeze" aria-live="polite">
        {failed && <p>{failed}</p>}
        {rows.length > 0 && <>
          <dl>{rows.map((r) => <div key={r.what} className={r.ok ? 'ok' : 'no'}><dt>{r.what}</dt><dd>{r.says}</dd></div>)}</dl>
          {rows[0].why && <p>The first line has a reason of its own right now: {rows[0].why.split('. ')[0].replace(/\.$/, '')}. The canary is checked before that rule, so the second line would be refused on any day.</p>}
          <p>The last line runs <a href={explorerTx(OPENED)} target="_blank" rel="noreferrer">the real opening of this vault's cold chamber</a> again, as of the block before it.</p>
        </>}
      </div>
    </div>
  );
}
