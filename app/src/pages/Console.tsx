import { useRef, type CSSProperties } from 'react';
import { BOUNTY_SHOWN, type ConsoleProps, type ConsoleTab, type Log } from '../site';
import { SlideTabs } from '../fx/SlideTabs';
import { ActivityLog } from '../console/ActivityLog';
import { CreateVault } from '../console/CreateVault';
import { SessionSwap } from '../console/SessionSwap';
import { Defense } from '../console/Defense';
import { TesterBar } from '../console/TesterBar';
import { Coach } from '../console/Coach';
import { setGuided, useGuided } from '../guided';
import { useTester } from '../useTester';
import '../styles/console.css';

const TABS = [['create', 'Create'], ['session', 'Trade'], ['defense', 'Defend']] as const;

/* The console: three screens and the activity log. A new screen comes in from
   the side its tab sits on. */
export function ConsolePage({ tab, setTab, logs, ...ctx }: ConsoleProps & {
  tab: ConsoleTab; setTab: (t: ConsoleTab) => void; logs: Log[];
}) {
  const read = useTester(ctx.account), tester = BOUNTY_SHOWN ? read.tester : null, guided = useGuided(!!tester);
  const at = TABS.findIndex(([id]) => id === tab);
  const last = useRef({ at, dir: 0 });
  if (last.current.at !== at) last.current = { at, dir: Math.sign(at - last.current.at) };
  return (
      <section className="console">
        <div className="console-inner">
          <div className="console-top">
            <SlideTabs tabs={TABS} value={tab} onChange={setTab} label="Console screens" panel="console-panel" />
            <div className="console-help">
              <a href={tab === 'defense' ? '#/guide' : '#/guide/own'}>How it works</a>
              {!guided && <button type="button" className="guide-me" onClick={() => setGuided(true)}>Guide me step by step</button>}
            </div>
          </div>
          {tester && <TesterBar at={{ ...read, tester }} account={ctx.account} tab={tab} setTab={setTab} />}
          <main id="console-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} style={{ '--dir': last.current.dir } as CSSProperties}>
            {tab === 'create' && <CreateVault {...ctx} toTrade={() => setTab('session')} />}
            {tab === 'session' && <SessionSwap {...ctx} toCreate={() => setTab('create')} />}
            {tab === 'defense' && <Defense {...ctx} toCreate={() => setTab('create')} />}
          </main>
          <ActivityLog logs={logs} />
          {guided && <Coach at={{ ...read, tester }} account={ctx.account} connect={ctx.connect} tab={tab} setTab={setTab} vault={ctx.vault} setVault={ctx.setVault} />}
        </div>
      </section>
  );
}
