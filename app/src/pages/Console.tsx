import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { BOUNTY_SHOWN, type ConsoleProps, type ConsoleTab, type Log } from '../site';
import { SlideTabs } from '../fx/SlideTabs';
import { txIsland } from '../fx/txStore';
import { getSessionKey } from '../actions';
import { ActivityLog } from '../console/ActivityLog';
import { CreateVault } from '../console/CreateVault';
import { SessionSwap } from '../console/SessionSwap';
import { Defense, type Way } from '../console/Defense';
import { TesterBar } from '../console/TesterBar';
import { VaultPanel } from '../console/VaultPanel';
import { Coach } from '../console/Coach';
import { useSession } from '../console/session';
import { useMoney } from '../console/vaultMoney';
import { setGuided, useGuided } from '../guided';
import { useTester } from '../useTester';
import '../styles/console.css';

const TABS = [['create', 'Create'], ['session', 'Trade'], ['defense', 'Withdraw']] as const;

/* The app. The vault stands on the left with its money and its bot, and the work is beside it. A new screen comes in
   from the side its tab sits on. */
export function ConsolePage({ tab, setTab, logs, ...ctx }: ConsoleProps & {
  tab: ConsoleTab; setTab: (t: ConsoleTab) => void; logs: Log[];
}) {
  const read = useTester(ctx.account), tester = BOUNTY_SHOWN ? read.tester : null, guided = useGuided(!!tester);
  const at = TABS.findIndex(([id]) => id === tab);
  const last = useRef({ at, dir: 0 });
  if (last.current.at !== at) last.current = { at, dir: Math.sign(at - last.current.at) };
  // What is open on Withdraw. Other screens can send somebody straight to the right place.
  const [way, setWay] = useState<Way | null>(null);
  const withdraw = (w: Way | null = null) => { setWay(w); setTab('defense'); };
  const panel = (body: ReactNode) => <main id="console-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} style={{ '--dir': last.current.dir } as CSSProperties}>{body}</main>;
  const step = guided ? read.next?.id : undefined;
  return (
      <section className="console is-launch">
        <div className="console-inner">
          <div className="console-top">
            <SlideTabs tabs={TABS} value={tab} onChange={(t) => { setWay(null); setTab(t); }} label="Launch screens" panel="console-panel" />
            <div className="console-help">
              <a href={tab === 'defense' ? '#/guide' : '#/guide/own'}>How it works</a>
              {!guided && <button type="button" className="guide-me" onClick={() => setGuided(true)}>Guide me step by step</button>}
            </div>
          </div>
          {tester && <TesterBar at={{ ...read, tester }} account={ctx.account} tab={tab} setTab={setTab} />}
          {tab === 'create' ? panel(<CreateVault {...ctx} toTrade={() => setTab('session')} />)
            : <Bench {...ctx} tab={tab} toCreate={() => setTab('create')} withdraw={withdraw} way={way} setWay={setWay} step={step} panel={panel} />}
          {logs.length > 0 && <ActivityLog logs={logs} />}
          {guided && <Coach at={{ ...read, tester }} account={ctx.account} connect={ctx.connect} tab={tab} setTab={setTab} vault={ctx.vault} setVault={ctx.setVault} toKey={() => { setGuided(false); withdraw('key'); }} toWithdraw={() => { setGuided(false); withdraw(); }} />}
        </div>
      </section>
  );
}

/* The two screens that work on a vault, and the vault itself. It is read here once for all of them, and again after every
   transaction. */
function Bench({ tab, toCreate, withdraw, way, setWay, step, panel, ...ctx }: ConsoleProps & {
  tab: ConsoleTab; toCreate: () => void; withdraw: (w?: Way | null) => void; way: Way | null; setWay: (w: Way | null) => void;
  step?: NonNullable<ReturnType<typeof useTester>['next']>['id']; panel: (body: ReactNode) => ReactNode;
}) {
  const tx = useSyncExternalStore(txIsland.subscribe, txIsland.get), [beat, setBeat] = useState(0);
  useEffect(() => { if (tx?.phase === 'mined') setBeat((b) => b + 1); }, [tx]);
  const key = useMemo(() => getSessionKey().address, []), info = useSession(ctx.vault, key, beat), money = useMoney(ctx.vault, beat);
  // A card that found its vault in a browser without the everyday key. Withdraw takes it from here and makes a new key.
  const [card, setCard] = useState('');
  return (
    <div className="bench">
      <VaultPanel account={ctx.account} vault={ctx.vault} setVault={ctx.setVault} connect={ctx.connect} log={ctx.log} money={money} info={info} onAway={(seed) => { setCard(seed); withdraw('key'); }} />
      {panel(tab === 'session'
        ? <SessionSwap key={ctx.vault} {...ctx} info={info} money={money} step={step} toCreate={toCreate} toKey={() => withdraw('key')} />
        : <Defense key={ctx.vault} {...ctx} money={money} way={way} setWay={setWay} step={step} killed={info?.state === 'killed'} card={card} cardTaken={() => setCard('')} toCreate={toCreate} />)}
    </div>
  );
}
