import { useEffect, useState } from 'react';
import { formatEther, type Hash } from 'viem';
import { pub } from '../chain';
import type { Log } from '../site';
import { CopyButton } from '../fx/CopyButton';

/* The activity log. At rest it is one line with the older ones stacked behind
   it; open it and the stack fans out, and a sent transaction unfolds into its
   receipt, read from chain 196 when asked.
   After the Kites clips "Agentic toasts that stack and expand" by @pitus_,
   "Transaction status that expands into details" by @nickpyl and "Download
   list row that expands on hover" by @arty_xx. */

type Kind = 'mined' | 'blocked' | 'failed' | 'note';
const kindOf = (l: Log, text: string): Kind => l.href ? 'mined' : /blocked|refused/i.test(text) ? 'blocked' : /failed/i.test(text) ? 'failed' : 'note';
const GLYPH: Record<Kind, string> = { mined: 'M4 8.4l2.6 2.6L12 5.4', blocked: 'M4 8h8', failed: 'M5 5l6 6M11 5l-6 6', note: 'M8 8h.01' };
const SAYS: Record<Kind, string> = { mined: 'Mined', blocked: 'Blocked', failed: 'Failed', note: 'Note' };

type Receipt = { block: string; fee: string; ok: boolean };

function Details({ hash }: { hash: Hash }) {
  const [r, setR] = useState<Receipt | 'wait' | 'none'>('wait');
  useEffect(() => {
    let on = true;
    pub.getTransactionReceipt({ hash })
      .then((x) => on && setR({ block: x.blockNumber.toLocaleString('en-US'), fee: `${Number(Number(formatEther(x.gasUsed * x.effectiveGasPrice)).toPrecision(3))} OKB`, ok: x.status === 'success' }))
      .catch(() => on && setR('none'));
    return () => { on = false; };
  }, [hash]);
  const v = (k: 'block' | 'fee') => r === 'wait' ? 'Reading' : r === 'none' ? 'Not found yet' : r[k];
  return (
    <div className="al-more">
      <dl>
        <div><dt>Result</dt><dd>{r === 'wait' ? 'Reading' : r === 'none' ? 'Not found yet' : r.ok ? 'Success' : 'Reverted'}</dd></div>
        <div><dt>Block</dt><dd>{v('block')}</dd></div>
        <div><dt>Network fee</dt><dd>{v('fee')}</dd></div>
        <div className="al-hash"><dt>Transaction</dt><dd>{hash}</dd></div>
      </dl>
      <CopyButton text={hash} what="the transaction hash" />
    </div>
  );
}

function Row({ l, i }: { l: Log; i: number }) {
  const [open, setOpen] = useState(false);
  const [, time = '', text = l.t] = l.t.match(/^(.+?)\s{2}([\s\S]*)$/) ?? [];
  const kind = kindOf(l, text);
  const hash = l.href?.match(/0x[0-9a-fA-F]{64}/)?.[0] as Hash | undefined;
  const body = <><span className="al-glyph"><svg viewBox="0 0 16 16" aria-hidden="true"><path d={GLYPH[kind]} /></svg></span><span className="al-text"><span className="vh">{SAYS[kind]}. </span>{text}</span><time>{time}</time></>;
  return (
    <li className={`al-row is-${kind} ${open ? 'is-open' : ''}`} style={{ '--i': Math.min(i, 8) } as React.CSSProperties}>
      <div className="al-line">
        {hash ? <button type="button" className="al-main" aria-expanded={open} onClick={() => setOpen(!open)}>{body}</button> : <div className="al-main">{body}</div>}
        {l.href && <a className="al-go" href={l.href} target="_blank" rel="noreferrer" aria-label="Open in the explorer"><span aria-hidden="true">Explorer</span><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.5 10.5l5-5M6.5 5.5h4v4" /></svg></a>}
      </div>
      {open && hash && <Details hash={hash} />}
    </li>
  );
}

export function ActivityLog({ logs }: { logs: Log[] }) {
  const [all, setAll] = useState(false);
  const shown = all ? logs : logs.slice(0, 1);
  const behind = all ? 0 : Math.min(2, logs.length - 1);
  return (
    <aside className="al" aria-label="Activity">
      <div className="al-head">
        <h2>Activity</h2>
        {logs.length > 1 && <button type="button" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Show the latest only' : `Show all ${logs.length}`}</button>}
      </div>
      {logs.length === 0
        ? <p className="al-empty">Nothing yet. Everything you send from this page lands here with its receipt.</p>
        : <ol className={`al-list ${all ? 'is-all' : ''} behind-${Math.max(0, behind)}`} aria-live="polite">{shown.map((l, i) => <Row key={logs.length - i} l={l} i={i} />)}</ol>}
    </aside>
  );
}
